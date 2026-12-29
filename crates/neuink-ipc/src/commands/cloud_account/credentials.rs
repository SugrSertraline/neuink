use super::{Account, SavedSession};
use neuink_sync::{Session, SyncClient};
use reqwest::Method;
use serde_json::json;
use tauri::{AppHandle, Emitter, Runtime};

pub(super) async fn lock() -> tokio::sync::MutexGuard<'static, ()> {
    static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    LOCK.lock().await
}

fn path<R: Runtime>(app: &AppHandle<R>) -> Result<std::path::PathBuf, String> {
    Ok(crate::storage::settings_path(app)?.with_file_name("sync-account.json"))
}
pub(super) fn read<R: Runtime>(app: &AppHandle<R>) -> Result<Account, String> {
    match std::fs::read(path(app)?) {
        Ok(bytes) => {
            serde_json::from_slice(&bytes).map_err(|_| "账号配置损坏，未修改本地资料".into())
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Account::default()),
        Err(_) => Err("无法读取账号配置".into()),
    }
}
pub(super) fn save<R: Runtime>(app: &AppHandle<R>, a: &Account) -> Result<(), String> {
    neuink_workspace::atomic_write_json(path(app)?, a).map_err(|_| "无法保存账号配置".into())
}
pub(super) fn vault(a: &Account) -> Result<keyring::Entry, String> {
    keyring::Entry::new(
        "com.neuink.sync",
        &blake3::hash(format!("{}:{}", a.endpoint, a.server_id).as_bytes()).to_hex(),
    )
    .map_err(|_| "系统凭据库不可用".into())
}
fn clock() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|x| x.as_secs())
        .unwrap_or(0)
}
pub(super) fn store(a: &Account, session: Session) -> Result<(), String> {
    let expires_at = clock().saturating_add(session.expires_in);
    vault(a)?
        .set_password(
            &serde_json::to_string(&SavedSession {
                session,
                expires_at,
                refresh_request_id: None,
            })
            .map_err(|_| "无法保存登录态")?,
        )
        .map_err(|_| "无法安全保存登录态，请检查系统凭据库".into())
}
const SESSION_EXPIRED: &str = "登录已失效，请重新登录以继续云同步。";

fn expire<R: Runtime>(
    app: &AppHandle<R>,
    account: &Account,
    logging_out: bool,
) -> Result<Session, String> {
    if logging_out {
        return Err(SESSION_EXPIRED.into());
    }
    let mut signed_out = account.clone();
    signed_out.account_id = None;
    // The vault may be shared by another portable library on this server.
    // Detach only this library's account state. A new login replaces its credential.
    save(app, &signed_out)?;
    let _ = app.emit("cloud-account-session-expired", SESSION_EXPIRED);
    Err(SESSION_EXPIRED.into())
}

pub(super) async fn session_for_logout<R: Runtime>(
    app: &AppHandle<R>,
    a: &Account,
    c: &SyncClient,
) -> Result<Session, String> {
    let _guard = lock().await;
    load_session(app, a, c, None, true).await
}

fn rejected_refresh<R: Runtime>(
    app: &AppHandle<R>,
    account: &Account,
    entry: &keyring::Entry,
    attempted: &SavedSession,
    logging_out: bool,
) -> Result<Session, String> {
    // A second portable process can share this vault and finish renewing first.
    let value = match entry.get_password() {
        Ok(value) => value,
        Err(keyring::Error::NoEntry) => return expire(app, account, logging_out),
        Err(_) => return Err("暂时无法读取系统凭据库，请稍后重试。".into()),
    };
    if let Ok(latest) = serde_json::from_str::<SavedSession>(&value) {
        if latest.session.account_id != attempted.session.account_id
            || latest.session.session_id != attempted.session.session_id
        {
            return Err("登录会话已更换，请重试。".into());
        }
        if latest.session.refresh_token != attempted.session.refresh_token
            && latest.expires_at > clock().saturating_add(30)
        {
            return Ok(latest.session);
        }
        if latest.refresh_request_id != attempted.refresh_request_id {
            return Err("登录状态正在更新，请稍后重试。".into());
        }
    }
    expire(app, account, logging_out)
}

pub(super) async fn session_client<R: Runtime>(
    app: &AppHandle<R>,
    account: &Account,
    client: &SyncClient,
) -> Result<(Session, SyncClient), String> {
    let session = {
        let _guard = lock().await;
        load_session(app, account, client, None, false).await?
    };
    let context = std::sync::Arc::new((
        app.clone(),
        account.clone(),
        client.clone(),
        session.session_id.clone(),
    ));
    let client = client
        .clone()
        .with_access_renewal(&session.access_token, move |rejected| {
            let context = context.clone();
            async move {
                let (app, account, client, session_id) = &*context;
                let _guard = lock().await;
                let renewed =
                    load_session(app, account, client, Some((session_id, &rejected)), false)
                        .await?;
                Ok(renewed.access_token)
            }
        });
    Ok((session, client))
}

// Callers hold the credential lock. Recheck identity after waiting for another task.
async fn load_session<R: Runtime>(
    app: &AppHandle<R>,
    a: &Account,
    c: &SyncClient,
    rejected: Option<(&str, &str)>,
    logging_out: bool,
) -> Result<Session, String> {
    let current = read(app)?;
    if current.account_id.is_none() {
        return Err(if current.username.is_some() {
            SESSION_EXPIRED
        } else {
            "请先登录同步账号"
        }
        .into());
    }
    if current.account_id != a.account_id
        || current.server_id != a.server_id
        || current.endpoint != a.endpoint
    {
        return Err("当前账号已切换，请重试。".into());
    }
    let info = c.discovery().await?;
    if info["server_id"].as_str() != Some(a.server_id.as_str()) {
        return Err("服务器身份已变化，已停止发送登录凭据".into());
    }
    let entry = vault(a)?;
    let value = match entry.get_password() {
        Ok(value) => value,
        Err(keyring::Error::NoEntry) => return expire(app, a, logging_out),
        Err(_) => return Err("暂时无法读取系统凭据库，请稍后重试。".into()),
    };
    let mut saved: SavedSession = match serde_json::from_str(&value) {
        Ok(saved) => saved,
        Err(_) => return expire(app, a, logging_out),
    };
    if a.account_id.as_deref() != Some(saved.session.account_id.as_str()) {
        return expire(app, a, logging_out);
    }
    if rejected.is_some_and(|(id, _)| id != saved.session.session_id) {
        return Err("登录会话已更换，请重试。".into());
    }
    let rejected_current = rejected.is_some_and(|(_, token)| token == saved.session.access_token);
    if rejected_current
        || saved.refresh_request_id.is_some()
        || saved.expires_at <= clock().saturating_add(30)
    {
        if saved.refresh_request_id.is_none() {
            let nonce = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_err(|_| "系统时间无效")?
                .as_nanos();
            saved.refresh_request_id = Some(
                blake3::hash(format!("{}:{nonce}", saved.session.refresh_token).as_bytes())
                    .to_hex()
                    .to_string(),
            );
            // Persist before networking: after a lost response the retry must use
            // exactly the same request ID and old refresh token.
            entry
                .set_password(&serde_json::to_string(&saved).map_err(|_| "无法保存登录重试状态")?)
                .map_err(|_| "无法安全保存登录重试状态")?;
        }
        let response = c
            .request_detailed(
                Method::POST,
                "/v1/auth/refresh",
                None,
                Some(&json!({"refresh_token":saved.session.refresh_token,"request_id":saved.refresh_request_id})),
            )
            .await;
        let value = match response {
            Ok(value) => value,
            Err(error) if error.status == Some(401) => {
                return rejected_refresh(app, a, &entry, &saved, logging_out)
            }
            Err(error) => return Err(error.message),
        };
        let renewed: Session =
            serde_json::from_value(value).map_err(|_| "刷新登录态失败".to_string())?;
        if renewed.account_id != saved.session.account_id
            || renewed.session_id != saved.session.session_id
        {
            return Err("服务器返回了不匹配的账号".into());
        }
        store(a, renewed.clone())?;
        return Ok(renewed);
    }
    Ok(saved.session)
}

//! Only the anonymous discovery GET can try a different route. Credentials
//! remain behind the caller's normal server ID and account binding checks.
use super::{network_message, SyncClient};
use reqwest::{Client, StatusCode, Url};
use serde_json::Value;
use std::{
    net::IpAddr,
    sync::Mutex,
    time::{Duration, Instant},
};

// Watch and upload tasks construct separate clients. Keep one short-lived
// route hint for the exact endpoint so each new task needn't wait for a 502.
static DIRECT_HINT: Mutex<Option<(Url, Instant)>> = Mutex::new(None);

fn local_proxy_failed(base: &Url, response: &reqwest::Response) -> bool {
    // Never reinterpret a response from the origin, a remote gateway,
    // a hostname or a TLS endpoint as a local HTTP proxy failure.
    if base.scheme() != "http" || response.status() != StatusCode::BAD_GATEWAY {
        return false;
    }
    let Some(peer) = response.remote_addr() else {
        return false;
    };
    let Some(ip) = base
        .host_str()
        .and_then(|host| host.trim_matches(['[', ']']).parse::<IpAddr>().ok())
    else {
        return false;
    };
    peer.ip().is_loopback()
        && (peer.ip() != ip || Some(peer.port()) != base.port_or_known_default())
}

impl SyncClient {
    async fn probe(&self, client: &Client) -> Result<reqwest::Response, String> {
        let url = self
            .base
            .join("/.well-known/neuink-sync")
            .map_err(|_| "服务器地址无效")?;
        self.send_with_access(client.get(url), None, network_message)
            .await
            .map_err(|error| error.message)
    }

    async fn checked_discovery(&self, response: reqwest::Response) -> Result<Value, String> {
        let result = self
            .decode_response(response)
            .await
            .map_err(|error| error.message)?;
        let valid_id = |field: &str| {
            result[field].as_str().is_some_and(|id| {
                id.len() == 64
                    && id
                        .bytes()
                        .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
            })
        };
        if result["protocol_version"] != 1 || !valid_id("server_id") || !valid_id("epoch") {
            return Err("服务器协议不兼容".into());
        }
        Ok(result)
    }

    pub async fn discovery(&self) -> Result<Value, String> {
        if let Some(client) = self.direct.get() {
            return self.checked_discovery(self.probe(client).await?).await;
        }
        let hinted = DIRECT_HINT.lock().is_ok_and(|hint| {
            hint.as_ref().is_some_and(|(url, since)| {
                url == &self.base && since.elapsed() < Duration::from_secs(300)
            })
        });
        if !hinted {
            let response = self.probe(&self.client).await?;
            if !local_proxy_failed(&self.base, &response) {
                return self.checked_discovery(response).await;
            }
        }
        let direct = Self::http_builder()
            .no_proxy()
            .build()
            .map_err(|_| "无法初始化连接")?;
        let result = match self.probe(&direct).await {
            Ok(response) => self.checked_discovery(response).await,
            Err(error) => Err(error),
        };
        if let Ok(mut hint) = DIRECT_HINT.lock() {
            if result.is_ok() && !hinted {
                *hint = Some((self.base.clone(), Instant::now()));
            } else if result.is_err() && hint.as_ref().is_some_and(|(url, _)| url == &self.base) {
                *hint = None;
            }
        }
        let info = result?;
        let _ = self.direct.set(direct);
        Ok(info)
    }
}

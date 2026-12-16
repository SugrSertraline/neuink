//! Fixed public catalogue and licensed journal endpoints. Neither accepts a URL or paper.
use super::super::settings::read_settings;
use super::{network, settings};
use reqwest::Url;
use scraper::{Html, Selector};
use serde_json::{json, Value};
use std::time::Duration;
use tauri::{AppHandle, Runtime};

const CCF: &str = "https://www.ccf.org.cn/Academic_Evaluation/By_category/";
const JOURNALS: &str = "https://api.clarivate.com/apis/wos-journals/v1/journals";

fn check_web<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    if !read_settings(app)?.research.web_enabled {
        return Err("网页检索已关闭".into());
    }
    Ok(())
}

fn catalog_link(html: &str) -> Result<Url, String> {
    let page = Html::parse_document(html);
    let selector = Selector::parse("a[href]").map_err(|_| "目录选择器错误")?;
    let base = network::public_url(CCF)?;
    let mut candidates = page.select(&selector).filter_map(|a| {
        let label = a.value().attr("title").unwrap_or_default();
        let url = base.join(a.value().attr("href")?).ok()?;
        (label.contains("推荐国际学术会议和期刊目录")
            && label.contains("正式版")
            && url.origin() == base.origin()
            && url.username().is_empty()
            && url.password().is_none()
            && url.path() == "/ccf/contentcore/resource/download")
            .then_some(url)
    });
    let url = candidates.next().ok_or("未找到 CCF 正式版目录")?;
    if candidates.any(|u| u != url) {
        return Err("CCF 目录版本存在歧义".into());
    }
    Ok(url)
}

async fn download_catalog() -> Result<Vec<u8>, String> {
    let index = network::fetch(CCF, 2_000_000).await?;
    if index.url.origin() != network::public_url(CCF)?.origin() {
        return Err("CCF 目录来源已改变".into());
    }
    let url = catalog_link(&String::from_utf8_lossy(&index.bytes))?;
    let pdf = network::fetch(url.as_str(), 5_000_000).await?;
    if pdf.url.origin() != url.origin() || !pdf.bytes.starts_with(b"%PDF-") {
        return Err("CCF 目录格式或来源发生变化".into());
    }
    Ok(pdf.bytes)
}

#[tauri::command]
pub async fn fetch_ccf_catalog<R: Runtime>(
    app: AppHandle<R>,
) -> Result<tauri::ipc::Response, String> {
    check_web(&app)?;
    let bytes = tokio::time::timeout(Duration::from_secs(25), download_catalog())
        .await
        .map_err(|_| "读取 CCF 目录超时")??;
    Ok(tauri::ipc::Response::new(bytes))
}

async fn query(client: &reqwest::Client, url: Url, key: &str) -> Result<Value, String> {
    // client disables redirects. Never send the credential to a URL supplied in a response.
    let response = client
        .get(url)
        .header("X-ApiKey", key)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|_| "JCR 连接失败")?;
    match response.status().as_u16() {
        401 | 403 => return Err("JCR 密钥无效或缺少 Journals API 授权".into()),
        429 => return Err("JCR 请求额度已用尽或触发限流".into()),
        _ => {}
    }
    serde_json::from_slice(&network::bounded(response, 2_000_000).await?)
        .map_err(|_| "JCR 返回格式异常".into())
}

fn normalized(text: &str) -> String {
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}
fn select_journal(data: &Value, name: &str, by_issn: bool) -> Result<Option<String>, String> {
    let hits = data["hits"].as_array().ok_or("JCR 查询结果格式异常")?;
    let mut ids = hits
        .iter()
        .filter(|h| {
            by_issn
                || h["name"]
                    .as_str()
                    .is_some_and(|v| normalized(v) == normalized(name))
        })
        .filter_map(|h| h["id"].as_str());
    let id = ids.next();
    if ids.next().is_some()
        || data["metadata"]["total"]
            .as_u64()
            .is_some_and(|n| n > hits.len() as u64)
    {
        return Err("JCR 有多个候选，请核对期刊名称和 ISSN".into());
    }
    Ok(id
        .filter(|v| !v.is_empty() && v.len() <= 128 && !matches!(*v, "." | ".."))
        .map(str::to_owned))
}
fn report_year(journal: &Value) -> Result<u64, String> {
    let reports = &journal["journalCitationReports"];
    reports
        .as_array()
        .or_else(|| reports["value"].as_array())
        .into_iter()
        .flatten()
        .filter_map(|r| {
            r["year"]
                .as_u64()
                .or_else(|| r["year"].as_str()?.parse().ok())
        })
        .filter(|y| (1997..=chrono::Datelike::year(&chrono::Utc::now()) as u64).contains(y))
        .max()
        .ok_or_else(|| "未找到可核实的 JCR 报告年份".into())
}

fn extract_report(data: &Value, id: &str, year: u64) -> Result<Value, String> {
    if data["year"].as_u64() != Some(year) || data["journal"]["id"].as_str() != Some(id) {
        return Err("JCR 报告与期刊或年份不对应".into());
    }
    if data["suppressed"] == true {
        return Err("JCR 本年度暂停发布该刊指标".into());
    }
    let mut ranks = Vec::new();
    for row in data["ranks"]["jif"].as_array().into_iter().flatten() {
        let category = row["category"].as_str().unwrap_or_default().trim();
        if category.is_empty()
            || !matches!(row["quartile"].as_str(), Some("Q1" | "Q2" | "Q3" | "Q4"))
        {
            continue;
        }
        ranks
            .push(json!({"category":category,"quartile":row["quartile"],"edition":row["edition"]}));
    }
    Ok(json!({"id":id, "year":year, "ranks":ranks}))
}

async fn journal_report(name: &str, issn: &str, key: &str) -> Result<Value, String> {
    let mut url = network::public_url(JOURNALS)?;
    let client = network::client(&url).await?;
    let search = if issn.is_empty() { name } else { issn };
    url.query_pairs_mut()
        .append_pair("q", search)
        .append_pair("limit", "50");
    let data = query(&client, url, key).await?;
    let Some(id) = select_journal(&data, name, !issn.is_empty())? else {
        return Ok(Value::Null);
    };
    let mut profile_url = network::public_url(JOURNALS)?;
    profile_url
        .path_segments_mut()
        .map_err(|_| "JCR 地址无效")?
        .push(&id);
    let profile = query(&client, profile_url.clone(), key).await?;
    let same_issn = ["issn", "eIssn", "eISSN"].iter().any(|field| {
        profile[*field].as_str().is_some_and(|s| {
            s.replace('-', "")
                .eq_ignore_ascii_case(&issn.replace('-', ""))
        })
    });
    if profile["id"].as_str() != Some(&id) || (!issn.is_empty() && !same_issn) {
        return Err("JCR 返回的期刊标识不匹配".into());
    }
    let year = report_year(&profile)?;
    profile_url
        .path_segments_mut()
        .map_err(|_| "JCR 地址无效")?
        .extend(["reports", "year", &year.to_string()]);
    let report = query(&client, profile_url, key).await?;
    extract_report(&report, &id, year)
}

#[tauri::command]
pub async fn fetch_jcr_report<R: Runtime>(
    app: AppHandle<R>,
    name: String,
    issn: String,
) -> Result<Value, String> {
    check_web(&app)?;
    if name.trim().is_empty()
        || name.chars().count() > 256
        || name.chars().any(char::is_control)
        || (!issn.is_empty()
            && (issn.len() != 9
                || !issn.bytes().enumerate().all(|(i, b)| match i {
                    4 => b == b'-',
                    8 => b == b'X' || b.is_ascii_digit(),
                    _ => b.is_ascii_digit(),
                })))
    {
        return Err("请核对期刊名称和 ISSN".into());
    }
    let key = settings::jcr_key()?;
    tokio::time::timeout(
        Duration::from_secs(30),
        journal_report(name.trim(), &issn, &key),
    )
    .await
    .map_err(|_| "JCR 请求超时")?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_a_unique_ccf_release() {
        let a = r#"<a title="第七版中国计算机学会推荐国际学术会议和期刊目录（正式版）" href="/ccf/contentcore/resource/download?ID=AA">PDF</a>"#;
        assert!(catalog_link(a).is_ok());
        assert!(catalog_link(&a.replace("正式版", "公示版")).is_err());
        assert!(catalog_link(&a.replace("/ccf/", "https://example.com/ccf/")).is_err());
        assert!(catalog_link(&format!("{a}{}", a.replace("AA", "BB"))).is_err());
    }

    #[test]
    fn checks_identity_year_and_reads_jif_only() {
        let hits = json!({"hits":[{"id":"ONE","name":"Example Journal"},{"id":"TWO","name":"Example Journal B"}]});
        assert_eq!(
            select_journal(&hits, "example journal", false)
                .unwrap()
                .as_deref(),
            Some("ONE")
        );
        assert!(select_journal(&hits, "", true).is_err());
        assert!(select_journal(&hits, "Example", false).unwrap().is_none());
        let years = json!({"journalCitationReports":[{"year":2024},{"year":2025},{"year":2022}]});
        assert_eq!(report_year(&years).unwrap(), 2025);
        let mut data = json!({"journal":{"id":"ONE"},"year":2025,"ranks":{
            "jif":[{"category":"CS","quartile":"Q1"},{"category":"AI","quartile":"Q2"}],
            "jci":[{"category":"CS","quartile":"Q4"}]}});
        assert_eq!(
            extract_report(&data, "ONE", 2025).unwrap()["ranks"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
        assert!(extract_report(&data, "TWO", 2025).is_err());
        assert!(extract_report(&data, "ONE", 2024).is_err());
        data["suppressed"] = json!(true);
        assert!(extract_report(&data, "ONE", 2025).is_err());
    }

    #[tokio::test]
    #[ignore = "live public CCF catalogue"]
    async fn live_official_catalog() {
        let bytes = download_catalog().await.unwrap();
        assert!(bytes.len() > 100_000);
    }
}

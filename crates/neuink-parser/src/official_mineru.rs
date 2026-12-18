//! MinerU v4 precision extraction. A batch holds one PDF, so the local queue
//! can persist the batch ID and resume polling without uploading the PDF again.
use std::time::Duration;

use reqwest::{Client, Response, StatusCode, Url};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::json;

use crate::{normalize_mineru_zip, ParseTask, ParseTaskState, ParsedPdf, ParserError};

const API: &str = "https://mineru.net/api/v4";
const MAX_PDF: usize = 200 * 1024 * 1024;
const MAX_RESULT: usize = 512 * 1024 * 1024;

pub const OFFICIAL_MINERU_ENDPOINT: &str = "mineru-official";

pub struct OfficialMineru {
    client: Client,
    token: String,
}

#[derive(Deserialize)]
struct Envelope<T> {
    code: i64,
    data: Option<T>,
}

#[derive(Deserialize)]
struct Upload {
    batch_id: String,
    file_urls: Vec<String>,
}

#[derive(Deserialize)]
struct Batch {
    batch_id: String,
    extract_result: Vec<Extraction>,
}

#[derive(Deserialize)]
struct Extraction {
    state: String,
    full_zip_url: Option<String>,
}

fn invalid(reason: &str) -> ParserError {
    ParserError::InvalidResponse(reason.into())
}

fn validate_id(id: &str) -> Result<(), ParserError> {
    if id.is_empty()
        || id.len() > 128
        || !id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
    {
        return Err(invalid("MinerU 任务编号无效"));
    }
    Ok(())
}

fn storage_url(signed: &str) -> Result<Url, ParserError> {
    let url = Url::parse(signed).map_err(|_| invalid("MinerU 文件地址无效"))?;
    let host = url.host_str().unwrap_or_default();
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || !matches!(
            host,
            "mineru.oss-cn-shanghai.aliyuncs.com"
                | "oss-mineru.openxlab.org.cn"
                | "cdn-mineru.openxlab.org.cn"
        )
    {
        return Err(invalid("MinerU 返回了未识别的文件地址"));
    }
    Ok(url)
}

fn network(error: reqwest::Error) -> ParserError {
    // Signed URLs can grant access to the document. Do not persist them in errors.
    ParserError::Http(error.without_url())
}

async fn checked(request: reqwest::RequestBuilder) -> Result<Response, ParserError> {
    let response = request.send().await.map_err(network)?;
    match response.status() {
        status if status.is_success() => Ok(response),
        StatusCode::UNAUTHORIZED => Err(invalid("MinerU Token 无效或已过期")),
        StatusCode::TOO_MANY_REQUESTS => Err(invalid("MinerU 请求过于频繁，请稍后再试")),
        status => Err(invalid(&format!("MinerU 请求失败，HTTP {status}"))),
    }
}

async fn data<T: DeserializeOwned>(request: reqwest::RequestBuilder) -> Result<T, ParserError> {
    let payload = checked(request)
        .await?
        .json::<Envelope<T>>()
        .await
        .map_err(network)?;
    if payload.code != 0 {
        return Err(invalid(&format!(
            "MinerU 请求失败，错误码 {}",
            payload.code
        )));
    }
    payload
        .data
        .ok_or_else(|| invalid("MinerU 响应缺少任务数据"))
}

fn parse_batch(id: &str, batch: Batch) -> Result<(ParseTask, Option<String>), ParserError> {
    if batch.batch_id != id || batch.extract_result.len() > 1 {
        return Err(invalid("MinerU 返回的任务与当前 PDF 不符"));
    }
    let item = batch.extract_result.into_iter().next();
    let (state, message) = match item.as_ref().map(|item| item.state.as_str()) {
        Some("waiting-file") | None => (ParseTaskState::Queued, "等待 MinerU 接收文件"),
        Some("pending") => (ParseTaskState::Queued, "MinerU 排队中"),
        Some("converting" | "running") => (ParseTaskState::Parsing, "MinerU 解析中"),
        Some("done") => (ParseTaskState::Succeeded, "MinerU 解析完成"),
        Some("failed") => (
            ParseTaskState::Failed,
            "MinerU 解析失败，请检查 PDF 格式和页数",
        ),
        _ => return Err(invalid("未知的 MinerU 解析状态")),
    };
    Ok((
        ParseTask {
            task_id: id.to_owned(),
            state,
            message: Some(message.into()),
        },
        item.and_then(|entry| entry.full_zip_url),
    ))
}

impl OfficialMineru {
    pub fn new(token: &str) -> Result<Self, ParserError> {
        let token = token.trim();
        let token = token.strip_prefix("Bearer ").unwrap_or(token).trim();
        if token.is_empty() || !token.bytes().all(|c| c.is_ascii_graphic()) {
            return Err(invalid("请填写有效的 MinerU API Token"));
        }
        let client = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(300))
            .connect_timeout(Duration::from_secs(15))
            .build()?;
        Ok(Self {
            client,
            token: token.to_owned(),
        })
    }

    pub async fn submit(&self, pdf: Vec<u8>) -> Result<ParseTask, ParserError> {
        if pdf.is_empty() || pdf.len() > MAX_PDF {
            return Err(invalid("PDF 不能为空或超过 200 MB"));
        }
        let request = self
            .client
            .post(format!("{API}/file-urls/batch"))
            .bearer_auth(&self.token)
            .json(&json!({
                "files": [{"name": "paper.pdf"}],
                "model_version": "vlm",
                "enable_formula": true,
                "enable_table": true
            }));
        let upload: Upload = data(request).await?;
        validate_id(&upload.batch_id)?;
        let [signed] = upload.file_urls.as_slice() else {
            return Err(invalid("MinerU 未返回唯一的文件上传地址"));
        };
        // Object storage uses its own signature. No Authorization or Content-Type.
        checked(self.client.put(storage_url(signed)?).body(pdf)).await?;
        Ok(ParseTask {
            task_id: upload.batch_id,
            state: ParseTaskState::Queued,
            message: Some("等待 MinerU 解析".into()),
        })
    }

    async fn check(&self, id: &str) -> Result<(ParseTask, Option<String>), ParserError> {
        validate_id(id)?;
        let request = self
            .client
            .get(format!("{API}/extract-results/batch/{id}"))
            .bearer_auth(&self.token);
        parse_batch(id, data(request).await?)
    }

    pub async fn poll(&self, id: &str) -> Result<(ParseTask, Option<ParsedPdf>), ParserError> {
        let (task, link) = self.check(id).await?;
        if task.state != ParseTaskState::Succeeded {
            return Ok((task, None));
        }
        let link = link.ok_or_else(|| invalid("MinerU 未返回结果包地址"))?;
        let mut response = checked(self.client.get(storage_url(&link)?)).await?;
        let mut zip = Vec::new();
        while let Some(bytes) = response.chunk().await.map_err(network)? {
            if zip.len().saturating_add(bytes.len()) > MAX_RESULT {
                return Err(invalid("MinerU 结果包超过 512 MB"));
            }
            zip.extend_from_slice(&bytes);
        }
        let (document, zip) = tokio::task::spawn_blocking(move || {
            normalize_mineru_zip(&zip).map(|document| (document, zip))
        })
        .await
        .map_err(|_| invalid("MinerU 结果包读取中断"))??;
        Ok((
            task,
            Some(ParsedPdf {
                document,
                zip_bytes: Some(zip),
            }),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn official_state_mapping_and_batch_identity() {
        for (state, expected) in [
            ("waiting-file", ParseTaskState::Queued),
            ("pending", ParseTaskState::Queued),
            ("running", ParseTaskState::Parsing),
            ("converting", ParseTaskState::Parsing),
            ("done", ParseTaskState::Succeeded),
            ("failed", ParseTaskState::Failed),
        ] {
            let batch: Batch =
                serde_json::from_value(json!({"batch_id":"id","extract_result":[{"state":state}]}))
                    .unwrap();
            assert_eq!(parse_batch("id", batch).unwrap().0.state, expected);
        }
        let batch = || Batch {
            batch_id: "id".into(),
            extract_result: vec![],
        };
        assert!(parse_batch("other", batch()).is_err());
        assert_eq!(
            parse_batch("id", batch()).unwrap().0.state,
            ParseTaskState::Queued
        );
        let multiple: Batch = serde_json::from_value(
            json!({"batch_id":"id","extract_result":[{"state":"done"},{"state":"done"}]}),
        )
        .unwrap();
        assert!(parse_batch("id", multiple).is_err());
    }

    #[test]
    fn official_credentials_and_signed_urls_are_scoped() {
        assert!(OfficialMineru::new("  ").is_err());
        assert!(OfficialMineru::new("token\nheader").is_err());
        assert!(validate_id("../another").is_err());
        assert!(
            storage_url("https://mineru.oss-cn-shanghai.aliyuncs.com/api-upload/paper.pdf").is_ok()
        );
        assert!(storage_url("https://cdn-mineru.openxlab.org.cn/pdf/result.zip").is_ok());
        for url in [
            "https://example.org",
            "http://cdn-mineru.openxlab.org.cn",
            "https://mineru.net@example.org/x",
        ] {
            let error = storage_url(&format!("{url}?secret=redacted")).unwrap_err();
            assert!(!error.to_string().contains("redacted"));
        }
    }
}

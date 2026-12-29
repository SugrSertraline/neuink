//! Hosted multimodal reranker for the visual channel.
//!
//! The endpoint receives `{model, query, documents: [{"image": "data:...;base64,..."}],
//! top_n, return_documents: false}` and returns one `relevance_score` per input index.
//! This module only maps bytes and scores; candidate selection, gating, and fail-open
//! fallback live in the visual channel.

use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use neuink_search::{SearchError, SearchResult, VisualRerankProvider};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
struct RerankResultRow {
    index: usize,
    relevance_score: f32,
}

#[derive(Debug, Deserialize)]
struct RerankResponse {
    #[serde(default)]
    results: Vec<RerankResultRow>,
}

pub struct VisualRerankClient {
    client: reqwest::blocking::Client,
    endpoint: String,
    api_key: Option<String>,
    model: String,
    top_candidates: usize,
}

impl VisualRerankClient {
    pub fn from_settings(settings: &neuink_config::VisualRerankSettings) -> Result<Self, String> {
        let endpoint = settings
            .endpoint
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .ok_or_else(|| "视觉重排服务地址不能为空".to_string())?
            .trim_end_matches('/')
            .to_string();
        let client = reqwest::blocking::Client::builder()
            .timeout(Duration::from_millis(settings.timeout_ms))
            .build()
            .map_err(|error| format!("视觉重排客户端创建失败：{error}"))?;
        Ok(Self {
            client,
            endpoint,
            api_key: settings
                .api_key
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string),
            model: settings.model.trim().to_string(),
            top_candidates: settings.top_candidates,
        })
    }

    pub fn top_candidates(&self) -> usize {
        self.top_candidates
    }

    pub fn payload(&self, query: &str, images: &[Vec<u8>]) -> serde_json::Value {
        let documents = images
            .iter()
            .map(|bytes| serde_json::json!({ "image": data_uri(bytes) }))
            .collect::<Vec<_>>();
        serde_json::json!({
            "model": self.model,
            "query": query,
            "documents": documents,
            "top_n": images.len(),
            "return_documents": false,
        })
    }
}

fn data_uri(bytes: &[u8]) -> String {
    let mime = if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        "image/png"
    } else {
        "image/jpeg"
    };
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    format!("data:{mime};base64,{encoded}")
}

/// Maps response rows back to input order. Every input must appear exactly once with a
/// finite score; anything else is an error so the caller keeps the cosine order.
fn parse_scores(body: &str, expected: usize) -> SearchResult<Vec<f32>> {
    let parsed: RerankResponse = serde_json::from_str(body).map_err(|error| {
        SearchError::EmbeddingUnavailable(format!("视觉重排响应无法解析：{error}"))
    })?;
    if parsed.results.len() != expected {
        return Err(SearchError::EmbeddingUnavailable(format!(
            "视觉重排返回 {} 个结果，期望 {expected} 个",
            parsed.results.len()
        )));
    }
    let mut scores = vec![f32::NAN; expected];
    for row in parsed.results {
        if row.index >= expected {
            return Err(SearchError::EmbeddingUnavailable(
                "视觉重排结果索引越界".to_string(),
            ));
        }
        if !row.relevance_score.is_finite() || scores[row.index].is_finite() {
            return Err(SearchError::EmbeddingUnavailable(
                "视觉重排结果分数无效或重复".to_string(),
            ));
        }
        scores[row.index] = row.relevance_score;
    }
    if scores.iter().any(|score| !score.is_finite()) {
        return Err(SearchError::EmbeddingUnavailable(
            "视觉重排结果缺失分数".to_string(),
        ));
    }
    Ok(scores)
}

impl VisualRerankProvider for VisualRerankClient {
    fn rerank_images(&self, query: &str, images: &[Vec<u8>]) -> SearchResult<Vec<f32>> {
        if images.is_empty() {
            return Ok(Vec::new());
        }
        let mut request = self
            .client
            .post(&self.endpoint)
            .json(&self.payload(query, images));
        if let Some(key) = self.api_key.as_deref() {
            request = request.bearer_auth(key);
        }
        let response = request
            .send()
            .map_err(|error| SearchError::EmbeddingUnavailable(format!("视觉重排请求失败：{error}")))?;
        let status = response.status();
        if !status.is_success() {
            return Err(SearchError::EmbeddingUnavailable(format!(
                "视觉重排服务返回状态 {}",
                status.as_u16()
            )));
        }
        let body = response
            .text()
            .map_err(|error| SearchError::EmbeddingUnavailable(format!("视觉重排响应读取失败：{error}")))?;
        parse_scores(&body, images.len())
    }
}

/// Builds the visual reranker only when it is enabled with an endpoint. A disabled or
/// incomplete config yields `None`, which keeps the cosine order.
pub fn provider_for(
    settings: &neuink_config::VisualRerankSettings,
) -> Option<Arc<dyn VisualRerankProvider>> {
    if !settings.enabled {
        return None;
    }
    let client = VisualRerankClient::from_settings(settings).ok()?;
    Some(Arc::new(client))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn payload_sends_each_image_as_a_data_uri() {
        let settings = neuink_config::VisualRerankSettings {
            enabled: true,
            endpoint: Some("https://example.invalid/v1/rerank".to_string()),
            api_key: None,
            model: "Qwen/Qwen3-VL-Reranker-8B".to_string(),
            top_candidates: 2,
            timeout_ms: 4_000,
        };
        let client = VisualRerankClient::from_settings(&settings).expect("client");
        let payload = client.payload("question", &[vec![0x89, b'P', b'N', b'G'], vec![0xff, 0xd8]]);
        assert_eq!(payload["model"], "Qwen/Qwen3-VL-Reranker-8B");
        assert_eq!(payload["query"], "question");
        assert_eq!(payload["documents"][0]["image"], "data:image/png;base64,iVBORw==");
        assert_eq!(payload["documents"][1]["image"], "data:image/jpeg;base64,/9g=");
        assert_eq!(payload["top_n"], 2);
        assert_eq!(payload["return_documents"], false);
    }

    #[test]
    fn parse_scores_restores_input_order_and_rejects_bad_rows() {
        let body = r#"{"results":[{"index":1,"relevance_score":0.9},{"index":0,"relevance_score":0.2}]}"#;
        let scores = parse_scores(body, 2).expect("scores");
        assert!((scores[0] - 0.2).abs() < 1e-6);
        assert!((scores[1] - 0.9).abs() < 1e-6);

        assert!(parse_scores(r#"{"results":[{"index":0,"relevance_score":0.1}]}"#, 2).is_err());
        assert!(parse_scores(r#"{"results":[{"index":0,"relevance_score":0.1},{"index":0,"relevance_score":0.2}]}"#, 2).is_err());
        assert!(parse_scores(r#"{"results":[{"index":2,"relevance_score":0.1},{"index":0,"relevance_score":0.2}]}"#, 2).is_err());
        assert!(parse_scores(r#"{"results":[{"index":0,"relevance_score":"x"},{"index":1,"relevance_score":0.2}]}"#, 2).is_err());
    }

    #[test]
    fn provider_is_only_built_for_an_enabled_endpoint() {
        let mut settings = neuink_config::VisualRerankSettings::default();
        assert!(provider_for(&settings).is_none());
        settings.enabled = true;
        assert!(provider_for(&settings).is_none());
        settings.endpoint = Some("https://example.invalid/v1/rerank".to_string());
        assert!(provider_for(&settings).is_some());
    }
}

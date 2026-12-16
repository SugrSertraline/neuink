use neuink_domain::{NeuinkDocument, SegmentType, SourceSegment};
use serde_json::Value;

use crate::ParserError;

pub(crate) fn payload(value: &Value) -> Option<&Value> {
    value
        .pointer("/data/result/outputs/json")
        .or_else(|| value.pointer("/data/outputs/json"))
        .or_else(|| value.get("pages").map(|_| value))
}

pub(crate) fn normalize(value: &Value) -> Result<NeuinkDocument, ParserError> {
    let decoded;
    let value = if let Some(encoded) = value.as_str() {
        decoded = serde_json::from_str(encoded)?;
        &decoded
    } else {
        value
    };
    let pages = value["pages"]
        .as_array()
        .ok_or_else(|| invalid("missing pages"))?;
    let mut segments = Vec::new();
    for page in pages {
        let page_idx = page["page_num"]
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .ok_or_else(|| invalid("invalid page_num"))?;
        let blocks = page["blocks"]
            .as_array()
            .ok_or_else(|| invalid("missing blocks"))?;
        for block in blocks {
            let kind = block["type"]
                .as_str()
                .ok_or_else(|| invalid("missing block type"))?;
            let segment_type = match kind
                .to_ascii_lowercase()
                .replace(['_', '-', ' '], "")
                .as_str()
            {
                "title" | "heading" => SegmentType::Heading,
                "formula" | "equation" | "chemicalequation" => SegmentType::Math,
                "table" => SegmentType::Table,
                "image" | "figure" | "chart" | "chemicalstructure" => SegmentType::Figure,
                "code" | "codeblock" => SegmentType::Code,
                "list" | "tocitem" => SegmentType::List,
                "header" | "pageheader" => SegmentType::PageHeader,
                "footer" | "pagefooter" => SegmentType::PageFooter,
                "pagenumber" => SegmentType::PageNumber,
                "sidebar" | "asidetext" => SegmentType::AsideText,
                "footnote" => SegmentType::PageFootnote,
                _ => SegmentType::Paragraph,
            };
            let content = block["content"].as_str().unwrap_or_default();
            let captions = block["captions"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|caption| caption.as_str().or_else(|| caption["content"].as_str()))
                .collect::<Vec<_>>()
                .join("\n");
            let text = if captions.is_empty() {
                content.to_owned()
            } else {
                captions
            };
            let mut segment = SourceSegment::new(segment_type, page_idx, bbox(page, block), text);
            segment.raw_type = Some(kind.to_owned());
            if !content.is_empty() {
                segment.markdown = Some(
                    if segment_type == SegmentType::Math
                        && block["format"].as_str() == Some("latex")
                        && !content.trim_start().starts_with('$')
                    {
                        format!("$$\n{content}\n$$")
                    } else {
                        content.to_owned()
                    },
                );
            }
            if segment_type == SegmentType::Heading {
                if let Some(level) = block["title_level"]
                    .as_u64()
                    .filter(|n| (1..=255).contains(n))
                {
                    segment
                        .mineru_metadata
                        .insert("level".into(), level.to_string());
                }
            }
            segments.push(segment);
        }
    }
    if segments.is_empty() {
        return Err(ParserError::EmptyDocument);
    }
    Ok(NeuinkDocument::new(segments))
}

fn bbox(page: &Value, block: &Value) -> Option<[f32; 4]> {
    let w = page["page_size"]["w"].as_f64()?;
    let h = page["page_size"]["h"].as_f64()?;
    if w <= 0.0 || h <= 0.0 {
        return None;
    }
    let [x0, y0, x1, y1] = serde_json::from_value::<[f64; 4]>(block["bbox"].clone()).ok()?;
    let bounds = [x0 / w, y0 / h, x1 / w, y1 / h].map(|n| (n.clamp(0.0, 1.0) * 1000.0) as f32);
    (bounds[0] < bounds[2] && bounds[1] < bounds[3]).then_some(bounds)
}

fn invalid(message: &str) -> ParserError {
    ParserError::InvalidResponse(format!("OXR: {message}"))
}

pub struct OxrProvider {
    client: reqwest::Client,
    endpoint: String,
    api_key: String,
}

impl OxrProvider {
    pub fn new(endpoint: &str, api_key: Option<String>) -> Result<Self, ParserError> {
        let endpoint = endpoint.trim().trim_end_matches('/');
        if !endpoint.ends_with("/parse/async") {
            return Err(invalid("unsupported endpoint"));
        }
        let api_key = api_key
            .filter(|key| !key.trim().is_empty())
            .ok_or_else(|| invalid("API key is required"))?;
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(900))
            .redirect(reqwest::redirect::Policy::none())
            .build()?;
        Ok(Self {
            client,
            endpoint: endpoint.to_owned(),
            api_key,
        })
    }

    pub async fn submit(&self, bytes: Vec<u8>) -> Result<crate::ParseTask, ParserError> {
        use reqwest::multipart::{Form, Part};
        let form = Form::new()
            .part(
                "file",
                Part::bytes(bytes)
                    .file_name("paper.pdf")
                    .mime_str("application/pdf")?,
            )
            .text("output_formats", "json")
            .text(
                "feature_config",
                r#"{"enable_title_level_recognition":true,"keep_header_footer":true}"#,
            );
        task(&request(&self.client, &self.endpoint, &self.api_key, form).await?)
    }

    pub async fn poll(
        &self,
        id: &str,
    ) -> Result<(crate::ParseTask, Option<crate::ParsedPdf>), ParserError> {
        let form = reqwest::multipart::Form::new().text("task_id", id.to_owned());
        let response = request(
            &self.client,
            &format!("{}_check", self.endpoint),
            &self.api_key,
            form,
        )
        .await?;
        let task = task(&response)?;
        if task.task_id != id {
            return Err(invalid("task ID mismatch"));
        }
        let output = if task.state == crate::ParseTaskState::Succeeded {
            Some(crate::ParsedPdf {
                document: crate::normalizer::normalize_parser_response(&response)?,
                zip_bytes: None,
            })
        } else {
            None
        };
        Ok((task, output))
    }
}

async fn request(
    client: &reqwest::Client,
    endpoint: &str,
    api_key: &str,
    form: reqwest::multipart::Form,
) -> Result<Value, ParserError> {
    let value: Value = client
        .post(endpoint)
        .multipart(form.text("api_key", api_key.to_owned()))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    match value["code"].as_i64() {
        Some(0) => Ok(value),
        Some(code) => Err(ParserError::TaskFailed(format!("OXR API error {code}"))),
        None => Err(invalid("missing API status code")),
    }
}

pub(crate) fn task(value: &Value) -> Result<crate::ParseTask, ParserError> {
    use crate::ParseTaskState::*;
    let data = &value["data"];
    let task_id = data["task_id"]
        .as_str()
        .filter(|id| !id.is_empty())
        .ok_or_else(|| invalid("missing task ID"))?;
    let state = match data["status"].as_str() {
        Some("QUEUING") => Queued,
        Some("PROCESSING") => Parsing,
        Some("SUCCESS") => Succeeded,
        Some("FAILED") => Failed,
        Some("CANCELED") => Canceled,
        _ => Unknown,
    };
    Ok(crate::ParseTask {
        task_id: task_id.to_owned(),
        state,
        message: (state == Failed).then(|| "OXR reported that parsing failed".to_owned()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::normalizer::normalize_parser_response;
    use serde_json::json;

    #[test]
    fn normalizes_official_async_output_into_stable_segments() {
        let value = json!({
            "code": 0, "data": {
                "task_id": "example", "status": "SUCCESS",
                "result": {"outputs": {"json": {"pages": [{
                    "page_num": 2, "page_size": {"w": 400, "h": 200},
                    "blocks": [
                        {"type": "title", "bbox": [20, 10, 200, 30], "content": "Methods", "title_level": 2},
                        {"type": "formula", "format": "latex", "content": "x^2"},
                        {"type": "image", "bbox": [60, 90, 300, 180], "captions": [{"content": "Fig. 1"}]}
                    ]
                }]}}}
            }
        });
        assert_eq!(
            task(&value).unwrap().state,
            crate::ParseTaskState::Succeeded
        );
        let result = normalize_parser_response(&value).unwrap();
        assert_eq!(result, normalize_parser_response(&value).unwrap());
        let [heading, formula, figure] = result.segments.as_slice() else {
            panic!("expected three segments");
        };
        assert_eq!(heading.segment_type, SegmentType::Heading);
        assert_eq!(heading.page_idx, 2);
        assert_eq!(heading.bbox, Some([50.0, 50.0, 500.0, 150.0]));
        assert_eq!(heading.mineru_metadata["level"], "2");
        assert_eq!(formula.markdown.as_deref(), Some("$$\nx^2\n$$"));
        assert_eq!(figure.segment_type, SegmentType::Figure);
        assert_eq!(figure.text, "Fig. 1");
    }
}

//! Optional local per-query record of composed searches.
//!
//! Records are appended to a size-capped JSONL file under the workspace cache. They
//! contain the request, effective fusion/rerank/limit settings, routing, ranking stages
//! and degradation codes; secrets (API keys, query image bytes, snippets) are omitted.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

use super::unified::{UnifiedSearchRequest, UnifiedSearchResponse};

pub const REPLAY_SCHEMA: u32 = 1;
pub const REPLAY_FILE_NAME: &str = "query-replay.jsonl";
/// At most one rotated file is kept (`query-replay.jsonl.1`), so the log stays bounded
/// at roughly twice this size after it first fills.
pub const REPLAY_MAX_BYTES: u64 = 8 * 1024 * 1024;

const MAX_QUESTION_CHARS: usize = 4000;

#[derive(Debug, Serialize)]
pub struct QueryReplayRecord {
    pub schema: u32,
    pub timestamp_ms: u64,
    pub question: String,
    pub request: ReplayRequest,
    pub config: ReplayConfig,
    pub response: ReplayResponse,
}

#[derive(Debug, Serialize)]
pub struct ReplayRequest {
    pub mode: neuink_search::SearchMode,
    pub english_query: Option<String>,
    pub routing_question: Option<String>,
    pub sub_questions: Vec<String>,
    pub scope_entry_ids: Vec<String>,
    pub mandated_entry_ids: Vec<String>,
    pub section_filter: Option<String>,
    pub segment_types: Vec<String>,
    pub top_k: Option<usize>,
    pub head_units: Option<usize>,
    pub max_documents: Option<usize>,
    pub bind_carriers: Option<bool>,
    pub reference_expansion: Option<bool>,
    pub has_query_image: bool,
}

#[derive(Debug, Serialize)]
pub struct ReplayConfig {
    pub hybrid_policy: &'static str,
    pub fusion: neuink_config::VisualFusionSettings,
    pub limits: ReplayLimits,
    pub rerank: ReplayRerankConfig,
    pub multivector: neuink_config::MultivectorPoolSettings,
}

#[derive(Debug, Serialize)]
pub struct ReplayLimits {
    pub head_units: usize,
    pub max_documents: usize,
    pub route_window: usize,
    pub evidence_window: usize,
    pub evidence_limit: usize,
}

#[derive(Debug, Serialize)]
pub struct ReplayRerankConfig {
    pub mode: &'static str,
    pub transport: &'static str,
    pub max_candidates: usize,
    pub api_model: Option<String>,
    pub scope_refine_enabled: bool,
    pub listwise_enabled: bool,
    pub fuse_with_pool: bool,
}

#[derive(Debug, Serialize)]
pub struct ReplayResponse {
    pub routed_documents: Vec<String>,
    pub routing_skip: Option<&'static str>,
    pub truncated: bool,
    pub text_entries: usize,
    pub visual_entries: usize,
    pub visual_status: &'static str,
    pub visual_gate_open: Option<bool>,
    pub visual_rerank_used: &'static str,
    pub text_top_score: Option<f32>,
    pub text_score_gap: Option<f32>,
    pub visual_top_score: Option<f32>,
    pub visual_score_gap: Option<f32>,
    pub carriers: Vec<ReplayCarrier>,
    pub degradations: Vec<&'static str>,
    pub hd_softor_weights: Option<[f32; 2]>,
    pub tasks: Vec<ReplayTask>,
}

#[derive(Debug, Serialize)]
pub struct ReplayCarrier {
    pub kind: &'static str,
    pub label: String,
}

#[derive(Debug, Serialize)]
pub struct ReplayTask {
    pub question: String,
    pub carrier_applied: bool,
    pub visual_evidence_applied: bool,
    pub mode: String,
    pub total_hit_count: usize,
    pub rerank_used: &'static str,
    pub rerank_reason: Option<&'static str>,
    pub pool_used: Option<&'static str>,
    pub pool_reason: Option<&'static str>,
    pub hits: Vec<ReplayHit>,
}

#[derive(Debug, Serialize)]
pub struct ReplayHit {
    pub entry_id: String,
    pub segment_uid: Option<String>,
    pub page_idx: Option<u32>,
    pub section_path: Option<String>,
    pub asset_path: Option<String>,
    pub visual_group_id: Option<String>,
    pub score: f32,
}

fn bounded(text: &str) -> String {
    if text.chars().count() <= MAX_QUESTION_CHARS {
        text.to_string()
    } else {
        text.chars().take(MAX_QUESTION_CHARS).collect()
    }
}

/// Captures request fields before the search moves them into its internal query.
pub fn request_snapshot(request: &UnifiedSearchRequest) -> ReplayRequest {
    ReplayRequest {
        mode: request.mode,
        english_query: request.english_query.as_deref().map(bounded),
        routing_question: request.routing_question.as_deref().map(bounded),
        sub_questions: request
            .sub_questions
            .iter()
            .map(|question| bounded(question))
            .collect(),
        scope_entry_ids: request
            .scope_entry_ids
            .iter()
            .map(ToString::to_string)
            .collect(),
        mandated_entry_ids: request
            .mandated_entry_ids
            .iter()
            .map(ToString::to_string)
            .collect(),
        section_filter: request.section_filter.clone(),
        segment_types: request.segment_types.clone(),
        top_k: request.top_k,
        head_units: request.head_units,
        max_documents: request.max_documents,
        bind_carriers: request.bind_carriers,
        reference_expansion: request.reference_expansion,
        has_query_image: request.query_image_base64.is_some(),
    }
}

fn replay_rerank(settings: &neuink_config::RerankSettings) -> ReplayRerankConfig {
    ReplayRerankConfig {
        mode: settings.mode.as_str(),
        transport: settings.transport.as_str(),
        max_candidates: settings.max_candidates,
        api_model: settings.api_model.clone(),
        scope_refine_enabled: settings.scope_refine.enabled,
        listwise_enabled: settings.listwise.enabled,
        fuse_with_pool: settings.fuse_with_pool,
    }
}

/// Builds a replay record with secrets removed: rerank API keys are not copied and the
/// task hits keep only location/ranking metadata, not snippets.
pub fn build_record(
    request: ReplayRequest,
    response: &UnifiedSearchResponse,
    fusion: &neuink_config::VisualFusionSettings,
    rerank: &neuink_config::RerankSettings,
    multivector: &neuink_config::MultivectorPoolSettings,
    plan: &neuink_search::UnifiedPlan,
) -> QueryReplayRecord {
    let timestamp_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0);
    QueryReplayRecord {
        schema: REPLAY_SCHEMA,
        timestamp_ms,
        question: bounded(&response.question),
        request,
        config: ReplayConfig {
            hybrid_policy: "legacy",
            fusion: fusion.clone(),
            limits: ReplayLimits {
                head_units: plan.limits.head_units,
                max_documents: plan.limits.max_documents,
                route_window: plan.limits.route_window,
                evidence_window: plan.limits.evidence_window,
                evidence_limit: plan.limits.evidence_limit,
            },
            rerank: replay_rerank(rerank),
            multivector: multivector.clone(),
        },
        response: ReplayResponse {
            routed_documents: response.routed_documents.clone(),
            routing_skip: response.routing_skip,
            truncated: response.truncated,
            text_entries: response.text_entries,
            visual_entries: response.visual_entries,
            visual_status: response.visual_status,
            visual_gate_open: response.visual_gate_open,
            visual_rerank_used: response.visual_rerank_used,
            text_top_score: response.text_top_score,
            text_score_gap: response.text_score_gap,
            visual_top_score: response.visual_top_score,
            visual_score_gap: response.visual_score_gap,
            carriers: response
                .carriers
                .iter()
                .map(|carrier| ReplayCarrier {
                    kind: carrier.kind,
                    label: carrier.label.clone(),
                })
                .collect(),
            degradations: response.degradations.clone(),
            hd_softor_weights: response.hd_softor_weights,
            tasks: response
                .tasks
                .iter()
                .map(|task| ReplayTask {
                    question: bounded(&task.question),
                    carrier_applied: task.carrier_applied,
                    visual_evidence_applied: task.visual_evidence_applied,
                    mode: task.mode.clone(),
                    total_hit_count: task.total_hit_count,
                    rerank_used: task.rerank_used,
                    rerank_reason: task.rerank_reason,
                    pool_used: task.pool_used,
                    pool_reason: task.pool_reason,
                    hits: task
                        .results
                        .entries
                        .iter()
                        .flat_map(|group| group.hits.iter())
                        .take(10)
                        .map(|hit| ReplayHit {
                            entry_id: hit.entry_id.to_string(),
                            segment_uid: hit
                                .source
                                .segment_uid
                                .as_ref()
                                .map(|uid| uid.as_str().to_string()),
                            page_idx: hit.source.page_idx,
                            section_path: hit.source.section_path.clone(),
                            asset_path: hit.source.asset_path.clone(),
                            visual_group_id: hit.source.visual_group_id.clone(),
                            score: hit.score,
                        })
                        .collect(),
                })
                .collect(),
        },
    }
}

pub fn replay_path(root: &Path) -> PathBuf {
    neuink_workspace::WorkspaceLayout::new(root)
        .cache_dir()
        .join("search")
        .join(REPLAY_FILE_NAME)
}

/// Appends one JSON line, rotating to a single `.1` backup before the file would exceed
/// the budget. A failure is reported to the caller; it never fails the search itself.
pub fn append<T: Serialize>(root: &Path, record: &T) -> Result<(), String> {
    let path = replay_path(root);
    append_to(&path, record, REPLAY_MAX_BYTES)
}

fn append_to<T: Serialize>(path: &Path, record: &T, max_bytes: u64) -> Result<(), String> {
    let mut line = serde_json::to_string(record)
        .map_err(|error| format!("query replay serialization failed: {error}"))?;
    line.push('\n');
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("query replay directory failed: {error}"))?;
    }
    let _lock = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path.with_extension("lock"))
        .map_err(|error| format!("query replay lock open failed: {error}"))?;
    _lock
        .try_lock()
        .map_err(|_| "另一个进程正在写入查询重放记录".to_string())?;
    if let Ok(metadata) = fs::metadata(path) {
        if metadata.len().saturating_add(line.len() as u64) > max_bytes {
            let backup = path.with_file_name(format!(
                "{}.1",
                path.file_name().and_then(|name| name.to_str()).unwrap_or("query-replay")
            ));
            let _ = fs::remove_file(&backup);
            fs::rename(path, &backup)
                .map_err(|error| format!("query replay rotation failed: {error}"))?;
        }
    }
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|error| format!("query replay open failed: {error}"))?;
    file.write_all(line.as_bytes())
        .map_err(|error| format!("query replay write failed: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn append_writes_jsonl_and_rotates_at_the_limit() {
        let root = std::env::temp_dir().join(format!(
            "neuink-query-replay-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock")
                .as_nanos()
        ));
        let path = replay_path(&root);
        let first = serde_json::json!({"n": 1});
        let second = serde_json::json!({"n": 2});
        append_to(&path, &first, 12).expect("first record");
        append_to(&path, &second, 12).expect("second record");
        let current = fs::read_to_string(&path).expect("current log");
        assert!(current.contains(r#""n":2"#));
        let backup = path.with_file_name("query-replay.jsonl.1");
        let rotated = fs::read_to_string(&backup).expect("rotated log");
        assert!(rotated.contains(r#""n":1"#));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn rerank_config_never_contains_the_api_key() {
        let settings = neuink_config::RerankSettings {
            api_key: Some("secret-key-must-not-leak".to_string()),
            ..neuink_config::RerankSettings::default()
        };
        let encoded = serde_json::to_string(&replay_rerank(&settings)).expect("encode");
        assert!(!encoded.contains("secret-key"));
        assert!(!encoded.contains("api_key"));
    }

    #[test]
    fn request_snapshot_keeps_metadata_without_query_image_bytes() {
        let request = UnifiedSearchRequest {
            root: PathBuf::from("workspace"),
            question: "q".to_string(),
            query_image_base64: Some("AQID".to_string()),
            routing_question: None,
            english_query: None,
            sub_questions: vec!["sub".to_string()],
            scope_entry_ids: Vec::new(),
            mandated_entry_ids: Vec::new(),
            section_filter: None,
            segment_types: Vec::new(),
            mode: neuink_search::SearchMode::Hybrid,
            top_k: Some(5),
            head_units: None,
            max_documents: None,
            bind_carriers: Some(true),
            reference_expansion: None,
        };
        let snapshot = request_snapshot(&request);
        assert!(snapshot.has_query_image);
        assert_eq!(snapshot.sub_questions, ["sub"]);
        let encoded = serde_json::to_string(&snapshot).expect("encode");
        assert!(!encoded.contains("AQID"));
    }
}

//! Local implicit retrieval feedback events.
//!
//! Events are append-only JSONL under the workspace cache. They never leave the
//! machine unless a later explicit export is added; the setting can disable recording
//! and the user can clear the file. Only event metadata is stored, no answer text.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

pub const FEEDBACK_SCHEMA: u32 = 1;
pub const FEEDBACK_FILE_NAME: &str = "local-feedback.jsonl";
const FEEDBACK_MAX_BYTES: u64 = 4 * 1024 * 1024;
const MAX_QUERY_CHARS: usize = 4000;

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FeedbackKind {
    SourceOpen,
    CitationClick,
    CopyAnswer,
    PaperSwitch,
    BadResult,
}

#[derive(Debug, Deserialize)]
pub struct FeedbackEvent {
    pub kind: FeedbackKind,
    #[serde(default)]
    pub surface: Option<String>,
    #[serde(default)]
    pub query: Option<String>,
    #[serde(default)]
    pub entry_id: Option<String>,
    #[serde(default)]
    pub segment_uid: Option<String>,
    #[serde(default)]
    pub page_idx: Option<u32>,
    #[serde(default)]
    pub conversation_id: Option<String>,
    #[serde(default)]
    pub message_id: Option<String>,
}

#[derive(Debug, Serialize)]
struct FeedbackRecord {
    schema: u32,
    timestamp_ms: u64,
    kind: FeedbackKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    surface: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    query: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    entry_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    segment_uid: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    page_idx: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    conversation_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    message_id: Option<String>,
}

fn bounded(text: Option<String>) -> Option<String> {
    text.map(|text| {
        if text.chars().count() <= MAX_QUERY_CHARS {
            text
        } else {
            text.chars().take(MAX_QUERY_CHARS).collect()
        }
    })
    .filter(|text| !text.trim().is_empty())
}

pub fn feedback_path(root: &Path) -> PathBuf {
    neuink_workspace::WorkspaceLayout::new(root)
        .cache_dir()
        .join("feedback")
        .join(FEEDBACK_FILE_NAME)
}

/// Appends one event unless the configured byte budget is exceeded, in which case the
/// previous file is rotated to `.1`. Rejections are returned for diagnostics only.
pub fn append(root: &Path, event: &FeedbackEvent) -> Result<(), String> {
    let path = feedback_path(root);
    let record = FeedbackRecord {
        schema: FEEDBACK_SCHEMA,
        timestamp_ms: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_millis() as u64)
            .unwrap_or(0),
        kind: event.kind,
        surface: event.surface.clone(),
        query: bounded(event.query.clone()),
        entry_id: event.entry_id.clone(),
        segment_uid: event.segment_uid.clone(),
        page_idx: event.page_idx,
        conversation_id: event.conversation_id.clone(),
        message_id: event.message_id.clone(),
    };
    let mut line = serde_json::to_string(&record)
        .map_err(|error| format!("search feedback serialization failed: {error}"))?;
    line.push('\n');
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("search feedback directory failed: {error}"))?;
    }
    let _lock = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path.with_extension("lock"))
        .map_err(|error| format!("search feedback lock open failed: {error}"))?;
    _lock
        .try_lock()
        .map_err(|_| "另一个进程正在写入本地检索反馈".to_string())?;
    if let Ok(metadata) = fs::metadata(&path) {
        if metadata.len().saturating_add(line.len() as u64) > FEEDBACK_MAX_BYTES {
            let backup = path.with_file_name(format!("{FEEDBACK_FILE_NAME}.1"));
            let _ = fs::remove_file(&backup);
            fs::rename(&path, &backup)
                .map_err(|error| format!("search feedback rotation failed: {error}"))?;
        }
    }
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|error| format!("search feedback open failed: {error}"))?;
    file.write_all(line.as_bytes())
        .map_err(|error| format!("search feedback write failed: {error}"))
}

/// Removes the current event log and its rotated backup; other workspace data stays.
pub fn clear(root: &Path) -> Result<(), String> {
    let path = feedback_path(root);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("search feedback directory failed: {error}"))?;
    }
    let _lock = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path.with_extension("lock"))
        .map_err(|error| format!("search feedback lock open failed: {error}"))?;
    _lock
        .try_lock()
        .map_err(|_| "另一个进程正在写入本地检索反馈".to_string())?;
    for target in [path.clone(), path.with_file_name(format!("{FEEDBACK_FILE_NAME}.1"))] {
        match fs::remove_file(&target) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(format!("search feedback clear failed: {error}")),
        }
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
pub struct RecordFeedbackRequest {
    pub root: PathBuf,
    pub event: FeedbackEvent,
}

#[derive(Debug, Deserialize)]
pub struct ClearFeedbackRequest {
    pub root: PathBuf,
}

#[tauri::command]
pub fn record_search_feedback<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    request: RecordFeedbackRequest,
) -> Result<(), String> {
    let settings = crate::storage::read_settings(&app)?;
    if !settings.retrieval.local_feedback {
        return Ok(());
    }
    append(&request.root, &request.event)
}

#[tauri::command]
pub fn clear_search_feedback(request: ClearFeedbackRequest) -> Result<(), String> {
    clear(&request.root)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn append_writes_events_and_clear_removes_them() {
        let root = std::env::temp_dir().join(format!(
            "neuink-feedback-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock")
                .as_nanos()
        ));
        let event = FeedbackEvent {
            kind: FeedbackKind::SourceOpen,
            surface: Some("search".to_string()),
            query: Some("chart value".to_string()),
            entry_id: Some("entry-a".to_string()),
            segment_uid: Some("seg-1".to_string()),
            page_idx: Some(2),
            conversation_id: None,
            message_id: None,
        };
        append(&root, &event).expect("append");
        let path = feedback_path(&root);
        let line = fs::read_to_string(&path).expect("read");
        assert!(line.contains(r#""kind":"source_open""#));
        assert!(line.contains(r#""entry_id":"entry-a""#));
        assert!(line.contains(r#""query":"chart value""#));
        clear(&root).expect("clear");
        assert!(!path.exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn empty_optional_query_is_not_stored() {
        let root = std::env::temp_dir().join(format!("neuink-feedback-empty-{}", std::process::id()));
        let event = FeedbackEvent {
            kind: FeedbackKind::PaperSwitch,
            surface: None,
            query: Some("   ".to_string()),
            entry_id: Some("entry-b".to_string()),
            segment_uid: None,
            page_idx: None,
            conversation_id: None,
            message_id: None,
        };
        append(&root, &event).expect("append");
        let line = fs::read_to_string(feedback_path(&root)).expect("read");
        assert!(!line.contains(r#""query""#));
        assert!(line.contains(r#""kind":"paper_switch""#));
        let _ = fs::remove_dir_all(root);
    }
}

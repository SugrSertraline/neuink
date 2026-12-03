use neuink_sync_protocol::{document::EntityDocument, ObjectKind};
use serde_json::{json, Value};

pub(super) fn merge(local: &str, remote: &Value) -> Option<Value> {
    let local: Value = serde_json::from_str(local).ok()?;
    let mut left: EntityDocument = serde_json::from_value(local.get("document")?.clone()).ok()?;
    let right: EntityDocument = serde_json::from_value(remote.get("document")?.clone()).ok()?;
    left.validate().ok()?;
    right.validate().ok()?;
    if left.kind != ObjectKind::ReadingState
        || right.kind != left.kind
        || left.entity_id != right.entity_id
        || left.references != right.references
        || left.payload.get("entry_id") != right.payload.get("entry_id")
        || !left.resources.is_empty()
        || !right.resources.is_empty()
        || local != json!({"document":left,"_files":[]})
        || *remote != json!({"document":right,"_files":[]})
    {
        return None;
    }
    let a = serde_json::from_value(left.payload.get("state")?.clone()).ok()?;
    let b = serde_json::from_value(right.payload.get("state")?.clone()).ok()?;
    let merged = neuink_domain::reading_merge::merge_reading_states(&a, &b).ok()?;
    left.payload["state"] = serde_json::to_value(merged).ok()?;
    Some(json!({"document":left,"_files":[]}))
}

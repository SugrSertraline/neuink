use std::{fs, path::PathBuf};

use chrono::{DateTime, Utc};
use neuink_domain::{ConversationId, EntryId, TagId};
use neuink_workspace::{atomic_write_json, Workspace, WorkspaceLayout};
use serde::{Deserialize, Serialize};

const CONVERSATION_INDEX_FILE: &str = "index.json";
const CONVERSATION_INDEX_VERSION: u32 = 1;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Conversation {
    pub id: ConversationId,
    pub title: String,
    pub scope_snapshot: ScopeSnapshot,
    pub messages: Vec<ConversationMessage>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ConversationMeta {
    pub id: ConversationId,
    pub title: String,
    pub scope_snapshot: ScopeSnapshot,
    pub message_count: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub context_items: Vec<serde_json::Value>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
struct ConversationIndex {
    version: u32,
    conversations: Vec<ConversationMeta>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct ScopeSnapshot {
    #[serde(default)]
    pub tag_ids: Vec<TagId>,
    #[serde(default)]
    pub tag_names: Vec<String>,
    #[serde(default)]
    pub entry_ids: Vec<EntryId>,
    #[serde(default)]
    pub entry_titles: Vec<String>,
    /// Host scope intent: "library", "selection", or "unresolved". Absent in legacy
    /// snapshots. The TypeScript side interprets it; Rust only stores it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scope_intent: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ConversationMessage {
    pub message_id: String,
    pub role: ConversationRole,
    pub content: String,
    #[serde(default)]
    pub source_links: Vec<ConversationSourceLink>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tool_events: Vec<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub note_proposals: Vec<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub parts: Vec<serde_json::Value>,
    pub created_at: DateTime<Utc>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ConversationRole {
    Assistant,
    User,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(untagged)]
pub enum ConversationSourceLink {
    Sciverse(SciverseConversationSourceLink),
    Local(LocalConversationSourceLink),
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct LocalConversationSourceLink {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider: Option<LocalSourceProvider>,
    pub entry_id: EntryId,
    pub entry_title: String,
    pub segment_uid: String,
    pub page_idx: u32,
    pub quote: String,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LocalSourceProvider {
    Local,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct SciverseConversationSourceLink {
    pub provider: SciverseSourceProvider,
    pub doc_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chunk_id: Option<String>,
    pub title: String,
    pub quote: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offset: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_no: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub score: Option<f64>,
    #[serde(rename = "abstract", default, skip_serializing_if = "Option::is_none")]
    pub abstract_text: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub authors: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub publication_year: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub venue: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub citation_count: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub primary_topic: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub doi: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_is_oa: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_oa_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_license: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resource_file_name: Option<String>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SciverseSourceProvider {
    Sciverse,
}

#[derive(Debug, Deserialize)]
pub struct RootRequest {
    pub root: PathBuf,
}

#[derive(Debug, Deserialize)]
pub struct ConversationRequest {
    pub root: PathBuf,
    pub conversation_id: ConversationId,
}

#[derive(Debug, Deserialize)]
pub struct RenameConversationRequest {
    pub root: PathBuf,
    pub conversation_id: ConversationId,
    pub title: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateConversationRequest {
    pub root: PathBuf,
    pub title: String,
    pub scope_snapshot: ScopeSnapshot,
}

#[derive(Debug, Deserialize)]
pub struct AppendConversationMessagesRequest {
    pub root: PathBuf,
    pub conversation_id: ConversationId,
    pub messages: Vec<ConversationMessageInput>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateConversationMessageRequest {
    pub root: PathBuf,
    pub conversation_id: ConversationId,
    pub message_id: String,
    #[serde(default)]
    pub content: Option<String>,
    #[serde(default)]
    pub source_links: Option<Vec<ConversationSourceLink>>,
    #[serde(default)]
    pub tool_events: Option<Vec<serde_json::Value>>,
    #[serde(default)]
    pub note_proposals: Option<Vec<serde_json::Value>>,
    #[serde(default)]
    pub parts: Option<Vec<serde_json::Value>>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct ConversationMessageInput {
    pub role: ConversationRole,
    pub content: String,
    #[serde(default)]
    pub source_links: Vec<ConversationSourceLink>,
    #[serde(default)]
    pub tool_events: Vec<serde_json::Value>,
    #[serde(default)]
    pub note_proposals: Vec<serde_json::Value>,
    #[serde(default)]
    pub parts: Vec<serde_json::Value>,
}

#[tauri::command]
pub fn list_conversations(request: RootRequest) -> Result<Vec<ConversationMeta>, String> {
    Workspace::open(&request.root).map_err(|error| error.to_string())?;
    let layout = WorkspaceLayout::new(request.root);
    Ok(read_or_rebuild_conversation_index(&layout)?.conversations)
}

fn latest_context_items(conversation: &Conversation) -> Vec<serde_json::Value> {
    for message in conversation.messages.iter().rev() {
        if !matches!(message.role, ConversationRole::User) {
            continue;
        }
        for part in &message.parts {
            let is_context_part = part
                .get("type")
                .and_then(|value| value.as_str())
                .is_some_and(|value| value == "context");
            if !is_context_part {
                continue;
            }
            if let Some(items) = part.get("items").and_then(|value| value.as_array()) {
                return items.clone();
            }
        }
    }
    Vec::new()
}

#[tauri::command]
pub fn load_conversation(request: ConversationRequest) -> Result<Conversation, String> {
    Workspace::open(&request.root).map_err(|error| error.to_string())?;
    let layout = WorkspaceLayout::new(request.root);
    read_conversation_file(conversation_file(&layout, &request.conversation_id))
}

#[tauri::command]
pub fn delete_conversation(request: ConversationRequest) -> Result<(), String> {
    Workspace::open(&request.root).map_err(|error| error.to_string())?;
    let layout = WorkspaceLayout::new(request.root);
    let path = conversation_file(&layout, &request.conversation_id);
    if !path.exists() {
        return Err(format!(
            "conversation not found: {}",
            request.conversation_id.as_str()
        ));
    }
    fs::remove_file(path).map_err(|error| error.to_string())?;
    update_conversation_index_after_delete(&layout, &request.conversation_id);
    neuink_workspace::agent_execution::delete_for_conversation(
        layout.root(),
        request.conversation_id.as_str(),
    )
    .map_err(|error| error.to_string())?;
    neuink_workspace::agent_image_store::unpin_conversation(
        layout.root(),
        request.conversation_id.as_str(),
    )
    .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn rename_conversation(request: RenameConversationRequest) -> Result<Conversation, String> {
    Workspace::open(&request.root).map_err(|error| error.to_string())?;
    let layout = WorkspaceLayout::new(request.root);
    let mut conversation =
        read_conversation_file(conversation_file(&layout, &request.conversation_id))?;
    conversation.title = normalize_title(request.title);
    conversation.updated_at = Utc::now();
    atomic_write_json(conversation_file(&layout, &conversation.id), &conversation)
        .map_err(|error| error.to_string())?;
    update_conversation_index_after_write(&layout, &conversation);
    Ok(conversation)
}

#[tauri::command]
pub fn create_conversation(request: CreateConversationRequest) -> Result<Conversation, String> {
    Workspace::open(&request.root).map_err(|error| error.to_string())?;
    let layout = WorkspaceLayout::new(request.root);
    let now = Utc::now();
    let conversation = Conversation {
        id: ConversationId::new(),
        title: normalize_title(request.title),
        scope_snapshot: request.scope_snapshot,
        messages: Vec::new(),
        created_at: now,
        updated_at: now,
    };
    atomic_write_json(conversation_file(&layout, &conversation.id), &conversation)
        .map_err(|error| error.to_string())?;
    update_conversation_index_after_write(&layout, &conversation);
    Ok(conversation)
}

#[tauri::command]
pub fn append_conversation_messages(
    request: AppendConversationMessagesRequest,
) -> Result<Conversation, String> {
    Workspace::open(&request.root).map_err(|error| error.to_string())?;
    let layout = WorkspaceLayout::new(request.root);
    let mut conversation =
        read_conversation_file(conversation_file(&layout, &request.conversation_id))?;
    let now = Utc::now();

    for message in request.messages {
        conversation.messages.push(ConversationMessage {
            message_id: format!(
                "msg_{}",
                Utc::now().timestamp_nanos_opt().unwrap_or_default()
            ),
            role: message.role,
            content: message.content,
            source_links: message.source_links,
            tool_events: message.tool_events,
            note_proposals: message.note_proposals,
            parts: message.parts,
            created_at: now,
        });
    }

    conversation.updated_at = Utc::now();
    atomic_write_json(conversation_file(&layout, &conversation.id), &conversation)
        .map_err(|error| error.to_string())?;
    update_conversation_index_after_write(&layout, &conversation);
    Ok(conversation)
}

#[tauri::command]
pub fn update_conversation_message(
    request: UpdateConversationMessageRequest,
) -> Result<Conversation, String> {
    Workspace::open(&request.root).map_err(|error| error.to_string())?;
    let layout = WorkspaceLayout::new(request.root);
    let mut conversation =
        read_conversation_file(conversation_file(&layout, &request.conversation_id))?;
    let message = conversation
        .messages
        .iter_mut()
        .find(|message| message.message_id == request.message_id)
        .ok_or_else(|| format!("message not found: {}", request.message_id))?;

    if let Some(content) = request.content {
        message.content = content;
    }
    if let Some(source_links) = request.source_links {
        message.source_links = source_links;
    }
    if let Some(tool_events) = request.tool_events {
        message.tool_events = tool_events;
    }
    if let Some(note_proposals) = request.note_proposals {
        message.note_proposals = note_proposals;
    }
    if let Some(parts) = request.parts {
        message.parts = parts;
    }

    conversation.updated_at = Utc::now();
    atomic_write_json(conversation_file(&layout, &conversation.id), &conversation)
        .map_err(|error| error.to_string())?;
    Ok(conversation)
}

fn conversation_meta(conversation: &Conversation) -> ConversationMeta {
    ConversationMeta {
        id: conversation.id.clone(),
        title: conversation.title.clone(),
        scope_snapshot: conversation.scope_snapshot.clone(),
        message_count: conversation.messages.len(),
        context_items: latest_context_items(conversation),
        created_at: conversation.created_at,
        updated_at: conversation.updated_at,
    }
}

fn read_or_rebuild_conversation_index(
    layout: &WorkspaceLayout,
) -> Result<ConversationIndex, String> {
    let index_path = conversation_index_file(layout);
    if index_path.exists() {
        let cached = fs::read(&index_path)
            .map_err(|error| error.to_string())
            .and_then(|bytes| {
                serde_json::from_slice::<ConversationIndex>(&bytes)
                    .map_err(|error| error.to_string())
            });
        if let Ok(index) = cached {
            if index.version == CONVERSATION_INDEX_VERSION
                && conversation_index_matches_files(layout, &index)?
            {
                return Ok(index);
            }
        }
    }

    rebuild_conversation_index(layout)
}

fn rebuild_conversation_index(layout: &WorkspaceLayout) -> Result<ConversationIndex, String> {
    let mut conversations = Vec::new();
    for file in conversation_files(layout)? {
        conversations.push(conversation_meta(&read_conversation_file(file)?));
    }
    sort_conversation_metas(&mut conversations);
    let index = ConversationIndex {
        version: CONVERSATION_INDEX_VERSION,
        conversations,
    };
    write_conversation_index(layout, &index)?;
    Ok(index)
}

fn conversation_index_matches_files(
    layout: &WorkspaceLayout,
    index: &ConversationIndex,
) -> Result<bool, String> {
    let mut file_ids = conversation_files(layout)?
        .into_iter()
        .filter_map(|path| {
            path.file_stem()
                .and_then(|value| value.to_str())
                .map(str::to_owned)
        })
        .collect::<Vec<_>>();
    let mut index_ids = index
        .conversations
        .iter()
        .map(|item| item.id.as_str().to_owned())
        .collect::<Vec<_>>();
    file_ids.sort();
    index_ids.sort();
    Ok(file_ids == index_ids)
}

fn update_conversation_index_after_write(layout: &WorkspaceLayout, conversation: &Conversation) {
    let result = read_or_rebuild_conversation_index(layout).and_then(|mut index| {
        index
            .conversations
            .retain(|item| item.id.as_str() != conversation.id.as_str());
        index.conversations.push(conversation_meta(conversation));
        sort_conversation_metas(&mut index.conversations);
        write_conversation_index(layout, &index)
    });
    if result.is_err() {
        invalidate_conversation_index(layout);
    }
}

fn update_conversation_index_after_delete(
    layout: &WorkspaceLayout,
    conversation_id: &ConversationId,
) {
    let result = read_or_rebuild_conversation_index(layout).and_then(|mut index| {
        index
            .conversations
            .retain(|item| item.id.as_str() != conversation_id.as_str());
        write_conversation_index(layout, &index)
    });
    if result.is_err() {
        invalidate_conversation_index(layout);
    }
}

fn sort_conversation_metas(conversations: &mut [ConversationMeta]) {
    conversations.sort_by(|left, right| right.updated_at.cmp(&left.updated_at));
}

fn write_conversation_index(
    layout: &WorkspaceLayout,
    index: &ConversationIndex,
) -> Result<(), String> {
    atomic_write_json(conversation_index_file(layout), index).map_err(|error| error.to_string())
}

fn invalidate_conversation_index(layout: &WorkspaceLayout) {
    let path = conversation_index_file(layout);
    if path.exists() {
        let _ = fs::remove_file(path);
    }
}

fn conversation_files(layout: &WorkspaceLayout) -> Result<Vec<PathBuf>, String> {
    let dir = layout.conversations_dir();
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut files = Vec::new();
    for entry in fs::read_dir(dir).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) == Some("json")
            && path.file_name().and_then(|name| name.to_str()) != Some(CONVERSATION_INDEX_FILE)
        {
            files.push(path);
        }
    }
    Ok(files)
}

fn read_conversation_file(path: PathBuf) -> Result<Conversation, String> {
    let bytes = fs::read(path).map_err(|error| error.to_string())?;
    serde_json::from_slice(&bytes).map_err(|error| error.to_string())
}

fn conversation_file(layout: &WorkspaceLayout, conversation_id: &ConversationId) -> PathBuf {
    layout
        .conversations_dir()
        .join(format!("{}.json", conversation_id.as_str()))
}

fn conversation_index_file(layout: &WorkspaceLayout) -> PathBuf {
    layout.conversations_dir().join(CONVERSATION_INDEX_FILE)
}

fn normalize_title(title: String) -> String {
    let title = title.trim();
    if title.is_empty() {
        "New conversation".to_string()
    } else {
        title.chars().take(48).collect()
    }
}

#[cfg(test)]
mod tests {
    use std::time::{SystemTime, UNIX_EPOCH};

    use serde_json::json;

    use super::*;

    #[test]
    fn conversation_sources_accept_legacy_local_and_sciverse_shapes() {
        let local: ConversationSourceLink = serde_json::from_value(json!({
            "entry_id": "entry-1",
            "entry_title": "Local paper",
            "segment_uid": "segment-2",
            "page_idx": 3,
            "quote": "Local evidence"
        }))
        .expect("deserialize legacy local source");
        assert!(matches!(local, ConversationSourceLink::Local(_)));

        let sciverse: ConversationSourceLink = serde_json::from_value(json!({
            "provider": "sciverse",
            "doc_id": "doc-42",
            "chunk_id": "chunk-7",
            "title": "Remote paper",
            "quote": "Remote evidence",
            "offset": 1200,
            "page_no": 8,
            "score": 0.91,
            "abstract": "Remote abstract",
            "authors": ["A. Author", "B. Author"],
            "publication_year": 2026,
            "doi": "10.1000/example",
            "access_is_oa": true,
            "access_oa_url": "https://example.com/paper.pdf",
            "resource_file_name": "papers/doc-42.pdf"
        }))
        .expect("deserialize Sciverse source");
        assert!(matches!(
            &sciverse,
            ConversationSourceLink::Sciverse(source)
                if source.authors.len() == 2 && source.publication_year == Some(2026)
        ));
        assert_eq!(
            serde_json::to_value(sciverse)
                .expect("serialize Sciverse source")
                .get("provider")
                .and_then(|value| value.as_str()),
            Some("sciverse")
        );
    }

    #[test]
    fn conversation_index_rebuilds_and_tracks_mutations() {
        let root = test_workspace_root();
        Workspace::create(&root).expect("create test workspace");

        let created = create_conversation(CreateConversationRequest {
            root: root.clone(),
            title: "Cached conversation".to_string(),
            scope_snapshot: ScopeSnapshot::default(),
        })
        .expect("create conversation");
        let layout = WorkspaceLayout::new(root.clone());
        assert!(conversation_index_file(&layout).exists());

        fs::remove_file(conversation_index_file(&layout)).expect("remove index for rebuild test");
        let rebuilt = list_conversations(RootRequest { root: root.clone() })
            .expect("rebuild conversation index");
        assert_eq!(rebuilt.len(), 1);
        assert_eq!(rebuilt[0].message_count, 0);

        append_conversation_messages(AppendConversationMessagesRequest {
            root: root.clone(),
            conversation_id: created.id.clone(),
            messages: vec![ConversationMessageInput {
                role: ConversationRole::User,
                content: "hello".to_string(),
                source_links: Vec::new(),
                tool_events: Vec::new(),
                note_proposals: Vec::new(),
                parts: Vec::new(),
            }],
        })
        .expect("append message");
        let updated =
            list_conversations(RootRequest { root: root.clone() }).expect("read updated index");
        assert_eq!(updated[0].message_count, 1);

        rename_conversation(RenameConversationRequest {
            root: root.clone(),
            conversation_id: created.id.clone(),
            title: "Renamed".to_string(),
        })
        .expect("rename conversation");
        let renamed =
            list_conversations(RootRequest { root: root.clone() }).expect("read renamed index");
        assert_eq!(renamed[0].title, "Renamed");

        delete_conversation(ConversationRequest {
            root: root.clone(),
            conversation_id: created.id,
        })
        .expect("delete conversation");
        assert!(list_conversations(RootRequest { root: root.clone() })
            .expect("read index after delete")
            .is_empty());

        fs::remove_dir_all(root).expect("remove test workspace");
    }

    #[test]
    fn scope_snapshot_roundtrips_scope_intent_and_accepts_legacy_snapshots() {
        let snapshot: ScopeSnapshot = serde_json::from_value(json!({
            "tag_ids": [],
            "tag_names": [],
            "entry_ids": ["paper-a"],
            "entry_titles": ["Paper A"],
            "scope_intent": "selection"
        }))
        .expect("current snapshot deserializes");
        assert_eq!(snapshot.scope_intent.as_deref(), Some("selection"));

        let value = serde_json::to_value(&snapshot).expect("serialize current snapshot");
        assert_eq!(value["scope_intent"], "selection");
        assert_eq!(value["entry_ids"], json!(["paper-a"]));
        let decoded: ScopeSnapshot = serde_json::from_value(value).expect("roundtrip");
        assert_eq!(decoded.scope_intent.as_deref(), Some("selection"));
        assert_eq!(decoded.entry_ids, snapshot.entry_ids);
        assert_eq!(decoded.entry_titles, snapshot.entry_titles);

        let legacy: ScopeSnapshot = serde_json::from_value(json!({
            "tag_ids": [],
            "entry_ids": ["paper-a"]
        }))
        .expect("legacy snapshot without scope_intent deserializes");
        assert_eq!(legacy.scope_intent, None);
        let legacy_value = serde_json::to_value(&legacy).expect("serialize legacy snapshot");
        assert!(legacy_value.get("scope_intent").is_none());
        assert_eq!(legacy_value["entry_ids"], json!(["paper-a"]));
    }

    #[test]
    fn persisted_scope_intent_survives_index_and_file_round_trips() {
        let root = test_workspace_root();
        Workspace::create(&root).expect("create workspace");
        let created = create_conversation(CreateConversationRequest {
            root: root.clone(),
            title: "Scoped conversation".to_string(),
            scope_snapshot: ScopeSnapshot {
                scope_intent: Some("library".to_string()),
                ..ScopeSnapshot::default()
            },
        })
        .expect("create conversation");

        let loaded = load_conversation(ConversationRequest {
            root: root.clone(),
            conversation_id: created.id.clone(),
        })
        .expect("load conversation");
        assert_eq!(
            loaded.scope_snapshot.scope_intent.as_deref(),
            Some("library")
        );
        let listed = list_conversations(RootRequest { root: root.clone() }).expect("list");
        assert_eq!(
            listed[0].scope_snapshot.scope_intent.as_deref(),
            Some("library")
        );

        // A conversation file written before scope_intent existed must load with the intent unset.
        let layout = WorkspaceLayout::new(root.clone());
        let path = conversation_file(&layout, &created.id);
        let mut raw: serde_json::Value =
            serde_json::from_slice(&fs::read(&path).expect("read conversation file"))
                .expect("parse conversation file");
        raw["scope_snapshot"]
            .as_object_mut()
            .expect("scope snapshot object")
            .remove("scope_intent");
        fs::write(&path, serde_json::to_vec(&raw).expect("encode legacy file"))
            .expect("write legacy conversation file");

        let legacy = load_conversation(ConversationRequest {
            root: root.clone(),
            conversation_id: created.id,
        })
        .expect("load legacy conversation");
        assert_eq!(legacy.scope_snapshot.scope_intent, None);
        fs::remove_dir_all(root).expect("remove test workspace");
    }

    fn test_workspace_root() -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock")
            .as_nanos();
        std::env::temp_dir().join(format!(
            "neuink-ipc-conversation-index-{}-{unique}",
            std::process::id()
        ))
    }

    #[test]
    fn conversation_round_trips_full_model_tool_messages() {
        let root = test_workspace_root();
        Workspace::create(&root).expect("create workspace");
        let conversation = create_conversation(CreateConversationRequest {
            root: root.clone(),
            title: "Model transcript".into(),
            scope_snapshot: ScopeSnapshot::default(),
        })
        .expect("create conversation");
        let part = json!({
            "type": "model-transcript",
            "transcript": {
                "version": 1, "runId": "execution-1", "capturedAt": "2026-10-27T12:00:00Z",
                "profileId": "profile", "model": "model", "protocol": "anthropic", "sources": [],
                "messages": [
                    {"role": "assistant", "content": [
                        {"type": "reasoning", "text": "Read the paper", "providerOptions": {"anthropic": {"signature": "signature"}}},
                        {"type": "tool-call", "toolCallId": "call-1", "toolName": "read_note", "input": {"note_id": "note"}}
                    ]},
                    {"role": "tool", "content": [
                        {"type": "tool-result", "toolCallId": "call-1", "toolName": "read_note", "output": {"type": "json", "value": {"markdown": "完整工具结果", "revision": "revision-1"}}}
                    ]}
                ]
            }
        });
        let memory_part = json!({
            "type": "memory", "memory": {
                "summary": "Only earlier messages were summarized", "retained_context": {
                    "version": 1, "profileId": "profile", "model": "model", "protocol": "anthropic",
                    "messages": part["transcript"]["messages"].clone()
                }
            }
        });
        let saved = append_conversation_messages(AppendConversationMessagesRequest {
            root: root.clone(),
            conversation_id: conversation.id.clone(),
            messages: vec![ConversationMessageInput {
                role: ConversationRole::Assistant,
                content: "Visible answer".into(),
                source_links: Vec::new(),
                tool_events: Vec::new(),
                note_proposals: Vec::new(),
                parts: vec![part.clone(), memory_part.clone()],
            }],
        })
        .expect("save real model transcript");
        let loaded = load_conversation(ConversationRequest {
            root: root.clone(),
            conversation_id: conversation.id.clone(),
        })
        .expect("reload transcript from disk");
        assert_eq!(loaded.messages[0].parts, vec![part.clone(), memory_part]);
        let mut failed_part = part;
        failed_part["transcript"]["outcome"] = json!("cancelled");
        update_conversation_message(UpdateConversationMessageRequest {
            root: root.clone(),
            conversation_id: conversation.id.clone(),
            message_id: saved.messages[0].message_id.clone(),
            content: Some("Stopped".into()),
            source_links: None,
            tool_events: None,
            note_proposals: None,
            parts: Some(vec![failed_part.clone()]),
        })
        .expect("save interrupted transcript");
        let loaded = load_conversation(ConversationRequest {
            root: root.clone(),
            conversation_id: conversation.id,
        })
        .expect("reload interrupted transcript");
        assert_eq!(loaded.messages[0].parts, vec![failed_part]);
        fs::remove_dir_all(root).expect("remove test workspace");
    }

    #[test]
    fn execution_checkpoints_follow_real_conversation_lifecycle() {
        use crate::commands::assistant::{
            list_agent_executions, read_agent_execution, save_agent_execution,
        };
        use neuink_workspace::agent_execution::AgentExecution;

        let root = test_workspace_root();
        Workspace::create(&root).expect("create workspace");
        let mut conversation = create_conversation(CreateConversationRequest {
            root: root.clone(),
            title: "Checkpoint integration".into(),
            scope_snapshot: ScopeSnapshot::default(),
        })
        .expect("create through production command");
        let layout = WorkspaceLayout::new(&root);
        // Exercise the actual generator AND a deterministic member of its NanoID alphabet.
        for id in [
            conversation.id.clone(),
            ConversationId::from_string("7ifDV_d90PAk6BE9"),
        ] {
            conversation.id = id.clone();
            atomic_write_json(conversation_file(&layout, &id), &conversation)
                .expect("save conversation");
            let record: AgentExecution = serde_json::from_value(json!({
                "id": format!("execution-{}", id.as_str()), "conversationId": id.as_str(),
                "revision": 0, "status": "running", "updatedAt": "",
                "payload": {"version": 1, "question": "test"}
            }))
            .expect("decode the frontend wire shape");
            let first =
                save_agent_execution(root.clone(), record.clone()).expect("save checkpoint");
            assert_eq!(first.revision, 1);
            assert!(
                save_agent_execution(root.clone(), record).is_err(),
                "stale writer must fail"
            );
            let read = read_agent_execution(root.clone(), first.id.clone())
                .unwrap()
                .unwrap();
            assert_eq!(
                serde_json::to_value(&read).unwrap()["conversationId"],
                id.as_str()
            );
            assert_eq!(
                list_agent_executions(root.clone(), id.as_str().into())
                    .unwrap()
                    .len(),
                1
            );
            delete_conversation(ConversationRequest {
                root: root.clone(),
                conversation_id: id,
            })
            .unwrap();
            assert!(read_agent_execution(root.clone(), first.id.clone())
                .unwrap()
                .is_none());
            assert!(
                save_agent_execution(root.clone(), first).is_err(),
                "must not recreate deleted conversation"
            );
        }
        fs::remove_dir_all(root).expect("remove isolated test workspace");
    }
}

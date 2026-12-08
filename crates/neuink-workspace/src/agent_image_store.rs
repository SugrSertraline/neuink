//! Sidecar image store for NeuInk Agent conversations.
//!
//! - Hashes raw uploaded bytes with BLAKE3 *before* bitmap conversion for deduplication.
//! - Preserves uncompressed originals (raw PNG/JPEG/WebP; lossless PNG for BMP/GIF)
//!   + bounded low-res JPEG previews (for chat UI preview & >4-image first turns).
//! - Single conversation has unlimited pinned images; global high-res bitmaps follow LRU=50
//!   evicting only older non-active bitmaps while preserving metadata, index text, and previews.

use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::{
    agent_image_processing::{decode_and_normalize_image, render_view_from_bitmap},
    atomic_write, atomic_write_json, WorkspaceError, WorkspaceLayout,
};

pub const GLOBAL_BITMAP_LRU_LIMIT: usize = 50;
const INDEX_VERSION: u32 = 1;
const IMAGE_URL_PREFIX: &str = "neuink-image://";

static STORE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentImageSummary {
    pub status: String, // "pending" | "ready" | "failed"
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn default_bitmap_mime_type() -> String {
    "image/png".to_string()
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentImageRecord {
    pub image_id: String,
    pub original_hash: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
    pub width: u32,
    pub height: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bitmap_file: Option<String>,
    #[serde(default = "default_bitmap_mime_type")]
    pub bitmap_mime_type: String,
    pub bitmap_bytes: u64,
    pub preview_file: String,
    pub preview_width: u32,
    pub preview_height: u32,
    pub preview_bytes: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<AgentImageSummary>,
    #[serde(default)]
    pub pinned_conversations: Vec<String>,
    pub created_at: String,
    pub last_used_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct AgentImageIndex {
    version: u32,
    entries: HashMap<String, AgentImageRecord>,
}

impl Default for AgentImageIndex {
    fn default() -> Self {
        Self {
            version: INDEX_VERSION,
            entries: HashMap::new(),
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentImageMeta {
    pub image_id: String,
    pub original_hash: String,
    pub image_url: String,
    pub preview_abs_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
    pub width: u32,
    pub height: u32,
    pub preview_width: u32,
    pub preview_height: u32,
    pub size_bytes: u64,
    pub bitmap_available: bool,
    pub deduplicated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<AgentImageSummary>,
}

#[derive(Clone, Debug)]
pub struct AgentImagePreviewBytes {
    pub image_id: String,
    pub bytes: Vec<u8>,
    pub mime_type: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Clone, Debug)]
pub struct AgentImageOriginalBytes {
    pub image_id: String,
    pub bytes: Vec<u8>,
    pub mime_type: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Clone, Debug)]
pub struct AgentImageViewBytes {
    pub image_id: String,
    pub mode: &'static str,
    pub region: Option<[u32; 4]>,
    pub bytes: Vec<u8>,
    pub mime_type: &'static str,
    pub source_width: u32,
    pub source_height: u32,
    pub output_width: u32,
    pub output_height: u32,
}

fn invalid(message: &str) -> WorkspaceError {
    std::io::Error::new(std::io::ErrorKind::InvalidData, message).into()
}

fn safe_identifier(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 100
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

fn safe_relative_asset(rel: &str) -> bool {
    !rel.is_empty()
        && !rel.starts_with('/')
        && !rel.starts_with('\\')
        && !rel.contains("..")
        && rel.split('/').all(|seg| {
            !seg.is_empty()
                && seg
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
        })
}

fn ensure_store_dirs(root: &Path) -> Result<PathBuf, WorkspaceError> {
    let canonical_root = fs::canonicalize(root)?;
    let layout = WorkspaceLayout::new(&canonical_root);
    let store_dir = layout.agent_image_store_dir();
    fs::create_dir_all(store_dir.join("bitmaps"))?;
    fs::create_dir_all(store_dir.join("previews"))?;
    let canonical_store = fs::canonicalize(&store_dir)?;
    if !canonical_store.starts_with(&canonical_root) {
        return Err(invalid("Image store escapes workspace"));
    }
    Ok(canonical_store)
}

fn store_file_lock(store_dir: &Path) -> Result<fs::File, WorkspaceError> {
    let path = store_dir.join("store.lock");
    let file = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)?;
    file.lock()
        .map_err(|_| invalid("无法获取图片存储锁，请稍后重试"))?;
    Ok(file)
}

fn read_index(store_dir: &Path) -> Result<AgentImageIndex, WorkspaceError> {
    let path = store_dir.join("index.json");
    if !path.exists() {
        return Ok(AgentImageIndex::default());
    }
    let bytes = fs::read(&path)?;
    let parsed: AgentImageIndex =
        serde_json::from_slice(&bytes).map_err(|_| invalid("图片索引文件已损坏"))?;
    if parsed.version != INDEX_VERSION {
        return Err(invalid("不支持的图片索引版本"));
    }
    Ok(parsed)
}

fn write_index(store_dir: &Path, index: &AgentImageIndex) -> Result<(), WorkspaceError> {
    atomic_write_json(store_dir.join("index.json"), index)
}

fn resolve_asset_path(store_dir: &Path, rel: &str) -> Result<PathBuf, WorkspaceError> {
    if !safe_relative_asset(rel) {
        return Err(invalid("图片路径非法"));
    }
    let path = store_dir.join(rel);
    if path.exists() && !fs::canonicalize(&path)?.starts_with(store_dir) {
        return Err(invalid("图片路径超出资料库范围"));
    }
    Ok(path)
}

fn sanitize_file_name(file_name: Option<&str>) -> Option<String> {
    file_name
        .and_then(|value| Path::new(value).file_name())
        .and_then(|name| name.to_str())
        .map(|name| name.trim())
        .filter(|name| !name.is_empty())
        .map(|name| name.chars().take(160).collect())
}

fn record_to_meta(
    store_dir: &Path,
    record: &AgentImageRecord,
    deduplicated: bool,
) -> AgentImageMeta {
    let preview_abs_path = store_dir
        .join(&record.preview_file)
        .to_string_lossy()
        .into_owned();
    AgentImageMeta {
        image_id: record.image_id.clone(),
        original_hash: record.original_hash.clone(),
        image_url: format!("{IMAGE_URL_PREFIX}{}", record.image_id),
        preview_abs_path,
        file_name: record.file_name.clone(),
        width: record.width,
        height: record.height,
        preview_width: record.preview_width,
        preview_height: record.preview_height,
        size_bytes: if record.bitmap_bytes > 0 {
            record.bitmap_bytes
        } else {
            record.preview_bytes
        },
        bitmap_available: record.bitmap_file.is_some(),
        deduplicated,
        summary: record.summary.clone(),
    }
}

fn make_image_id(index: &AgentImageIndex, original_hash: &str) -> String {
    let short = format!("img_{}", &original_hash[..16.min(original_hash.len())]);
    let collision = index
        .entries
        .values()
        .any(|entry| entry.image_id == short && entry.original_hash != original_hash);
    if collision {
        format!("img_{original_hash}")
    } else {
        short
    }
}

fn pin_conversation(record: &mut AgentImageRecord, conversation_id: &str) {
    if !record
        .pinned_conversations
        .iter()
        .any(|id| id == conversation_id)
    {
        record.pinned_conversations.push(conversation_id.to_string());
    }
}

fn evict_global_bitmap_lru(
    store_dir: &Path,
    index: &mut AgentImageIndex,
    active_conversation_id: &str,
    limit: usize,
) {
    let mut bitmap_count = index
        .entries
        .values()
        .filter(|entry| entry.bitmap_file.is_some())
        .count();
    if bitmap_count <= limit {
        return;
    }

    let mut candidates: Vec<(String, String)> = index
        .entries
        .iter()
        .filter(|(_, entry)| {
            entry.bitmap_file.is_some()
                && !entry
                    .pinned_conversations
                    .iter()
                    .any(|cid| cid == active_conversation_id)
        })
        .map(|(hash, entry)| (hash.clone(), entry.last_used_at.clone()))
        .collect();
    candidates.sort_by(|left, right| left.1.cmp(&right.1).then_with(|| left.0.cmp(&right.0)));

    for (hash, _) in candidates {
        if bitmap_count <= limit {
            break;
        }
        if let Some(entry) = index.entries.get_mut(&hash) {
            if let Some(rel) = entry.bitmap_file.take() {
                if let Ok(path) = resolve_asset_path(store_dir, &rel) {
                    let _ = fs::remove_file(path);
                }
                entry.bitmap_bytes = 0;
                bitmap_count = bitmap_count.saturating_sub(1);
            }
        }
    }
}

pub fn ingest_bytes(
    root: &Path,
    conversation_id: &str,
    raw_bytes: &[u8],
    file_name: Option<&str>,
) -> Result<AgentImageMeta, WorkspaceError> {
    ingest_bytes_with_limit(
        root,
        conversation_id,
        raw_bytes,
        file_name,
        GLOBAL_BITMAP_LRU_LIMIT,
    )
}

pub(crate) fn ingest_bytes_with_limit(
    root: &Path,
    conversation_id: &str,
    raw_bytes: &[u8],
    file_name: Option<&str>,
    lru_limit: usize,
) -> Result<AgentImageMeta, WorkspaceError> {
    if !safe_identifier(conversation_id) {
        return Err(invalid("无效的对话标识"));
    }
    if raw_bytes.is_empty() {
        return Err(invalid("图片内容为空"));
    }

    // Deduplicate using BLAKE3 on the raw original bytes BEFORE bitmap conversion.
    let original_hash = blake3::hash(raw_bytes).to_hex().to_string();
    let clean_name = sanitize_file_name(file_name);

    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| invalid("图片存储锁不可用"))?;
    let store_dir = ensure_store_dirs(root)?;
    let _file_lock = store_file_lock(&store_dir)?;
    let mut index = read_index(&store_dir)?;
    let now = Utc::now().to_rfc3339();

    if let Some(existing) = index.entries.get_mut(&original_hash) {
        let bitmap_ok = existing
            .bitmap_file
            .as_deref()
            .and_then(|rel| resolve_asset_path(&store_dir, rel).ok())
            .is_some_and(|path| path.is_file());
        let preview_ok = resolve_asset_path(&store_dir, &existing.preview_file)
            .ok()
            .is_some_and(|path| path.is_file());
        if bitmap_ok && preview_ok {
            pin_conversation(existing, conversation_id);
            existing.last_used_at = now;
            if existing.file_name.is_none() && clean_name.is_some() {
                existing.file_name = clean_name;
            }
            let meta = record_to_meta(&store_dir, existing, true);
            evict_global_bitmap_lru(&store_dir, &mut index, conversation_id, lru_limit);
            write_index(&store_dir, &index)?;
            return Ok(meta);
        }
    }

    let normalized = decode_and_normalize_image(raw_bytes)?;
    let bitmap_rel = format!("bitmaps/{original_hash}.{}", normalized.bitmap_ext);
    let preview_rel = format!("previews/{original_hash}.jpg");
    atomic_write(
        resolve_asset_path(&store_dir, &bitmap_rel)?,
        &normalized.bitmap_bytes,
    )?;
    atomic_write(
        resolve_asset_path(&store_dir, &preview_rel)?,
        &normalized.preview_jpeg_bytes,
    )?;

    let previous = index.entries.get(&original_hash).cloned();
    let image_id = previous
        .as_ref()
        .map(|entry| entry.image_id.clone())
        .unwrap_or_else(|| make_image_id(&index, &original_hash));
    let mut pinned = previous
        .as_ref()
        .map(|entry| entry.pinned_conversations.clone())
        .unwrap_or_default();
    if !pinned.iter().any(|id| id == conversation_id) {
        pinned.push(conversation_id.to_string());
    }

    let record = AgentImageRecord {
        image_id,
        original_hash: original_hash.clone(),
        file_name: clean_name.or_else(|| previous.as_ref().and_then(|p| p.file_name.clone())),
        width: normalized.width,
        height: normalized.height,
        bitmap_file: Some(bitmap_rel),
        bitmap_mime_type: normalized.bitmap_mime_type.to_string(),
        bitmap_bytes: normalized.bitmap_bytes.len() as u64,
        preview_file: preview_rel,
        preview_width: normalized.preview_width,
        preview_height: normalized.preview_height,
        preview_bytes: normalized.preview_jpeg_bytes.len() as u64,
        summary: previous.as_ref().and_then(|p| p.summary.clone()),
        pinned_conversations: pinned,
        created_at: previous
            .as_ref()
            .map(|p| p.created_at.clone())
            .unwrap_or_else(|| now.clone()),
        last_used_at: now,
    };
    let meta = record_to_meta(&store_dir, &record, false);
    index.entries.insert(original_hash, record);
    evict_global_bitmap_lru(&store_dir, &mut index, conversation_id, lru_limit);
    write_index(&store_dir, &index)?;
    Ok(meta)
}

pub fn ingest_path(
    root: &Path,
    conversation_id: &str,
    source_path: &Path,
) -> Result<AgentImageMeta, WorkspaceError> {
    let metadata = fs::metadata(source_path).map_err(|_| invalid("无法读取指定的图片文件"))?;
    if !metadata.is_file() {
        return Err(invalid("指定路径不是有效文件"));
    }
    if metadata.len() as usize > crate::agent_image_processing::MAX_INPUT_IMAGE_BYTES {
        return Err(invalid("图片超过 20 MB 大小限制"));
    }
    let bytes = fs::read(source_path)?;
    let file_name = source_path.file_name().and_then(|name| name.to_str());
    ingest_bytes(root, conversation_id, &bytes, file_name)
}

fn find_by_image_id_mut<'a>(
    index: &'a mut AgentImageIndex,
    image_id: &str,
) -> Option<&'a mut AgentImageRecord> {
    index
        .entries
        .values_mut()
        .find(|entry| entry.image_id == image_id)
}

pub fn read_preview(
    root: &Path,
    conversation_id: &str,
    image_id: &str,
) -> Result<AgentImagePreviewBytes, WorkspaceError> {
    if !safe_identifier(conversation_id) || !safe_identifier(image_id) {
        return Err(invalid("图片或对话标识无效"));
    }
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| invalid("图片存储锁不可用"))?;
    let store_dir = ensure_store_dirs(root)?;
    let _file_lock = store_file_lock(&store_dir)?;
    let mut index = read_index(&store_dir)?;
    let record = find_by_image_id_mut(&mut index, image_id)
        .ok_or_else(|| invalid("找不到指定的图片记录"))?;
    if !record
        .pinned_conversations
        .iter()
        .any(|id| id == conversation_id)
    {
        return Err(invalid("无权访问不属于当前对话的图片"));
    }
    let path = resolve_asset_path(&store_dir, &record.preview_file)?;
    if !path.is_file() {
        return Err(invalid("图片缩略图文件缺失"));
    }
    let bytes = fs::read(path)?;
    let result = AgentImagePreviewBytes {
        image_id: record.image_id.clone(),
        bytes,
        mime_type: "image/jpeg".to_string(),
        width: record.preview_width,
        height: record.preview_height,
    };
    record.last_used_at = Utc::now().to_rfc3339();
    write_index(&store_dir, &index)?;
    Ok(result)
}

pub fn read_original(
    root: &Path,
    conversation_id: &str,
    image_id: &str,
) -> Result<AgentImageOriginalBytes, WorkspaceError> {
    if !safe_identifier(conversation_id) || !safe_identifier(image_id) {
        return Err(invalid("图片或对话标识无效"));
    }
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| invalid("图片存储锁不可用"))?;
    let store_dir = ensure_store_dirs(root)?;
    let _file_lock = store_file_lock(&store_dir)?;
    let mut index = read_index(&store_dir)?;
    let record = find_by_image_id_mut(&mut index, image_id)
        .ok_or_else(|| invalid("找不到指定的图片记录"))?;
    if !record
        .pinned_conversations
        .iter()
        .any(|id| id == conversation_id)
    {
        return Err(invalid("无权访问不属于当前对话的图片"));
    }
    let Some(bitmap_rel) = record.bitmap_file.clone() else {
        return Err(invalid(
            "IMAGE_EVICTED: 该历史图片的高清原图缓存已超出全局 50 张 LRU 上限并被清理，仅保留目录索引与低清缩略图。",
        ));
    };
    let bitmap_path = resolve_asset_path(&store_dir, &bitmap_rel)?;
    if !bitmap_path.is_file() {
        return Err(invalid(
            "IMAGE_EVICTED: 该图片的高清原图文件已不存在，仅保留目录索引与缩略图。",
        ));
    }
    let bytes = fs::read(bitmap_path)?;
    let mime_type = if record.bitmap_mime_type.trim().is_empty() {
        default_bitmap_mime_type()
    } else {
        record.bitmap_mime_type.clone()
    };
    let result = AgentImageOriginalBytes {
        image_id: record.image_id.clone(),
        bytes,
        mime_type,
        width: record.width,
        height: record.height,
    };
    record.last_used_at = Utc::now().to_rfc3339();
    write_index(&store_dir, &index)?;
    Ok(result)
}

pub fn read_view(
    root: &Path,
    conversation_id: &str,
    image_id: &str,
    region: Option<[u32; 4]>,
) -> Result<AgentImageViewBytes, WorkspaceError> {
    if !safe_identifier(conversation_id) || !safe_identifier(image_id) {
        return Err(invalid("图片或对话标识无效"));
    }
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| invalid("图片存储锁不可用"))?;
    let store_dir = ensure_store_dirs(root)?;
    let _file_lock = store_file_lock(&store_dir)?;
    let mut index = read_index(&store_dir)?;
    let record = find_by_image_id_mut(&mut index, image_id)
        .ok_or_else(|| invalid("找不到指定的图片记录"))?;
    if !record
        .pinned_conversations
        .iter()
        .any(|id| id == conversation_id)
    {
        return Err(invalid("无权访问不属于当前对话的图片"));
    }
    let Some(bitmap_rel) = record.bitmap_file.clone() else {
        return Err(invalid(
            "IMAGE_EVICTED: 该历史图片的高清原图缓存已超出全局 50 张 LRU 上限并被清理，仅保留目录索引与低清缩略图。",
        ));
    };
    let bitmap_path = resolve_asset_path(&store_dir, &bitmap_rel)?;
    if !bitmap_path.is_file() {
        return Err(invalid(
            "IMAGE_EVICTED: 该图片的高清原图文件已不存在，仅保留目录索引与缩略图。",
        ));
    }
    let bitmap_bytes = fs::read(bitmap_path)?;
    let rendered = render_view_from_bitmap(&bitmap_bytes, region)?;
    record.last_used_at = Utc::now().to_rfc3339();
    write_index(&store_dir, &index)?;

    Ok(AgentImageViewBytes {
        image_id: image_id.to_string(),
        mode: if region.is_some() { "region" } else { "full" },
        region,
        bytes: rendered.bytes,
        mime_type: rendered.mime_type,
        source_width: rendered.source_width,
        source_height: rendered.source_height,
        output_width: rendered.output_width,
        output_height: rendered.output_height,
    })
}

pub fn update_summary(
    root: &Path,
    image_id: &str,
    status: &str,
    text: Option<String>,
    model: Option<String>,
    error: Option<String>,
) -> Result<AgentImageMeta, WorkspaceError> {
    if !safe_identifier(image_id) {
        return Err(invalid("无效的图片标识"));
    }
    if !matches!(status, "pending" | "ready" | "failed") {
        return Err(invalid("无效的图片索引状态"));
    }
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| invalid("图片存储锁不可用"))?;
    let store_dir = ensure_store_dirs(root)?;
    let _file_lock = store_file_lock(&store_dir)?;
    let mut index = read_index(&store_dir)?;
    let record = find_by_image_id_mut(&mut index, image_id)
        .ok_or_else(|| invalid("找不到指定的图片记录"))?;
    record.summary = Some(AgentImageSummary {
        status: status.to_string(),
        text: text.map(|t| t.trim().chars().take(200).collect()),
        model,
        updated_at: Utc::now().to_rfc3339(),
        error: error.map(|e| e.trim().chars().take(300).collect()),
    });
    let meta = record_to_meta(&store_dir, record, false);
    write_index(&store_dir, &index)?;
    Ok(meta)
}

pub fn list_conversation_images(
    root: &Path,
    conversation_id: &str,
) -> Result<Vec<AgentImageMeta>, WorkspaceError> {
    if !safe_identifier(conversation_id) {
        return Err(invalid("无效的对话标识"));
    }
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| invalid("图片存储锁不可用"))?;
    let store_dir = ensure_store_dirs(root)?;
    let _file_lock = store_file_lock(&store_dir)?;
    let index = read_index(&store_dir)?;
    let mut items: Vec<(&AgentImageRecord, AgentImageMeta)> = index
        .entries
        .values()
        .filter(|entry| {
            entry
                .pinned_conversations
                .iter()
                .any(|id| id == conversation_id)
        })
        .map(|entry| (entry, record_to_meta(&store_dir, entry, false)))
        .collect();
    items.sort_by(|left, right| left.0.created_at.cmp(&right.0.created_at));
    Ok(items.into_iter().map(|(_, meta)| meta).collect())
}

pub fn unpin_conversation(root: &Path, conversation_id: &str) -> Result<(), WorkspaceError> {
    if !safe_identifier(conversation_id) {
        return Err(invalid("无效的对话标识"));
    }
    let _guard = STORE_LOCK
        .lock()
        .map_err(|_| invalid("图片存储锁不可用"))?;
    let store_dir = ensure_store_dirs(root)?;
    let _file_lock = store_file_lock(&store_dir)?;
    let mut index = read_index(&store_dir)?;

    let mut orphaned_hashes = Vec::new();
    for (hash, entry) in index.entries.iter_mut() {
        entry.pinned_conversations.retain(|id| id != conversation_id);
        if entry.pinned_conversations.is_empty() {
            orphaned_hashes.push(hash.clone());
        }
    }

    for hash in orphaned_hashes {
        if let Some(entry) = index.entries.remove(&hash) {
            if let Some(rel) = entry.bitmap_file {
                if let Ok(path) = resolve_asset_path(&store_dir, &rel) {
                    let _ = fs::remove_file(path);
                }
            }
            if let Ok(path) = resolve_asset_path(&store_dir, &entry.preview_file) {
                let _ = fs::remove_file(path);
            }
        }
    }

    write_index(&store_dir, &index)?;
    Ok(())
}

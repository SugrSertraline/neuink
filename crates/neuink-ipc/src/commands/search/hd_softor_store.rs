//! One HD-SoftOR tracker file per workspace.
//!
//! The file lives at `.neuink-cache/search/hd-softor-tracker.json`. A changed
//! visual-model identity drops the history so one model's reliability is not
//! applied to another. A missing identity leaves the stored identity alone.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use neuink_search::OnlineHybridTracker;
use neuink_workspace::{atomic_write_json, WorkspaceLayout};
use serde::{Deserialize, Serialize};

const SCHEMA_VERSION: u32 = 2;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
struct PersistedHdSoftorTracker {
    #[serde(default)]
    schema_version: u32,
    #[serde(default)]
    visual_identity: String,
    /// Semantic text-embedding identity: RRF score distributions are only comparable
    /// under one text encoder.
    #[serde(default)]
    text_identity: String,
    /// Effective text-reranker configuration identity (mode/transport/model/instruction).
    #[serde(default)]
    rerank_identity: String,
    #[serde(default)]
    tracker: OnlineHybridTracker,
}

impl Default for PersistedHdSoftorTracker {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            visual_identity: String::new(),
            text_identity: String::new(),
            rerank_identity: String::new(),
            tracker: OnlineHybridTracker::default(),
        }
    }
}

fn cache() -> &'static Mutex<HashMap<PathBuf, PersistedHdSoftorTracker>> {
    static CACHE: std::sync::OnceLock<Mutex<HashMap<PathBuf, PersistedHdSoftorTracker>>> =
        std::sync::OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn tracker_path(root: &Path) -> PathBuf {
    WorkspaceLayout::new(root).hd_softor_tracker_file()
}

fn tracker_lock_path(root: &Path) -> PathBuf {
    tracker_path(root).with_extension("lock")
}

/// Exclusive OS lock for read-modify-write of the tracker file across processes. The
/// file directory is created here because the first search may run before indexing.
fn lock_tracker_file(path: &Path) -> Result<std::fs::File, String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("HD-SoftOR 历史目录创建失败：{error}"))?;
    }
    let file = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)
        .map_err(|error| format!("HD-SoftOR 历史锁文件打开失败：{error}"))?;
    file.try_lock()
        .map_err(|_| "另一个进程正在更新 HD-SoftOR 历史".to_string())?;
    Ok(file)
}

fn load_or_empty(path: &Path) -> PersistedHdSoftorTracker {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return PersistedHdSoftorTracker::default();
        }
        Err(error) => {
            eprintln!("hd-softor tracker unreadable, starting empty: {error}");
            return PersistedHdSoftorTracker::default();
        }
    };
    match serde_json::from_slice(&bytes) {
        Ok(value) => value,
        Err(error) => {
            eprintln!("hd-softor tracker corrupt, starting empty: {error}");
            PersistedHdSoftorTracker::default()
        }
    }
}

fn reconcile(
    persisted: &mut PersistedHdSoftorTracker,
    visual_identity: Option<&str>,
    text_identity: Option<&str>,
    rerank_identity: Option<&str>,
) {
    let mut reset = persisted.schema_version != SCHEMA_VERSION;
    if reset {
        let kept_visual = std::mem::take(&mut persisted.visual_identity);
        let kept_text = std::mem::take(&mut persisted.text_identity);
        let kept_rerank = std::mem::take(&mut persisted.rerank_identity);
        *persisted = PersistedHdSoftorTracker::default();
        persisted.visual_identity = kept_visual;
        persisted.text_identity = kept_text;
        persisted.rerank_identity = kept_rerank;
    }
    for (stored, incoming) in [
        (&mut persisted.visual_identity, visual_identity),
        (&mut persisted.text_identity, text_identity),
        (&mut persisted.rerank_identity, rerank_identity),
    ] {
        let Some(incoming) = incoming.map(str::trim).filter(|value| !value.is_empty()) else {
            continue;
        };
        if stored != incoming {
            *stored = incoming.to_string();
            reset = true;
        }
    }
    if reset {
        persisted.tracker = OnlineHybridTracker::default();
    }
}

/// Loads the workspace tracker from disk under a process mutex and an OS file lock, runs
/// a fallible `body`, then writes the file back on success. A failed body leaves both
/// the file and the process cache untouched. The persistence/lock warning is returned
/// separately so a search still runs even when another process holds the tracker lock.
pub(crate) fn with_tracker_result<T, E>(
    root: &Path,
    visual_identity: Option<&str>,
    text_identity: Option<&str>,
    rerank_identity: Option<&str>,
    body: impl FnOnce(&mut OnlineHybridTracker) -> Result<T, E>,
) -> (Result<T, E>, Option<String>) {
    let path = tracker_path(root);
    let mut guard = match cache().lock() {
        Ok(guard) => guard,
        Err(_) => {
            let mut scratch = OnlineHybridTracker::default();
            let result = body(&mut scratch);
            return (result, Some("HD-SoftOR 历史锁不可用".to_string()));
        }
    };
    let _file_lock = match lock_tracker_file(&tracker_lock_path(root)) {
        Ok(file) => file,
        Err(message) => {
            let mut scratch = OnlineHybridTracker::default();
            let result = body(&mut scratch);
            return (result, Some(message));
        }
    };
    // Read from disk under both locks: another process may have advanced the history
    // since this process last wrote it, so a process-local cache alone would drop updates.
    let mut persisted = load_or_empty(&path);
    reconcile(
        &mut persisted,
        visual_identity,
        text_identity,
        rerank_identity,
    );
    let result = body(&mut persisted.tracker);
    let warning = match &result {
        Ok(_) => match atomic_write_json(&path, &persisted) {
            Ok(()) => {
                guard.insert(root.to_path_buf(), persisted);
                None
            }
            Err(error) => Some(error.to_string()),
        },
        // The body mutates only the local in-memory tracker; keep both the file and the
        // process cache at their pre-body state when evidence recall or reranking fails.
        Err(_) => None,
    };
    (result, warning)
}

/// Loads the workspace tracker, runs an infallible `body`, then writes the file back.
pub(crate) fn with_tracker<T>(
    root: &Path,
    identity: Option<&str>,
    body: impl FnOnce(&mut OnlineHybridTracker) -> T,
) -> Result<T, String> {
    let (result, warning) = with_tracker_result(root, identity, None, None, |tracker| {
        Ok::<T, ()>(body(tracker))
    });
    let value = result.expect("infallible tracker body");
    warning.map_or(Ok(value), Err)
}

/// Drops the cached tracker and deletes the file when it exists.
pub(crate) fn reset(root: &Path) -> Result<(), String> {
    let mut guard = cache()
        .lock()
        .map_err(|_| "HD-SoftOR 历史锁不可用".to_string())?;
    let _file_lock = lock_tracker_file(&tracker_lock_path(root))
        .map_err(|message| format!("HD-SoftOR 历史锁不可用：{message}"))?;
    guard.remove(root);
    let path = tracker_path(root);
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

/// Records the visual model that future fused queries should trust.
/// A note that fails must not fail indexing.
pub(crate) fn note_visual_identity(root: &Path, identity: &str) -> Result<(), String> {
    with_tracker(root, Some(identity), |_| ())
}

#[cfg(test)]
pub(crate) fn forget_cache() {
    if let Ok(mut guard) = cache().lock() {
        guard.clear();
    }
}

#[cfg(test)]
fn forget_cached(root: &Path) {
    if let Ok(mut guard) = cache().lock() {
        guard.remove(root);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use neuink_config::HdSoftorSettings;
    use neuink_search::score_and_update;

    fn pair() -> (Vec<(String, String, f32)>, Vec<(String, String, f32)>) {
        (
            vec![
                ("a".to_string(), "a".to_string(), 2.0),
                ("b".to_string(), "b".to_string(), 1.0),
            ],
            vec![
                ("b".to_string(), "b".to_string(), 0.9),
                ("a".to_string(), "a".to_string(), 0.2),
            ],
        )
    }

    fn advance(tracker: &mut OnlineHybridTracker) {
        let (text, visual) = pair();
        let _ = score_and_update(tracker, &HdSoftorSettings::default(), &text, &visual);
    }

    #[test]
    fn tracker_file_is_atomic_and_survives_dropping_the_cache() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let path = tracker_path(root);
        with_tracker(root, Some("model-a"), advance).unwrap();
        assert!(path.is_file());
        forget_cached(root);
        let count = with_tracker(root, Some("model-a"), |tracker| {
            let seen = tracker.query_count();
            advance(tracker);
            seen
        })
        .unwrap();
        assert_eq!(count, 1);
        forget_cache();
        let count = with_tracker(root, Some("model-a"), |tracker| tracker.query_count()).unwrap();
        assert_eq!(count, 2);
    }

    #[test]
    fn identity_change_resets_history_and_a_missing_identity_does_not() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        with_tracker(root, Some("model-a"), |tracker| {
            advance(tracker);
            advance(tracker);
        })
        .unwrap();
        forget_cached(root);
        let count = with_tracker(root, None, |tracker| tracker.query_count()).unwrap();
        assert_eq!(count, 2);
        let saved: PersistedHdSoftorTracker =
            serde_json::from_slice(&std::fs::read(tracker_path(root)).unwrap()).unwrap();
        assert_eq!(saved.visual_identity, "model-a");

        forget_cached(root);
        let count = with_tracker(root, Some("model-b"), |tracker| tracker.query_count()).unwrap();
        assert_eq!(count, 0);
        let saved: PersistedHdSoftorTracker =
            serde_json::from_slice(&std::fs::read(tracker_path(root)).unwrap()).unwrap();
        assert_eq!(saved.visual_identity, "model-b");
        assert_eq!(saved.schema_version, SCHEMA_VERSION);
    }

    #[test]
    fn text_and_rerank_identity_changes_reset_history() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let (result, warning) = with_tracker_result(
            root,
            Some("visual-a"),
            Some("text-a"),
            Some("rerank-a"),
            |tracker| {
                advance(tracker);
                advance(tracker);
                Ok::<(), ()>(())
            },
        );
        result.unwrap();
        assert!(warning.is_none());

        forget_cached(root);
        let count = with_tracker_result(
            root,
            Some("visual-a"),
            Some("text-a"),
            Some("rerank-a"),
            |tracker| Ok::<_, ()>(tracker.query_count()),
        )
        .0
        .unwrap();
        assert_eq!(count, 2);

        forget_cached(root);
        let count = with_tracker_result(
            root,
            Some("visual-a"),
            Some("text-b"),
            Some("rerank-a"),
            |tracker| Ok::<_, ()>(tracker.query_count()),
        )
        .0
        .unwrap();
        assert_eq!(count, 0);

        forget_cached(root);
        let count = with_tracker_result(
            root,
            Some("visual-a"),
            Some("text-b"),
            Some("rerank-b"),
            |tracker| Ok::<_, ()>(tracker.query_count()),
        )
        .0
        .unwrap();
        assert_eq!(count, 0);

        let saved: PersistedHdSoftorTracker =
            serde_json::from_slice(&std::fs::read(tracker_path(root)).unwrap()).unwrap();
        assert_eq!(saved.text_identity, "text-b");
        assert_eq!(saved.rerank_identity, "rerank-b");
        assert_eq!(saved.schema_version, SCHEMA_VERSION);
    }

    #[test]
    fn failed_body_rolls_back_the_tracker_and_leaves_the_file_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let path = tracker_path(root);
        with_tracker(root, Some("model-a"), advance).unwrap();
        let before = std::fs::read(&path).unwrap();

        forget_cached(root);
        let (result, warning): (Result<(), &str>, Option<String>) = with_tracker_result(
            root,
            Some("model-a"),
            None,
            None,
            |tracker| {
                advance(tracker);
                Err("simulated evidence failure")
            },
        );
        assert!(result.is_err());
        assert!(warning.is_none());
        assert_eq!(std::fs::read(&path).unwrap(), before);

        forget_cached(root);
        let count = with_tracker(root, Some("model-a"), |tracker| tracker.query_count()).unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn corrupt_json_starts_empty_and_is_rewritten() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let path = tracker_path(root);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, b"{not json").unwrap();
        forget_cached(root);
        let count = with_tracker(root, Some("model-a"), |tracker| {
            let seen = tracker.query_count();
            advance(tracker);
            seen
        })
        .unwrap();
        assert_eq!(count, 0);
        let saved: PersistedHdSoftorTracker =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(saved.tracker.query_count(), 1);
        assert_eq!(saved.visual_identity, "model-a");
    }

    #[test]
    fn reset_removes_the_file_and_a_missing_file_is_fine() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        with_tracker(root, Some("model-a"), advance).unwrap();
        reset(root).unwrap();
        assert!(!tracker_path(root).exists());
        reset(root).unwrap();
        let count = with_tracker(root, Some("model-a"), |tracker| tracker.query_count()).unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn tracker_reads_fresh_disk_state_and_respects_a_foreign_file_lock() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        with_tracker(root, Some("model-a"), advance).unwrap();
        let path = tracker_path(root);

        // Simulate another process advancing the tracker without touching our cache.
        let mut external = PersistedHdSoftorTracker::default();
        external.visual_identity = "model-a".to_string();
        advance(&mut external.tracker);
        advance(&mut external.tracker);
        atomic_write_json(&path, &external).unwrap();
        let count = with_tracker(root, Some("model-a"), |tracker| tracker.query_count()).unwrap();
        assert_eq!(count, 2);

        let held = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(tracker_lock_path(root))
            .unwrap();
        held.try_lock().expect("test holds tracker lock");
        let before = std::fs::read(&path).unwrap();
        let (result, warning) = with_tracker_result(
            root,
            Some("model-a"),
            None,
            None,
            |tracker| {
                advance(tracker);
                Ok::<(), ()>(())
            },
        );
        assert!(result.is_ok());
        assert!(warning.is_some());
        assert_eq!(std::fs::read(&path).unwrap(), before);
        drop(held);
        let count = with_tracker(root, Some("model-a"), |tracker| tracker.query_count()).unwrap();
        assert_eq!(count, 2);
    }
}

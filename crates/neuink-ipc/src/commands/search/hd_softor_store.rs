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

const SCHEMA_VERSION: u32 = 1;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
struct PersistedHdSoftorTracker {
    #[serde(default)]
    schema_version: u32,
    #[serde(default)]
    visual_identity: String,
    #[serde(default)]
    tracker: OnlineHybridTracker,
}

impl Default for PersistedHdSoftorTracker {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            visual_identity: String::new(),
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

fn reconcile(persisted: &mut PersistedHdSoftorTracker, identity: Option<&str>) {
    if persisted.schema_version != SCHEMA_VERSION {
        let kept = std::mem::take(&mut persisted.visual_identity);
        *persisted = PersistedHdSoftorTracker::default();
        persisted.visual_identity = kept;
    }
    let Some(identity) = identity.map(str::trim).filter(|value| !value.is_empty()) else {
        return;
    };
    if persisted.visual_identity != identity {
        persisted.tracker = OnlineHybridTracker::default();
        persisted.visual_identity = identity.to_string();
    }
}

/// Loads the workspace tracker, runs `body`, then writes the file back.
/// The process cache is held for the whole call so two searches cannot
/// interleave an update.
pub(crate) fn with_tracker<T>(
    root: &Path,
    identity: Option<&str>,
    body: impl FnOnce(&mut OnlineHybridTracker) -> T,
) -> Result<T, String> {
    let path = tracker_path(root);
    let mut guard = cache()
        .lock()
        .map_err(|_| "HD-SoftOR 历史锁不可用".to_string())?;
    let persisted = guard
        .entry(root.to_path_buf())
        .or_insert_with(|| load_or_empty(&path));
    reconcile(persisted, identity);
    let value = body(&mut persisted.tracker);
    atomic_write_json(&path, &*persisted).map_err(|error| error.to_string())?;
    Ok(value)
}

/// Drops the cached tracker and deletes the file when it exists.
pub(crate) fn reset(root: &Path) -> Result<(), String> {
    let mut guard = cache()
        .lock()
        .map_err(|_| "HD-SoftOR 历史锁不可用".to_string())?;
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
}

//! One HD-SoftOR tracker file per workspace.
//!
//! The file lives at `.neuink-cache/search/hd-softor-tracker.json`. A changed
//! visual- or text-model identity drops the history so one model's reliability
//! is not applied to another. A missing identity leaves the stored identity alone.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use neuink_search::OnlineHybridTracker;
use neuink_workspace::{atomic_write_json, WorkspaceLayout};
use serde::{Deserialize, Serialize};

const SCHEMA_VERSION: u32 = 2;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct PersistedHdSoftorTracker {
    #[serde(default)]
    schema_version: u32,
    #[serde(default)]
    visual_identity: String,
    /// Semantic text-embedding identity. The tracker history is only valid for
    /// the text score distribution that produced it.
    #[serde(default)]
    text_identity: String,
    #[serde(default)]
    tracker: OnlineHybridTracker,
}

impl Default for PersistedHdSoftorTracker {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            visual_identity: String::new(),
            text_identity: String::new(),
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

fn reconcile(
    persisted: &mut PersistedHdSoftorTracker,
    visual_identity: Option<&str>,
    text_identity: Option<&str>,
) {
    if persisted.schema_version != SCHEMA_VERSION {
        let kept_visual = std::mem::take(&mut persisted.visual_identity);
        let kept_text = std::mem::take(&mut persisted.text_identity);
        *persisted = PersistedHdSoftorTracker::default();
        persisted.visual_identity = kept_visual;
        persisted.text_identity = kept_text;
    }
    let mut reset = false;
    if let Some(identity) = visual_identity.map(str::trim).filter(|value| !value.is_empty()) {
        if persisted.visual_identity != identity {
            persisted.visual_identity = identity.to_string();
            reset = true;
        }
    }
    if let Some(identity) = text_identity.map(str::trim).filter(|value| !value.is_empty()) {
        if persisted.text_identity != identity {
            persisted.text_identity = identity.to_string();
            reset = true;
        }
    }
    if reset {
        persisted.tracker = OnlineHybridTracker::default();
    }
}

/// Loads the workspace tracker, runs `body`, then writes the file back when it changed.
/// The process cache is held for the whole call so two updates cannot interleave. The
/// persistence warning is returned separately; a failed (Err) body rolls tracker state
/// back and leaves the file untouched.
fn with_tracker_scope<T, E>(
    root: &Path,
    visual_identity: Option<&str>,
    text_identity: Option<&str>,
    body: impl FnOnce(&mut OnlineHybridTracker) -> Result<T, E>,
) -> (Result<T, E>, Option<String>) {
    let path = tracker_path(root);
    let mut guard = match cache().lock() {
        Ok(guard) => guard,
        Err(_) => {
            // A poisoned cache must not make search unavailable. Run the body on a
            // scratch tracker and report that its state will not be persisted.
            let mut scratch = PersistedHdSoftorTracker::default();
            let result = body(&mut scratch.tracker);
            return (result, Some("HD-SoftOR 历史锁不可用".to_string()));
        }
    };
    let persisted = guard
        .entry(root.to_path_buf())
        .or_insert_with(|| load_or_empty(&path));
    let before = persisted.clone();
    reconcile(persisted, visual_identity, text_identity);
    let result = body(&mut persisted.tracker);
    let error = match &result {
        Ok(_) if *persisted == before => None,
        Ok(_) => atomic_write_json(&path, &*persisted).err().map(|error| error.to_string()),
        Err(_) => {
            // A failed search must not advance the shared online history.
            *persisted = before;
            None
        }
    };
    (result, error)
}

/// Visual-identity-only fallible wrapper used by tests and generic callers. The
/// unified search passes both identities through [`with_tracker_identities`].
pub(crate) fn with_tracker_result<T, E>(
    root: &Path,
    visual_identity: Option<&str>,
    body: impl FnOnce(&mut OnlineHybridTracker) -> Result<T, E>,
) -> (Result<T, E>, Option<String>) {
    with_tracker_scope(root, visual_identity, None, body)
}

/// Infallible-body convenience wrapper with only a visual identity.
pub(crate) fn with_tracker<T>(
    root: &Path,
    identity: Option<&str>,
    body: impl FnOnce(&mut OnlineHybridTracker) -> T,
) -> (T, Option<String>) {
    let (result, error) = with_tracker_result(root, identity, |tracker| Ok::<T, ()>(body(tracker)));
    (result.expect("infallible tracker body"), error)
}

/// Infallible-body wrapper that reconciles both model identities before updating.
pub(crate) fn with_tracker_identities<T>(
    root: &Path,
    visual_identity: Option<&str>,
    text_identity: Option<&str>,
    body: impl FnOnce(&mut OnlineHybridTracker) -> T,
) -> (T, Option<String>) {
    let (result, error) = with_tracker_scope(root, visual_identity, text_identity, |tracker| {
        Ok::<T, ()>(body(tracker))
    });
    (result.expect("infallible tracker body"), error)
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
    let (_, error) = with_tracker(root, Some(identity), |_| ());
    error.map_or(Ok(()), Err)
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
    use neuink_search::{score_and_update, HdSoftorScoreMode};

    fn tracked<T>(
        root: &Path,
        identity: Option<&str>,
        body: impl FnOnce(&mut OnlineHybridTracker) -> T,
    ) -> T {
        let (value, warning) = with_tracker(root, identity, body);
        assert!(warning.is_none(), "unexpected tracker warning: {warning:?}");
        value
    }

    fn tracked_identities<T>(
        root: &Path,
        visual: Option<&str>,
        text: Option<&str>,
        body: impl FnOnce(&mut OnlineHybridTracker) -> T,
    ) -> T {
        let (value, warning) = with_tracker_identities(root, visual, text, body);
        assert!(warning.is_none(), "unexpected tracker warning: {warning:?}");
        value
    }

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
        let _ = score_and_update(
            tracker,
            &HdSoftorSettings::default(),
            &text,
            &visual,
            HdSoftorScoreMode::Natural,
        );
    }

    #[test]
    fn tracker_file_is_atomic_and_survives_dropping_the_cache() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let path = tracker_path(root);
        tracked(root, Some("model-a"), advance);
        assert!(path.is_file());
        forget_cached(root);
        let count = tracked(root, Some("model-a"), |tracker| {
            let seen = tracker.query_count();
            advance(tracker);
            seen
        });
        assert_eq!(count, 1);
        forget_cache();
        let count = tracked(root, Some("model-a"), |tracker| tracker.query_count());
        assert_eq!(count, 2);
    }

    #[test]
    fn identity_change_resets_history_and_a_missing_identity_does_not() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        tracked(root, Some("model-a"), |tracker| {
            advance(tracker);
            advance(tracker);
        });
        forget_cached(root);
        let count = tracked(root, None, |tracker| tracker.query_count());
        assert_eq!(count, 2);
        let saved: PersistedHdSoftorTracker =
            serde_json::from_slice(&std::fs::read(tracker_path(root)).unwrap()).unwrap();
        assert_eq!(saved.visual_identity, "model-a");

        forget_cached(root);
        let count = tracked(root, Some("model-b"), |tracker| tracker.query_count());
        assert_eq!(count, 0);
        let saved: PersistedHdSoftorTracker =
            serde_json::from_slice(&std::fs::read(tracker_path(root)).unwrap()).unwrap();
        assert_eq!(saved.visual_identity, "model-b");
        assert_eq!(saved.schema_version, SCHEMA_VERSION);
    }

    #[test]
    fn text_identity_change_resets_history_without_visual_change() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        tracked_identities(root, Some("visual-a"), Some("text-a"), |tracker| {
            advance(tracker);
        });
        forget_cached(root);
        let count =
            tracked_identities(root, Some("visual-a"), Some("text-a"), |tracker| {
                tracker.query_count()
            });
        assert_eq!(count, 1);
        forget_cached(root);
        let count =
            tracked_identities(root, Some("visual-a"), Some("text-b"), |tracker| {
                tracker.query_count()
            });
        assert_eq!(count, 0);
        let saved: PersistedHdSoftorTracker =
            serde_json::from_slice(&std::fs::read(tracker_path(root)).unwrap()).unwrap();
        assert_eq!(saved.visual_identity, "visual-a");
        assert_eq!(saved.text_identity, "text-b");

        forget_cached(root);
        let count =
            tracked_identities(root, Some("visual-a"), None, |tracker| {
                let seen = tracker.query_count();
                advance(tracker);
                seen
            });
        assert_eq!(count, 0);
        let count =
            tracked_identities(root, Some("visual-a"), None, |tracker| tracker.query_count());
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
        let count = tracked(root, Some("model-a"), |tracker| {
            let seen = tracker.query_count();
            advance(tracker);
            seen
        });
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
        tracked(root, Some("model-a"), advance);
        reset(root).unwrap();
        assert!(!tracker_path(root).exists());
        reset(root).unwrap();
        let count = tracked(root, Some("model-a"), |tracker| tracker.query_count());
        assert_eq!(count, 0);
    }

    #[test]
    fn failed_search_rolls_back_online_history_and_leaves_the_file_unchanged() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        tracked(root, Some("model-a"), advance);
        let path = tracker_path(root);
        let before = std::fs::read(&path).unwrap();
        forget_cached(root);
        let (result, warning) = with_tracker_result(root, Some("model-a"), |tracker| {
            advance(tracker);
            Err::<(), &'static str>("search failed")
        });
        assert_eq!(result.unwrap_err(), "search failed");
        assert!(warning.is_none());
        assert_eq!(std::fs::read(&path).unwrap(), before);
        let count = tracked(root, Some("model-a"), |tracker| tracker.query_count());
        assert_eq!(count, 1);
    }

    #[test]
    fn unchanged_tracker_does_not_create_a_file() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let (count, warning) = with_tracker(root, None, |tracker| tracker.query_count());
        assert_eq!(count, 0);
        assert!(warning.is_none());
        assert!(!tracker_path(root).exists());
    }

    #[test]
    fn tracker_write_failure_keeps_the_body_result() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let path = tracker_path(root);
        // A directory at the tracker path forces atomic_write_json to fail.
        std::fs::create_dir_all(&path).unwrap();
        let (result, warning) =
            with_tracker_result::<i32, &'static str>(root, Some("model-a"), |_| Ok(7));
        assert_eq!(result, Ok(7));
        assert!(warning.is_some());
    }
}

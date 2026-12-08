//! Reuse only acknowledged snapshots; pending uploads still verify exact bytes.
use super::wire;
use crate::replica::Replica;
use neuink_sync_protocol::document::EntityDocument;
use std::{
    collections::BTreeMap,
    path::PathBuf,
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};

struct Cached {
    stamp: String,
    checked: Instant,
    documents: Vec<EntityDocument>,
}
type Key = (PathBuf, String);
fn cache() -> &'static Mutex<BTreeMap<Key, Cached>> {
    static CACHE: OnceLock<Mutex<BTreeMap<Key, Cached>>> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}

pub(super) fn get(
    root: PathBuf,
    entry: &str,
    stamp: &str,
    replica: &Replica,
) -> Option<Vec<EntityDocument>> {
    let mut cache = cache().lock().ok()?;
    let key = (root, entry.into());
    let item = cache.get(&key)?;
    let usable = item.stamp == stamp
        && item.checked.elapsed() < Duration::from_secs(600)
        && item.documents.iter().all(|doc| {
            wire::encode(doc).ok().is_some_and(|value| {
                replica
                    .settled_content(&doc.entity_id, Some(&value))
                    .unwrap_or(false)
            })
        });
    if usable {
        Some(item.documents.clone())
    } else {
        cache.remove(&key);
        None
    }
}

pub(super) fn put(root: PathBuf, entry: &str, stamp: String, documents: Vec<EntityDocument>) {
    if let Ok(mut cache) = cache().lock() {
        if cache.len() >= 4096 {
            cache.clear();
        }
        cache.insert(
            (root, entry.into()),
            Cached {
                stamp,
                checked: Instant::now(),
                documents,
            },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reuse_requires_unchanged_acknowledged_content_and_expires() {
        let dir = tempfile::tempdir().unwrap();
        let workspace = neuink_workspace::Workspace::create(dir.path()).unwrap();
        let binding = super::super::test_support::binding();
        workspace.bind_sync(&binding).unwrap();
        let entry = workspace.create_entry("Cache").unwrap();
        let bundle =
            neuink_workspace::sync_export::export_entry(dir.path(), entry.id.as_str()).unwrap();
        let docs = bundle.manifest().documents.clone();
        let mut replica = super::super::test_support::replica(&workspace, &binding);
        for doc in &docs {
            replica
                .edit(
                    &doc.entity_id,
                    doc.kind.clone(),
                    Some(&wire::encode(doc).unwrap()),
                )
                .unwrap();
        }
        let root = dir.path().canonicalize().unwrap();
        put(root.clone(), entry.id.as_str(), "a".into(), docs.clone());
        assert!(get(root.clone(), entry.id.as_str(), "a", &replica).is_none());
        for (index, operation) in replica.pending().unwrap().iter().enumerate() {
            replica
                .acknowledge(&operation.operation_id, index as u64 + 1)
                .unwrap();
        }
        put(root.clone(), entry.id.as_str(), "a".into(), docs.clone());
        assert!(get(root.clone(), entry.id.as_str(), "a", &replica).is_some());
        assert!(get(root.clone(), entry.id.as_str(), "b", &replica).is_none());
        put(root.clone(), entry.id.as_str(), "a".into(), docs);
        cache()
            .lock()
            .unwrap()
            .get_mut(&(root.clone(), entry.id.to_string()))
            .unwrap()
            .checked = Instant::now() - Duration::from_secs(601);
        assert!(get(root, entry.id.as_str(), "a", &replica).is_none());
    }
}

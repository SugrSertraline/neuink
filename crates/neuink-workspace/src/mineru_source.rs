use crate::{atomic_write_json, Workspace, WorkspaceError};
use neuink_domain::{EntryId, EntryMeta};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, fs};

const SOURCE_FILE: &str = "mineru-source.json";

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct MineruSource {
    pub item_id: String,
    pub content_hash: String,
}

impl Workspace {
    /// Publish the complete catalog entry and its device-only identity together.
    pub fn index_mineru_source(
        &self,
        source: MineruSource,
        confirmed_duplicate_hash: Option<&str>,
        prepare: impl FnOnce(&Workspace) -> Result<EntryMeta, WorkspaceError>,
    ) -> Result<(EntryMeta, bool), WorkspaceError> {
        if let Some(id) = self.mineru_matches()?.get(&source.item_id) {
            return Ok((self.read_entry(id)?, false));
        }
        fs::create_dir_all(self.layout().cache_dir())?;
        let staging = tempfile::Builder::new()
            .prefix("mineru-import-")
            .tempdir_in(self.layout().cache_dir())?;
        let staged = Workspace::create(staging.path())?;
        let entry = prepare(&staged)?;
        let pdf = entry.pdf.as_ref().ok_or_else(|| WorkspaceError::PdfMissing(entry.id.to_string()))?;

        let _guard = self.begin_tag_safe_mutation()?;
        // A manual import and a background scan may have prepared the same source.
        if let Some(id) = self.mineru_matches()?.get(&source.item_id) {
            return Ok((self.read_entry(id)?, false));
        }
        if confirmed_duplicate_hash != Some(pdf.content_hash.as_str()) {
            if let Some(duplicate) = self.find_pdf_duplicate(&pdf.content_hash)?.filter(|entry| entry.in_trash) {
                return Err(WorkspaceError::MineruImport(format!(
                    "相同内容的 PDF 已在回收站：“{}”。请先恢复已有条目。", duplicate.title
                )));
            }
        }
        let directory = staged.layout().entry_dir(&entry.id);
        atomic_write_json(directory.join(SOURCE_FILE), &[source])?;
        let destination = self.layout().entry_dir(&entry.id);
        if destination.exists() {
            return Err(WorkspaceError::EntryAlreadyExists(entry.id.to_string()));
        }
        fs::rename(directory, destination)?;
        Ok((entry, true))
    }

    pub fn mineru_source_records(
        &self,
    ) -> Result<HashMap<String, (EntryId, String)>, WorkspaceError> {
        let mut result = HashMap::new();
        for entry in self.list_entries()? {
            let path = self.layout().entry_dir(&entry.id).join(SOURCE_FILE);
            match fs::read(path) {
                Ok(bytes) => {
                    let sources: Vec<MineruSource> = serde_json::from_slice(&bytes)?;
                    for source in sources {
                        result.insert(source.item_id, (entry.id.clone(), source.content_hash));
                    }
                }
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(error.into()),
            }
        }
        Ok(result)
    }

    pub fn mineru_matches(&self) -> Result<HashMap<String, EntryId>, WorkspaceError> {
        Ok(self
            .mineru_source_records()?
            .into_iter()
            .map(|(source, (entry, _))| (source, entry))
            .collect())
    }

    pub fn record_mineru_source(
        &self,
        entry_id: &EntryId,
        item_id: String,
        content_hash: String,
    ) -> Result<(), WorkspaceError> {
        let _guard = self.begin_tag_safe_mutation()?;
        self.read_entry(entry_id)?;
        let path = self.layout().entry_dir(entry_id).join(SOURCE_FILE);
        let mut sources: Vec<MineruSource> = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes)?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(error) => return Err(error.into()),
        };
        if let Some(source) = sources.iter_mut().find(|source| source.item_id == item_id) {
            source.content_hash = content_hash;
        } else {
            sources.push(MineruSource {
                item_id,
                content_hash,
            });
        }
        atomic_write_json(&path, &sources)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interrupted_and_overlapping_scans_never_publish_an_unmarked_paper() {
        let dir = tempfile::tempdir().unwrap();
        let workspace = Workspace::create(dir.path()).unwrap();
        let source = MineruSource { item_id: "result".into(), content_hash: "zip-hash".into() };
        let prepare = |staged: &Workspace| {
            let entry = staged.create_entry("Indexed result")?;
            staged.import_pdf_bytes_with_confirmation(&entry.id, "paper.pdf", b"%PDF-fixture", None)
        };
        let interrupted = workspace.index_mineru_source(source.clone(), None, |staged| {
            prepare(staged)?;
            assert!(crate::sync_inventory::preview(dir.path())?.entries.is_empty());
            Err(WorkspaceError::MineruImport("interrupted".into()))
        });
        assert!(interrupted.is_err());
        assert!(workspace.list_entries().unwrap().is_empty());
        assert!(workspace.list_trashed_entries().unwrap().is_empty());

        let (entry, created) = workspace.index_mineru_source(source.clone(), None, |staged| {
            let prepared = prepare(staged)?;
            let (first, published) = workspace.index_mineru_source(source, None, prepare)?;
            assert!(published);
            assert!(crate::sync_export::is_source_cache(dir.path(), first.id.as_str())?);
            assert!(crate::sync_inventory::preview(dir.path())?.entries.is_empty());
            Ok(prepared)
        }).unwrap();
        assert!(!created);
        assert_eq!(workspace.list_entries().unwrap(), vec![entry]);
    }

    #[test]
    fn records_and_discovers_mineru_source() {
        let dir = tempfile::tempdir().unwrap();
        let workspace = Workspace::create(dir.path()).unwrap();
        let entry = workspace.create_entry("Paper").unwrap();
        workspace
            .record_mineru_source(&entry.id, "source-id".into(), "hash".into())
            .unwrap();
        workspace
            .record_mineru_source(&entry.id, "another-id".into(), "hash-2".into())
            .unwrap();
        assert_eq!(workspace.mineru_matches().unwrap()["source-id"], entry.id);
        assert_eq!(workspace.mineru_matches().unwrap()["another-id"], entry.id);
        assert_eq!(
            workspace.entry_source_kinds().unwrap()[entry.id.as_str()].kinds,
            ["mineru"]
        );
    }
}

use std::path::{Path, PathBuf};

use neuink_domain::{EntryId, NoteId};

#[derive(Clone, Debug)]
pub struct WorkspaceLayout {
    root: PathBuf,
}

impl WorkspaceLayout {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn workspace_file(&self) -> PathBuf {
        self.root.join("neuink.workspace.json")
    }

    pub fn entries_dir(&self) -> PathBuf {
        self.root.join("entries")
    }

    pub fn trash_dir(&self) -> PathBuf {
        self.root.join("trash")
    }

    pub fn trashed_entries_dir(&self) -> PathBuf {
        self.trash_dir().join("entries")
    }

    pub fn conversations_dir(&self) -> PathBuf {
        self.root.join("conversations")
    }

    pub fn agent_image_store_dir(&self) -> PathBuf {
        self.conversations_dir().join(".image-store")
    }

    pub fn cache_dir(&self) -> PathBuf {
        self.root.join(".neuink-cache")
    }

    pub fn entry_dir(&self, entry_id: &EntryId) -> PathBuf {
        self.entries_dir().join(entry_id.as_str())
    }

    pub fn trashed_entry_dir(&self, entry_id: &EntryId) -> PathBuf {
        self.trashed_entries_dir().join(entry_id.as_str())
    }

    pub fn entry_meta_file(&self, entry_id: &EntryId) -> PathBuf {
        self.entry_dir(entry_id).join("entry.meta.json")
    }

    pub fn entry_pdf_file(&self, entry_id: &EntryId) -> PathBuf {
        self.entry_dir(entry_id).join("paper.pdf")
    }

    pub fn entry_segments_file(&self, entry_id: &EntryId) -> PathBuf {
        self.entry_dir(entry_id).join("paper.segments.json")
    }

    pub fn entry_annotations_file(&self, entry_id: &EntryId) -> PathBuf {
        self.entry_dir(entry_id).join("paper.annotations.json")
    }

    pub fn entry_translation_file(&self, entry_id: &EntryId) -> PathBuf {
        self.entry_dir(entry_id).join("paper.translation.json")
    }

    pub fn entry_reading_state_file(&self, entry_id: &EntryId) -> PathBuf {
        self.entry_dir(entry_id).join("paper.reading.json")
    }

    pub fn entry_segment_notes_file(&self, entry_id: &EntryId) -> PathBuf {
        self.entry_dir(entry_id).join("segment-notes.json")
    }

    pub fn entry_notes_dir(&self, entry_id: &EntryId) -> PathBuf {
        self.entry_dir(entry_id).join("notes")
    }

    pub fn entry_trash_dir(&self, entry_id: &EntryId) -> PathBuf {
        self.entry_dir(entry_id).join(".trash")
    }

    pub fn entry_trash_index_file(&self, entry_id: &EntryId) -> PathBuf {
        self.entry_trash_dir(entry_id).join("items.json")
    }

    pub fn entry_trash_notes_dir(&self, entry_id: &EntryId) -> PathBuf {
        self.entry_trash_dir(entry_id).join("notes")
    }

    pub fn entry_note_file(&self, entry_id: &EntryId, note_id: &NoteId) -> PathBuf {
        self.entry_notes_dir(entry_id)
            .join(format!("{}.md", note_id.as_str()))
    }

    pub fn entry_note_assets_dir(&self, entry_id: &EntryId, note_id: &NoteId) -> PathBuf {
        self.entry_notes_dir(entry_id)
            .join(format!("{}.assets", note_id.as_str()))
    }

    pub fn entry_note_links_file(&self, entry_id: &EntryId, note_id: &NoteId) -> PathBuf {
        self.entry_notes_dir(entry_id)
            .join(format!("{}.links.json", note_id.as_str()))
    }

    pub fn entry_mineru_output_dir(&self, entry_id: &EntryId) -> PathBuf {
        self.entry_dir(entry_id).join("mineru-output")
    }

    pub fn entry_mineru_output_zip(&self, entry_id: &EntryId) -> PathBuf {
        self.entry_mineru_output_dir(entry_id).join("full.zip")
    }

    pub fn search_cache_dir(&self) -> PathBuf {
        self.cache_dir().join("search")
    }

    pub fn hd_softor_tracker_file(&self) -> PathBuf {
        self.search_cache_dir().join("hd-softor-tracker.json")
    }
}

#[cfg(test)]
mod tests {
    use super::WorkspaceLayout;

    #[test]
    fn hd_softor_tracker_lives_under_the_search_cache() {
        let layout = WorkspaceLayout::new("library");
        assert_eq!(
            layout.hd_softor_tracker_file(),
            layout
                .cache_dir()
                .join("search")
                .join("hd-softor-tracker.json")
        );
    }
}

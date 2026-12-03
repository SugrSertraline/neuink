use super::{error, Result, SyncDocumentChange};
use crate::{sync_export::collections, sync_journal::WorkspaceSyncBinding, Workspace};

impl Workspace {
    pub fn apply_sync_collection(
        &self,
        binding: &WorkspaceSyncBinding,
        change: &SyncDocumentChange,
    ) -> Result<()> {
        let _guard = self.begin_tag_safe_mutation().map_err(error)?;
        self.check_sync_binding(binding)?;
        change.target.validate().map_err(str::to_owned)?;
        let definitions =
            serde_json::from_value(change.target.payload["definitions"].clone()).map_err(error)?;
        let canonical = collections::field_definitions_document(definitions).map_err(error)?;
        if canonical != change.target {
            return Err("未知或不完整的资料库属性配置，未写入".into());
        }
        let current = collections::export_collections_locked(self.layout().root())
            .map_err(error)?
            .into_iter()
            .find(|d| d.entity_id == canonical.entity_id);
        if current.as_ref() == Some(&canonical) {
            return Ok(());
        }
        if current != change.expected {
            return Err("本地属性配置已改变，请处理冲突".into());
        }
        let root = self.layout().root().canonicalize().map_err(error)?;
        let path =
            crate::sync_export::files::safe_path(&root, "field-definitions.json").map_err(error)?;
        crate::atomic_write_json(path, &canonical.payload["definitions"]).map_err(error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn field_configuration_rejects_stale_overwrite_and_unknown_collection() {
        let dir = tempfile::tempdir().unwrap();
        let workspace = Workspace::create(dir.path()).unwrap();
        let binding = WorkspaceSyncBinding {
            server_id: "1".repeat(64),
            account_id: "2".repeat(64),
            library_id: "3".repeat(64),
            epoch: "4".repeat(64),
        };
        workspace.bind_sync(&binding).unwrap();
        let definitions = serde_json::from_value(serde_json::json!([
            {"name":"Level","kind":"select","options":["A","B"],"hidden":false}
        ]))
        .unwrap();
        let target = collections::field_definitions_document(definitions).unwrap();
        let change = SyncDocumentChange {
            expected: None,
            target: target.clone(),
        };
        workspace.apply_sync_collection(&binding, &change).unwrap();
        workspace.apply_sync_collection(&binding, &change).unwrap(); // retry is idempotent
        let mut updated = target.clone();
        updated.payload["definitions"][0]["options"] = serde_json::json!(["A", "B", "C"]);
        assert!(workspace
            .apply_sync_collection(
                &binding,
                &SyncDocumentChange {
                    expected: None,
                    target: updated.clone(),
                }
            )
            .is_err());
        workspace
            .apply_sync_collection(
                &binding,
                &SyncDocumentChange {
                    expected: Some(target),
                    target: updated.clone(),
                },
            )
            .unwrap();
        let saved = std::fs::read(dir.path().join("field-definitions.json")).unwrap();
        updated.entity_id = "collection:provider-settings".into();
        assert!(workspace
            .apply_sync_collection(
                &binding,
                &SyncDocumentChange {
                    expected: None,
                    target: updated,
                }
            )
            .is_err());
        assert_eq!(
            saved,
            std::fs::read(dir.path().join("field-definitions.json")).unwrap()
        );
        assert!(!dir.path().join("provider-settings.json").exists());
    }
}

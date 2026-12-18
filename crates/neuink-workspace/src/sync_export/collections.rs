//! Explicit personal-data allowlist. Never enumerate settings, provider caches,
//! Zotero/MinerU connections, credentials or arbitrary workspace files.
use super::{decode, files::Files, invalid};
use crate::field_definitions::FieldDefinition;
use neuink_sync_protocol::{document::EntityDocument, ObjectKind};
use std::{io, path::Path};

pub fn export_collections(root: &Path) -> io::Result<Vec<EntityDocument>> {
    let _guard = crate::tag_transaction::lock_metadata().map_err(io::Error::other)?;
    export_collections_locked(root)
}
pub(crate) fn export_collections_locked(root: &Path) -> io::Result<Vec<EntityDocument>> {
    let mut files = Files::new(root)?;
    let result = match files.read_optional("field-definitions.json")? {
        Some(bytes) => vec![field_definitions_document(decode(&bytes)?)?],
        None => Vec::new(),
    };
    files.verify()?;
    Ok(result)
}
pub(crate) fn field_definitions_document(
    definitions: Vec<FieldDefinition>,
) -> io::Result<EntityDocument> {
    crate::field_definitions::validate(&definitions).map_err(|e| invalid(&e.to_string()))?;
    Ok(EntityDocument {
        schema_version: 1,
        entity_id: "collection:field-definitions".into(),
        kind: ObjectKind::UserCollection,
        payload: serde_json::json!({"definitions":definitions}),
        resources: Vec::new(),
        references: Vec::new(),
    })
}

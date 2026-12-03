use super::test_support::{binding, exchange, replica};
use super::*;

#[tokio::test]
async fn personal_reading_and_field_definitions_roundtrip_without_source_caches() {
    let da = tempfile::tempdir().unwrap();
    let db = tempfile::tempdir().unwrap();
    let a = Workspace::create(da.path()).unwrap();
    let b = Workspace::create(db.path()).unwrap();
    let binding = binding();
    a.bind_sync(&binding).unwrap();
    b.bind_sync(&binding).unwrap();
    let paper = a.create_entry("Own paper").unwrap();
    let state = neuink_domain::ReadingState {
        total_active_ms: 12000,
        session_count: 2,
        page_count: 10,
        current_page_idx: Some(4),
        visited_pages: vec![0, 4],
        ..Default::default()
    };
    std::fs::write(
        a.layout().entry_reading_state_file(&paper.id),
        serde_json::to_vec(&state).unwrap(),
    )
    .unwrap();
    let definitions = serde_json::json!([{"name":"My classification","kind":"select","options":["A","B"],"hidden":false}]);
    std::fs::write(
        da.path().join("field-definitions.json"),
        serde_json::to_vec(&definitions).unwrap(),
    )
    .unwrap();
    for source in ["zotero", "mineru"] {
        let cache = a.create_entry("Source cache").unwrap();
        std::fs::write(
            a.layout()
                .entry_dir(&cache.id)
                .join(format!("{source}-source.json")),
            b"[{\"item_id\":\"source\"}]",
        )
        .unwrap();
        std::fs::write(
            a.layout().entry_reading_state_file(&cache.id),
            serde_json::to_vec(&state).unwrap(),
        )
        .unwrap();
    }
    let mut ra = replica(&a, &binding);
    let mut rb = replica(&b, &binding);
    let mut revision = 0;
    assert!(observe(&a, &mut ra, &binding, true)
        .unwrap()
        .failures
        .is_empty());
    assert!(ra
        .pending()
        .unwrap()
        .iter()
        .all(|op| !op.object_id.starts_with("entry:")
            || op.object_id == format!("entry:{}", paper.id)));
    exchange(&mut ra, &mut rb, &mut revision);
    let client = SyncClient::new("http://127.0.0.1:1").unwrap();
    let mut result = WorkspaceSyncResult::default();
    inbound::apply(&b, &client, &binding, "unused", &mut rb, &mut result)
        .await
        .unwrap();
    assert!(result.failures.is_empty(), "{:?}", result.failures);
    assert_eq!(b.list_entries().unwrap().len(), 1);
    assert_eq!(
        b.read_reading_state(&paper.id)
            .unwrap()
            .state
            .total_active_ms,
        12000
    );
    assert_eq!(
        b.read_reading_state(&paper.id)
            .unwrap()
            .state
            .current_page_idx,
        Some(4)
    );
    let actual: serde_json::Value =
        serde_json::from_slice(&std::fs::read(db.path().join("field-definitions.json")).unwrap())
            .unwrap();
    assert_eq!(actual, definitions);
    // Receiving these documents must not immediately publish identical copies.
    assert!(observe(&b, &mut rb, &binding, true)
        .unwrap()
        .failures
        .is_empty());
    assert!(rb.pending().unwrap().is_empty());
    // Both devices read offline from the same 12-second legacy baseline.
    for (workspace, id, ms) in [(&a, "session-a", 1000u64), (&b, "session-b", 2000)] {
        let mut current = workspace.read_reading_state(&paper.id).unwrap().state;
        current.total_active_ms += ms;
        current.session_count += 1;
        current.reading_sessions.push(
            serde_json::from_value(serde_json::json!({
                "id":id,"local_date":"2026-11-20","started_at":"2026-11-20T01:00:00Z",
                "ended_at":"2026-11-20T01:01:00Z","active_ms":ms
            }))
            .unwrap(),
        );
        std::fs::write(
            workspace.layout().entry_reading_state_file(&paper.id),
            serde_json::to_vec(&current).unwrap(),
        )
        .unwrap();
    }
    observe(&a, &mut ra, &binding, true).unwrap();
    observe(&b, &mut rb, &binding, true).unwrap();
    exchange(&mut ra, &mut rb, &mut revision);
    let mut result = WorkspaceSyncResult::default();
    inbound::apply(&b, &client, &binding, "unused", &mut rb, &mut result)
        .await
        .unwrap();
    assert!(result.failures.is_empty(), "{:?}", result.failures);
    assert!(rb.conflicts().unwrap().is_empty());
    assert_eq!(
        b.read_reading_state(&paper.id)
            .unwrap()
            .state
            .total_active_ms,
        15000
    );
    exchange(&mut rb, &mut ra, &mut revision);
    let mut result = WorkspaceSyncResult::default();
    inbound::apply(&a, &client, &binding, "unused", &mut ra, &mut result)
        .await
        .unwrap();
    assert!(result.failures.is_empty(), "{:?}", result.failures);
    assert_eq!(
        a.read_reading_state(&paper.id)
            .unwrap()
            .state
            .total_active_ms,
        15000
    );
    a.delete_entry(&paper.id).unwrap();
    for _ in 0..3 {
        observe(&a, &mut ra, &binding, true).unwrap();
        exchange(&mut ra, &mut rb, &mut revision);
    }
    let mut result = WorkspaceSyncResult::default();
    inbound::apply(&b, &client, &binding, "unused", &mut rb, &mut result)
        .await
        .unwrap();
    assert!(result.failures.is_empty(), "{:?}", result.failures);
    assert!(b.list_entries().unwrap().is_empty());
    assert_eq!(b.list_trashed_entries().unwrap().len(), 1);
    a.restore_entry(&paper.id).unwrap();
    observe(&a, &mut ra, &binding, true).unwrap();
    exchange(&mut ra, &mut rb, &mut revision);
    let mut result = WorkspaceSyncResult::default();
    inbound::apply(&b, &client, &binding, "unused", &mut rb, &mut result)
        .await
        .unwrap();
    assert!(result.failures.is_empty(), "{:?}", result.failures);
    assert_eq!(
        b.read_reading_state(&paper.id)
            .unwrap()
            .state
            .total_active_ms,
        15000
    );
}

use super::*;
use crate::commands::research::{self, arxiv_paper::ArxivMetadata, Paper};

pub(super) fn fixture() -> (tempfile::TempDir, PathBuf, Paper, ArxivPaper) {
    let dir = tempfile::tempdir().unwrap();
    neuink_workspace::Workspace::create(dir.path()).unwrap();
    let root = dir.path().canonicalize().unwrap();
    let (p, a) = fixture_papers();
    research::remember(&root, std::slice::from_ref(&p)).unwrap();
    arxiv_cache::remember(&root, std::slice::from_ref(&a)).unwrap();
    (dir, root, p, a)
}

pub(super) fn fixture_papers() -> (Paper, ArxivPaper) {
    let p = Paper {
        id: "arxiv:2401.00001v2".into(),
        title: "Legacy".into(),
        authors: vec!["A".into()],
        year: "2024".into(),
        abstract_text: "Short".into(),
        doi: "".into(),
        url: "https://arxiv.org/abs/2401.00001v2".into(),
        pdf_url: Some("https://arxiv.org/pdf/2401.00001v2".into()),
        provider: "arxiv".into(),
        evidence_level: "abstract".into(),
    };
    let mut a: ArxivPaper = p.clone().into();
    a.title = "Complete search".into();
    a.abstract_text = "Long abstract".repeat(1000);
    a.arxiv = ArxivMetadata {
        categories: Some(vec!["cs.LG".into()]),
        published: Some("2024-01-01T00:00:00Z".into()),
        ..Default::default()
    };
    (p, a)
}
pub(super) fn selection(id: &str, source: PaperCacheSource) -> PaperSelection {
    PaperSelection {
        paper_id: id.into(),
        cache_source: source,
        snapshot_id: None,
    }
}
pub(super) fn read(root: &PathBuf, selections: &[PaperSelection]) -> Vec<ArxivPaper> {
    preview(Preview {
        root: root.clone(),
        selections: selections.to_vec(),
    })
    .unwrap()
}
#[test]
fn split_caches_keep_same_id_versions_and_approvals_independent() {
    let (_dir, root, p, a) = fixture();
    let legacy = vec![selection(&p.id, PaperCacheSource::Research)];
    let search = vec![selection(&a.id, PaperCacheSource::ArxivSearch)];
    assert_eq!(read(&root, &legacy)[0], p.clone().into());
    assert_eq!(read(&root, &search)[0], a);
    approve(Approval {
        root: root.clone(),
        selections: search.clone(),
        expected: vec![a.clone()],
        approval_id: "split-search".into(),
    })
    .unwrap();
    assert!(consume(
        Preview {
            root: root.clone(),
            selections: legacy.clone()
        },
        "split-search"
    )
    .is_err());
    assert_eq!(
        consume(
            Preview {
                root: root.clone(),
                selections: search.clone()
            },
            "split-search"
        )
        .unwrap(),
        vec![a.clone()]
    );
    assert!(consume(
        Preview {
            root: root.clone(),
            selections: search.clone()
        },
        "split-search"
    )
    .is_err());
    let mut changed = a.clone();
    changed.arxiv.categories = Some(vec!["cs.AI".into()]);
    arxiv_cache::remember(&root, &[changed]).unwrap();
    assert!(approve(Approval {
        root: root.clone(),
        selections: search,
        expected: vec![a],
        approval_id: "stale".into()
    })
    .unwrap_err()
    .contains("变化"));
    assert_eq!(read(&root, &legacy)[0].title, "Legacy");
}
#[test]
fn mixed_preview_and_frozen_grant_keep_sources_order_and_workspace() {
    let (_dir, root, p, mut a) = fixture();
    a.id = "arxiv:2401.00002v3".into();
    arxiv_cache::remember(&root, &[a.clone()]).unwrap();
    let selections = vec![
        selection(&p.id, PaperCacheSource::Research),
        selection(&a.id, PaperCacheSource::ArxivSearch),
    ];
    let papers = read(&root, &selections);
    assert_eq!(papers, vec![p.into(), a.clone()]);
    approve(Approval {
        root: root.clone(),
        selections: selections.clone(),
        expected: papers.clone(),
        approval_id: "mixed".into(),
    })
    .unwrap();
    let (_other, other, _, _) = fixture();
    assert!(consume(
        Preview {
            root: other,
            selections: selections.clone()
        },
        "mixed"
    )
    .is_err());
    let mut wrong = selections.clone();
    wrong[1].cache_source = PaperCacheSource::Research;
    assert!(consume(
        Preview {
            root: root.clone(),
            selections: wrong
        },
        "mixed"
    )
    .is_err());
    // Execution uses the approved copy even after the unapproved cache changes.
    a.title = "Later cache".into();
    arxiv_cache::remember(&root, &[a]).unwrap();
    assert_eq!(
        consume(Preview { root, selections }, "mixed").unwrap(),
        papers
    );
}
#[test]
fn expiry_and_invalid_batches_do_not_cross_caches() {
    let (_dir, root, p, a) = fixture();
    let legacy = vec![selection(&p.id, PaperCacheSource::Research)];
    let search = vec![selection(&a.id, PaperCacheSource::ArxivSearch)];
    let mut other_version = a.clone();
    other_version.id = "arxiv:2401.00001v1".into();
    arxiv_cache::remember(&root, &[other_version.clone()]).unwrap();
    assert_eq!(
        read(
            &root,
            &[selection(&other_version.id, PaperCacheSource::ArxivSearch)]
        )[0]
        .id,
        other_version.id
    );
    {
        // Expire at the current instant: subtracting a TTL can underflow on freshly booted Windows.
        let mut rows = arxiv_cache::cache().lock().unwrap();
        rows.iter_mut()
            .find(|r| r.root == root && r.paper.id == a.id)
            .unwrap()
            .expires_at = Instant::now();
    }
    assert!(preview(Preview {
        root: root.clone(),
        selections: search.clone()
    })
    .is_err());
    assert_eq!(read(&root, &legacy)[0].title, "Legacy");
    let last = selection(&other_version.id, PaperCacheSource::ArxivSearch);
    assert!(preview(Preview {
        root: root.clone(),
        selections: vec![last.clone(), last.clone()]
    })
    .is_err());
    assert!(preview(Preview {
        root: root.clone(),
        selections: vec![last; 11]
    })
    .is_err());
    let selections = legacy;
    let papers = read(&root, &selections);
    approve(Approval {
        root: root.clone(),
        selections: selections.clone(),
        expected: papers,
        approval_id: "expiry".into(),
    })
    .unwrap();
    grants()
        .lock()
        .unwrap()
        .iter_mut()
        .find(|g| g.id == "expiry")
        .unwrap()
        .expires_at = Instant::now();
    assert!(consume(Preview { root, selections }, "expiry").is_err());
}

#[test]
fn capacity_is_independent_for_research_and_arxiv_candidates() {
    let (paper, arxiv) = fixture_papers();
    let root = std::path::Path::new("cache-capacity-fixture");
    let research = candidate_cache::Cache::default();
    let specialized = candidate_cache::Cache::default();
    let arxiv_rows: Vec<_> = (0..513)
        .map(|i| ArxivPaper { id: format!("arxiv:2402.{i:05}v1"), ..arxiv.clone() })
        .collect();
    let research_rows: Vec<_> = (0..513)
        .map(|i| Paper { id: format!("arxiv:2403.{i:05}v1"), ..paper.clone() })
        .collect();
    candidate_cache::remember(&research, root, std::slice::from_ref(&paper)).unwrap();
    candidate_cache::remember(&specialized, root, &arxiv_rows).unwrap();
    assert_eq!(candidate_cache::selected(&research, root, &[paper.id.clone()], |p| &p.id).unwrap(), vec![paper]);
    assert!(candidate_cache::selected(&specialized, root, &[arxiv_rows[0].id.clone()], |p| &p.id).is_err());

    candidate_cache::remember(&research, root, &research_rows).unwrap();
    assert!(candidate_cache::selected(&research, root, &[research_rows[0].id.clone()], |p| &p.id).is_err());
    assert_eq!(candidate_cache::selected(&research, root, &[research_rows[512].id.clone()], |p| &p.id).unwrap(), vec![research_rows[512].clone()]);
    assert_eq!(candidate_cache::selected(&specialized, root, &[arxiv_rows[512].id.clone()], |p| &p.id).unwrap(), vec![arxiv_rows[512].clone()]);
}

#[test]
fn report_candidate_keeps_its_snapshot_and_rejects_an_expired_one() {
    let (_dir, root, paper, _) = fixture();
    let output = research::remember_import_candidates(&root, std::slice::from_ref(&paper)).unwrap();
    let snapshot_id = output[0]["snapshot_id"].as_str().unwrap().to_owned();
    let candidate = PaperSelection {
        snapshot_id: Some(snapshot_id),
        ..selection(&paper.id, PaperCacheSource::Research)
    };
    let replacement = Paper { title: "Later recommendation".into(), ..paper.clone() };
    research::remember(&root, &[replacement]).unwrap();
    assert_eq!(read(&root, std::slice::from_ref(&candidate)), vec![paper.clone().into()]);

    let expired = {
        let mut rows = research::cache().lock().unwrap();
        rows.iter_mut().find(|row| row.root == root && row.paper == paper)
            .map(|row| row.expires_at = Instant::now()).is_some()
    };
    assert!(expired);
    assert_eq!(preview(Preview { root, selections: vec![candidate] }).unwrap_err(), candidate_cache::SNAPSHOT_EXPIRED);
}
#[test]
fn ten_papers_are_accepted_and_missing_mixed_record_rejects_entire_preview() {
    let (_dir, root, p, a) = fixture();
    let rows: Vec<_> = (0..10)
        .map(|i| {
            let mut x = a.clone();
            x.id = format!("arxiv:2404.{i:05}v1");
            x
        })
        .collect();
    arxiv_cache::remember(&root, &rows).unwrap();
    let selections: Vec<_> = rows
        .iter()
        .map(|p| selection(&p.id, PaperCacheSource::ArxivSearch))
        .collect();
    let papers = read(&root, &selections);
    assert_eq!(papers.len(), 10);
    approve(Approval {
        root: root.clone(),
        selections: selections.clone(),
        expected: papers,
        approval_id: "ten".into(),
    })
    .unwrap();
    assert_eq!(
        consume(
            Preview {
                root: root.clone(),
                selections
            },
            "ten"
        )
        .unwrap()
        .len(),
        10
    );
    assert!(preview(Preview {
        root,
        selections: vec![
            selection(&p.id, PaperCacheSource::Research),
            selection("missing", PaperCacheSource::ArxivSearch)
        ]
    })
    .is_err());
}

#[test]
fn changed_same_id_candidates_keep_exact_previews_and_approvals() {
    let (_dir, root, search, arxiv) = fixture();
    let mut daily = search.clone();
    daily.title = "Daily recommendation".into();
    let mut history = daily.clone();
    history.title = "Historical recommendation".into();
    let mut next_page = arxiv.clone();
    next_page.arxiv.rank = Some(12);

    let legacy = selection(&search.id, PaperCacheSource::Research);
    let exact = |source, id: String| PaperSelection {
        snapshot_id: Some(id),
        ..selection(&search.id, source)
    };
    let id = |paper: &Paper| {
        research::remember(&root, std::slice::from_ref(paper))
            .unwrap().remove(0)
    };
    let search_selection = exact(PaperCacheSource::Research, id(&search));
    let before_updates = read(&root, std::slice::from_ref(&search_selection));
    let daily_selection = exact(PaperCacheSource::Research, id(&daily));
    let history_selection = exact(PaperCacheSource::Research, id(&history));
    let arxiv_id = |paper: &ArxivPaper| {
        arxiv_cache::remember(&root, std::slice::from_ref(paper))
            .unwrap().remove(0)
    };
    let arxiv_selection = exact(PaperCacheSource::ArxivSearch, arxiv_id(&arxiv));
    let next_selection = exact(PaperCacheSource::ArxivSearch, arxiv_id(&next_page));

    assert!(preview(Preview { root: root.clone(), selections: vec![legacy] })
        .unwrap_err().contains("变化"));
    for (selection, expected) in [
        (search_selection.clone(), search.into()),
        (daily_selection, daily.into()),
        (history_selection, history.into()),
        (arxiv_selection, arxiv),
        (next_selection, next_page),
    ] {
        assert_eq!(read(&root, &[selection]), vec![expected]);
    }
    approve(Approval {
        root: root.clone(),
        selections: vec![search_selection.clone()],
        expected: before_updates.clone(),
        approval_id: "same-id-exact".into(),
    }).unwrap();
    assert_eq!(consume(Preview {
        root: root.clone(),
        selections: vec![search_selection.clone()],
    }, "same-id-exact").unwrap(), before_updates);

    let mut missing = search_selection;
    missing.snapshot_id = Some("no-longer-cached".into());
    assert!(approve(Approval {
        root,
        selections: vec![missing],
        expected: before_updates,
        approval_id: "same-id-expired".into(),
    }).unwrap_err().contains("过期"));
}

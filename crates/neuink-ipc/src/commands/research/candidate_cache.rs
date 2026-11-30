use serde::Serialize;
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant},
};

const MAX_PAPERS: usize = 512;
pub(super) const SNAPSHOT_EXPIRED: &str = "论文候选快照已过期，请重新检索或刷新推荐后确认";
const TTL: Duration = Duration::from_secs(3600);

pub(super) struct CachedPaper<P> {
    pub root: PathBuf,
    pub paper: P,
    pub expires_at: Instant,
    snapshot_id: String,
}

pub(super) type Cache<P> = Mutex<Vec<CachedPaper<P>>>;

fn hash_snapshot(value: &Value) -> Result<String, String> {
    let bytes = serde_json::to_vec(value).map_err(|_| "论文候选编码失败")?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

pub(super) fn wire_paper(paper: &impl Serialize) -> Result<Value, String> {
    let mut value = serde_json::to_value(paper).map_err(|_| "论文候选编码失败")?;
    value["snapshot_id"] = Value::String(hash_snapshot(&value)?);
    Ok(value)
}

pub(in crate::commands) fn snapshot_id(paper: &impl Serialize) -> Result<String, String> {
    let value = serde_json::to_value(paper).map_err(|_| "论文候选编码失败")?;
    hash_snapshot(&value)
}

pub(super) fn remember<P: Clone + Serialize>(
    cache: &Cache<P>,
    root: &Path,
    papers: &[P],
) -> Result<Vec<String>, String> {
    let snapshots = papers.iter().map(snapshot_id).collect::<Result<Vec<_>, _>>()?;
    let mut rows = cache.lock().map_err(|_| "检索缓存不可用")?;
    let now = Instant::now();
    rows.retain(|row| now < row.expires_at);
    for (paper, snapshot_id) in papers.iter().zip(&snapshots) {
        rows.retain(|row| row.root != root || row.snapshot_id != *snapshot_id);
        rows.push(CachedPaper {
            root: root.to_path_buf(),
            paper: paper.clone(),
            expires_at: now + TTL,
            snapshot_id: snapshot_id.clone(),
        });
    }
    let excess = rows.len().saturating_sub(MAX_PAPERS);
    rows.drain(..excess);
    Ok(snapshots)
}

pub(super) fn selected<P: Clone>(
    cache: &Cache<P>,
    root: &Path,
    ids: &[String],
    id: impl Fn(&P) -> &str,
) -> Result<Vec<P>, String> {
    select(
        cache,
        root,
        ids.iter().map(|id| (id.as_str(), None)),
        ids.len(),
        id,
    )
}

pub(super) fn select_one<P: Clone>(
    cache: &Cache<P>,
    root: &Path,
    paper_id: &str,
    snapshot_id: Option<&str>,
    id: impl Fn(&P) -> &str,
) -> Result<P, String> {
    select(cache, root, [(paper_id, snapshot_id)].into_iter(), 1, id)
        .map(|mut papers| papers.remove(0))
}

fn select<'a, P: Clone>(
    cache: &Cache<P>,
    root: &Path,
    ids: impl Iterator<Item = (&'a str, Option<&'a str>)>,
    count: usize,
    id: impl Fn(&P) -> &str,
) -> Result<Vec<P>, String> {
    if count == 0 || count > 10 {
        return Err("每批请选择 1–10 篇论文".into());
    }
    let rows = cache.lock().map_err(|_| "检索缓存不可用")?;
    let now = Instant::now();
    let mut selected = Vec::with_capacity(count);
    for (requested, snapshot_id) in ids {
        if selected.iter().any(|paper| id(paper) == requested) {
            return Err("论文选择重复".into());
        }
        let mut matches = rows.iter().filter(|row| {
            row.root == root
                && id(&row.paper) == requested
                && now < row.expires_at
                && snapshot_id.is_none_or(|snapshot| snapshot == row.snapshot_id)
        });
        let row = matches.next().ok_or(SNAPSHOT_EXPIRED)?;
        if matches.next().is_some() {
            return Err("论文候选信息已变化，请重新检索或刷新推荐后确认".into());
        }
        selected.push(row.paper.clone());
    }
    Ok(selected)
}

//! Independent cache for arxiv_search candidates.
use super::{
    arxiv_paper::ArxivPaper,
    candidate_cache::{self, Cache},
};
use std::{path::Path, sync::OnceLock};

pub(super) fn cache() -> &'static Cache<ArxivPaper> {
    static PAPERS: OnceLock<Cache<ArxivPaper>> = OnceLock::new();
    PAPERS.get_or_init(Default::default)
}

pub(super) fn remember(root: &Path, papers: &[ArxivPaper]) -> Result<Vec<String>, String> {
    candidate_cache::remember(cache(), root, papers)
}

#[cfg(test)]
pub(super) fn selected(request: &super::Selection) -> Result<Vec<ArxivPaper>, String> {
    let root = neuink_workspace::validate_workspace_read_only(&request.root)
        .map_err(|_| "资料库不可用，搜索不会修复或创建目录")?;
    candidate_cache::selected(cache(), &root, &request.paper_ids, |paper| &paper.id)
}

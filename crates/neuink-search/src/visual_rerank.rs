//! Visual cross-encoder rerank interface.
//!
//! A provider scores candidate images against a text query. The visual channel owns
//! candidate image loading and the safe fallback to cosine order.

use crate::SearchResult;

/// Outcome recorded for one visual recall pass.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VisualRerankOutcome {
    /// Disabled, or the gate did not apply to this query.
    Off,
    /// Candidate order was reranked.
    Applied,
    /// The reranker failed or could not load candidate images; order is unchanged.
    Unavailable,
}

impl VisualRerankOutcome {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Applied => "applied",
            Self::Unavailable => "unavailable",
        }
    }
}

pub trait VisualRerankProvider: Send + Sync {
    /// Scores one image per input, in the same order. Non-finite or mismatched output
    /// is an error so the caller keeps the original visual order.
    fn rerank_images(&self, query: &str, images: &[Vec<u8>]) -> SearchResult<Vec<f32>>;
}

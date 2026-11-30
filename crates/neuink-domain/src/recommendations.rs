use crate::paper::{Paper, RecommendationItem, SearchHit};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct LegacyPaper {
    pub id: String,
    pub title: String,
    pub authors: Vec<String>,
    pub year: String,
    pub abstract_text: String,
    pub doi: String,
    pub url: String,
    pub pdf_url: Option<String>,
    pub provider: String,
    pub evidence_level: String,
}

impl LegacyPaper {
    pub fn from_paper(paper: Paper, evidence_level: String) -> Self {
        Self {
            id: paper.id,
            title: paper.title,
            authors: paper.authors,
            year: paper.year.unwrap_or_default(),
            abstract_text: paper.abstract_text.unwrap_or_default(),
            doi: paper.doi.unwrap_or_default(),
            url: paper.url,
            pdf_url: paper.pdf_url,
            provider: paper.provider,
            evidence_level,
        }
    }
}

impl From<SearchHit> for LegacyPaper {
    fn from(hit: SearchHit) -> Self {
        Self::from_paper(hit.paper, hit.evidence_level)
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RecommendedPaper {
    #[serde(flatten)]
    pub paper: LegacyPaper,
    #[serde(skip_deserializing, skip_serializing_if = "Option::is_none")]
    pub snapshot_id: Option<String>,
    pub published: String,
    pub updated: String,
    pub categories: Vec<String>,
    pub reasons: Vec<String>,
    pub matched_interests: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub arxiv: Option<RecommendationArxivMetadata>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct RecommendationArxivMetadata {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub primary_category: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub journal_ref: Option<String>,
}

impl From<RecommendationItem> for RecommendedPaper {
    fn from(mut item: RecommendationItem) -> Self {
        let metadata = item.paper.arxiv.take().unwrap_or_default();
        let arxiv = RecommendationArxivMetadata {
            base_id: metadata.base_id,
            primary_category: metadata.primary_category,
            comment: metadata.comment,
            journal_ref: metadata.journal_ref,
        };
        Self {
            paper: LegacyPaper::from_paper(item.paper, "abstract".into()),
            snapshot_id: None,
            published: metadata.published.unwrap_or_default(),
            updated: metadata.updated.unwrap_or_default(),
            categories: metadata.categories.unwrap_or_default(),
            reasons: item.reasons,
            matched_interests: item.matched_interests,
            arxiv: (arxiv != RecommendationArxivMetadata::default()).then_some(arxiv),
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RecommendationBatch {
    pub date: String,
    pub generated_at: String,
    pub interest_key: String,
    pub interests: Vec<String>,
    pub papers: Vec<RecommendedPaper>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RecommendationFeedback {
    pub id: String,
    pub ignored: bool,
    pub saved: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Recommendations {
    pub version: u16,
    pub batches: Vec<RecommendationBatch>,
    pub feedback: Vec<RecommendationFeedback>,
    pub last_attempt_at: Option<String>,
    pub last_error: Option<String>,
    #[serde(default)]
    pub retry_after: Option<String>,
}
impl Default for Recommendations {
    fn default() -> Self {
        Self {
            version: 1,
            batches: vec![],
            feedback: vec![],
            last_attempt_at: None,
            last_error: None,
            retry_after: None,
        }
    }
}

use neuink_domain::paper::SearchHit;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct ArxivPaper {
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
    #[serde(flatten)]
    pub arxiv: ArxivMetadata,
}

// Optional on the wire so older records and non-arXiv providers keep their shape.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct ArxivMetadata {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub categories: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub primary_category: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub journal_ref: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rank: Option<u64>,
}

impl From<super::Paper> for ArxivPaper {
    fn from(p: super::Paper) -> Self {
        Self {
            id: p.id,
            title: p.title,
            authors: p.authors,
            year: p.year,
            abstract_text: p.abstract_text,
            doi: p.doi,
            url: p.url,
            pdf_url: p.pdf_url,
            provider: p.provider,
            evidence_level: p.evidence_level,
            arxiv: Default::default(),
        }
    }
}
impl From<ArxivPaper> for super::Paper {
    fn from(p: ArxivPaper) -> Self {
        Self {
            id: p.id,
            title: p.title,
            authors: p.authors,
            year: p.year,
            abstract_text: p.abstract_text,
            doi: p.doi,
            url: p.url,
            pdf_url: p.pdf_url,
            provider: p.provider,
            evidence_level: p.evidence_level,
        }
    }
}

impl From<&SearchHit> for ArxivPaper {
    fn from(hit: &SearchHit) -> Self {
        let mut paper = hit.paper.clone();
        let metadata = paper.arxiv.take();
        let mut legacy = Self::from(super::Paper::from_paper(paper, hit.evidence_level.clone()));
        // The search tool has always returned a canonical PDF URL for each arXiv ID.
        legacy.pdf_url = Some(super::arxiv_feed::pdf_url(&legacy.id));
        if let Some(metadata) = metadata {
            legacy.arxiv = ArxivMetadata {
                base_id: metadata.base_id,
                categories: metadata.categories,
                primary_category: metadata.primary_category,
                published: metadata.published,
                updated: metadata.updated,
                comment: metadata.comment,
                journal_ref: metadata.journal_ref,
                rank: hit.rank,
            };
        }
        legacy
    }
}

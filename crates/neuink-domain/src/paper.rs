#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ArxivMetadata {
    pub base_id: Option<String>,
    pub categories: Option<Vec<String>>,
    pub primary_category: Option<String>,
    pub published: Option<String>,
    pub updated: Option<String>,
    pub comment: Option<String>,
    pub journal_ref: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Paper {
    pub id: String,
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<String>,
    pub abstract_text: Option<String>,
    pub doi: Option<String>,
    pub url: String,
    pub pdf_url: Option<String>,
    pub provider: String,
    pub arxiv: Option<ArxivMetadata>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SearchHit {
    pub paper: Paper,
    pub evidence_level: String,
    pub rank: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RecommendationItem {
    pub paper: Paper,
    pub reasons: Vec<String>,
    pub matched_interests: Vec<String>,
}

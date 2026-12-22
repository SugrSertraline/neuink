pub mod error;
mod mineru_middle;
mod mineru_zip;
pub mod normalizer;
mod official_mineru;
mod oxr;

pub use error::ParserError;
pub use mineru_middle::enrich_document_with_middle;
pub use mineru_zip::normalize_mineru_zip;
pub use official_mineru::{OfficialMineru, OFFICIAL_MINERU_ENDPOINT};
pub use oxr::OxrProvider;

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ParseTask {
    pub task_id: String,
    pub state: ParseTaskState,
    pub message: Option<String>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ParseTaskState {
    Queued,
    Parsing,
    Succeeded,
    Failed,
    Canceled,
    Unknown,
}

pub struct ParsedPdf {
    pub document: neuink_domain::NeuinkDocument,
    pub zip_bytes: Option<Vec<u8>>,
}

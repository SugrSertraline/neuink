use thiserror::Error;

#[derive(Debug, Error)]
pub enum ParserError {
    #[error("parser endpoint returned no recognizable content list")]
    MissingContentList,
    #[error("parser returned no segments")]
    EmptyDocument,
    #[error("invalid parser response: {0}")]
    InvalidResponse(String),
    #[error("parser task failed: {0}")]
    TaskFailed(String),
    #[error(transparent)]
    Http(#[from] reqwest::Error),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Zip(#[from] zip::result::ZipError),
}

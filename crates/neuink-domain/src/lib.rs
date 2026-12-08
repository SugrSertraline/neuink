pub mod annotation;
pub mod entry;
pub mod entry_fields;
pub mod error;
pub mod ids;
pub mod list_item;
pub mod note;
pub mod outline;
pub mod parser;
pub mod pdf;
pub mod reading;
pub mod reading_merge;
pub mod segment;
pub mod segment_note;
pub mod source_link;
pub mod tag;
pub mod tag_reading;

pub use annotation::{
    pdf_page_annotation_segment_uid, Annotation, AnnotationAnchorKind, AnnotationImportance,
    AnnotationSegmentSnapshot, AnnotationTextSelection, PDF_PAGE_ANNOTATION_SEGMENT_PREFIX,
};
pub use entry::{ContentItem, EntryMeta};
pub use error::DomainError;
pub use ids::{AnnotationId, ConversationId, EntryId, NoteId, SegmentUid, SourceLinkId, TagId};
pub use list_item::{find_source_segment, list_item_segments};
pub use note::{NoteOwner, NoteTarget, ReadingAuxiliaryView};
pub use outline::{
    build_document_outline, CanonicalSectionRole, DocumentOutline, DocumentSectionNode,
};
pub use parser::NeuinkDocument;
pub use pdf::{PdfAsset, PdfParseState, PdfParseStatus};
pub use reading::{EntryReadingState, ReadingMode, ReadingSession, ReadingState, ReadingStateUpdate};
pub use segment::{SegmentType, SourceSegment};
pub use segment_note::SegmentBlockNote;
pub use source_link::{LinkOwner, SegmentRef, SourceLink};
pub use tag::TagMeta;
pub use tag_reading::{TagMemberReadingState, TagMemberStatus, TagReadingWorkspace};
pub mod daily;
pub mod deep_research;
pub mod paper;
pub mod recommendations;

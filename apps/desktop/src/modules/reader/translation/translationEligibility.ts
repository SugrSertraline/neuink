import type { SegmentType, SourceSegment } from '@/shared/types/domain';

// Keep in sync with has_translation_text in the native translation worker.
export function hasTranslationText(source: string) {
  return !/^(?:!\[[^\]]*\]\([^)]*\)|<img [^>]*>|&nbsp;|&#160;|[\s\u0085\u200b-\u200d\u2060\ufeff])*$/.test(source);
}

export function hasSegmentText(segment: SourceSegment) {
  return hasTranslationText(segment.markdown ?? segment.text);
}

// Display policy only: these may still be translated and saved.
// MinerU algorithms are normalized to the code segment type.
export function preservesOriginalContent(type: SegmentType) {
  return type === 'code' || type === 'table' || type === 'figure' || type === 'math';
}

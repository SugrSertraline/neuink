import { describe, expect, it } from 'vitest';

import type { Annotation, SourceSegment } from '@/shared/types/domain';

import {
  mergePdfAnnotationAnchorSegments,
  pdfPageAnnotationSegmentUid,
  pdfSelectionCardEligibility,
  resolvePdfSelectionAnchorSegment,
} from './pdfPageAnnotations';
import type { PageSegments } from './types';

describe('PDF page annotation anchors', () => {
  it('falls back to a stable page segment when parsed regions are unavailable', () => {
    const segment = resolvePdfSelectionAnchorSegment({
      pageIdx: 4,
      rects: [[100, 200, 300, 240], [90, 250, 420, 290]],
      regions: [],
      text: 'Selected before parsing',
    });

    expect(segment.uid).toBe(pdfPageAnnotationSegmentUid(4));
    expect(segment.bbox).toEqual([90, 200, 420, 290]);
    expect(segment.raw_type).toBe('pdf_page_annotation_anchor');
  });

  it('keeps page anchors navigable and relates them to the closest parsed segment', () => {
    const parsedSegment: SourceSegment = {
      bbox: [80, 180, 440, 320],
      markdown: null,
      page_idx: 4,
      segment_type: 'paragraph',
      text: 'Parsed paragraph',
      uid: 'parsed-segment',
    };
    const annotation: Annotation = {
      anchor_kind: 'pdf_page',
      annotation_id: 'annotation-1',
      content: '',
      created_at: '2026-09-05T00:00:00Z',
      importance: 'normal',
      kind: 'highlight',
      segment_uid: pdfPageAnnotationSegmentUid(4),
      text_selection: {
        color: 'yellow',
        page_idx: 4,
        rects: [[100, 200, 300, 240]],
        text: 'Selected before parsing',
      },
      updated_at: '2026-09-05T00:00:00Z',
    };

    const merged = mergePdfAnnotationAnchorSegments([parsedSegment], [annotation]);

    expect(merged).toHaveLength(2);
    expect(merged[1]).toMatchObject({
      continuation_group_id: 'parsed-segment',
      uid: pdfPageAnnotationSegmentUid(4),
    });
  });
});

const source: SourceSegment = {
  uid: 'paragraph-a', bbox: [0, 0, 500, 100], page_idx: 0, segment_type: 'paragraph', markdown: null,
  text: 'The chosen excerpt describes the limit.',
};
const adjacent: SourceSegment = { ...source, uid: 'paragraph-b', bbox: [0, 100, 500, 200], text: 'Another paragraph starts here.' };
function region(segment: SourceSegment): PageSegments['regions'][number] {
  return { id: segment.uid, bbox: segment.bbox!, pageIdx: 0, sourceSegment: segment, segment,
    relationGroupUid: null, hoverGroupUid: segment.uid, isContinuation: false };
}
const options: Parameters<typeof pdfSelectionCardEligibility>[0] = {
  parsed: true, translated: false, insidePage: true, anchor: source, quote: 'chosen excerpt',
  rects: [[20, 85, 200, 103]], regions: [region(source), region(adjacent)],
};

it('allows minor adjacent overlap once the dominant real paragraph explains the text', () => {
  expect(pdfSelectionCardEligibility(options)).toEqual({
    eligible: true, segmentUid: source.uid, pageIdx: 0, quote: 'chosen excerpt', segmentText: source.text,
  });
});

it.each([
  [{ parsed: false }, 'unparsed'],
  [{ anchor: { ...source, uid: 'pdf-page:0' } }, 'unparsed'],
  [{ translated: true }, 'derived'],
  [{ insidePage: false }, 'boundary'],
  [{ quote: 'chosen excerpt Another paragraph', rects: [[20, 70, 300, 90], [20, 115, 200, 135]] }, 'boundary'],
  [{ quote: 'x² ⋯ unsupported formula' }, 'boundary'],
  [{ regions: [region(source), region({ ...adjacent, text: 'Same chosen excerpt appears here.' })] }, 'boundary'],
  [{ quote: 'chosen excerpt describes', rects: [[20, 70, 300, 90], [20, 115, 130, 135]],
    regions: [region(source), region({ ...adjacent, text: 'excerpt describes another experiment.' })] }, 'boundary'],
] as Array<[Partial<typeof options>, string]>)('rejects invalid or ambiguous geometry/text (%j)', (patch, reason) => {
  expect(pdfSelectionCardEligibility({ ...options, ...patch })).toMatchObject({ eligible: false, reason, message: expect.any(String) });
});

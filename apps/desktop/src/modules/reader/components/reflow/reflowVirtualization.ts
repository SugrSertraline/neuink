import type { ReflowSegmentGroup } from './buildReflowBlocks';
import { listItemSegments } from '@/shared/lib/listItemSegments';
import { PDF_RAIL_WIDTH } from '../pdf-reader/readerConstants';

export const REFLOW_DEFAULT_WIDTH = 860;

// Inline records use the same column as the text. Only the navigation rail owns width.
export function reflowColumnLayout(viewport: number) {
  if (!viewport) return { available: REFLOW_DEFAULT_WIDTH, base: REFLOW_DEFAULT_WIDTH, min: 0.33, max: 3 };
  const available = Math.max(1, viewport - PDF_RAIL_WIDTH);
  const gutter = Math.max(12, Math.min(48, Math.round(viewport / 24)));
  const base = Math.min(REFLOW_DEFAULT_WIDTH, Math.max(1, available - 2 * gutter));
  return {
    available, base,
    min: Math.min(1, Math.ceil(280 * 100 / base) / 100),
    max: Math.round(available * 100 / base) / 100,
  };
}

export function reflowColumnWidth(column: ReturnType<typeof reflowColumnLayout>, zoom: number) {
  // The toolbar displays whole percentages, but the final step must fit exactly.
  return zoom >= column.max ? column.available : Math.round(column.base * zoom);
}

export function buildReflowGroupIndex(groups: ReflowSegmentGroup[]) {
  const indexBySegmentUid = new Map<string, number>();

  groups.forEach((group, index) => {
    indexBySegmentUid.set(group.body.uid, index);
    for (const segment of group.segments) {
      indexBySegmentUid.set(segment.uid, index);
      for (const item of listItemSegments(segment)) indexBySegmentUid.set(item.uid, index);
    }
  });

  return indexBySegmentUid;
}

export function estimateReflowGroupSize(
  group: ReflowSegmentGroup,
  translationMode: 'bilingual' | 'source' | 'translation' | 'sentences',
  columnWidth = REFLOW_DEFAULT_WIDTH,
  fontSize = 16,
) {
  if (group.kind === 'visual') {
    return 520;
  }

  const segment = group.body;
  const content = segment.markdown ?? segment.text;
  const charactersPerLine = Math.max(1, Math.round(72 * columnWidth / REFLOW_DEFAULT_WIDTH * 16 / fontSize));
  const wrappedLines = Math.max(
    content.split(/\r?\n/).length,
    Math.ceil(content.length / charactersPerLine)
  );
  const contentHeight = Math.min(560, Math.max(36, wrappedLines * 27));
  const bilingual = translationMode === 'bilingual' || translationMode === 'sentences';
  if (segment.segment_type === 'heading') {
    // Short bilingual headings occupy the same row. Only reserve extra text
    // height when the pair is likely to wrap, never double the row controls.
    const wraps = bilingual && content.length * 2 > charactersPerLine;
    return 116 + (wraps ? Math.ceil(contentHeight * 1.75) : contentHeight);
  }
  return Math.ceil((contentHeight + 82) * (bilingual ? 1.75 : 1));
}

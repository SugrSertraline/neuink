import type { SourceSegment } from '@/shared/types/domain';

import { compareDocumentSegments } from '../pdf-reader/readerUtils';

export type ReflowSegmentGroup = {
  assetPath?: string | null;
  body: SourceSegment;
  captions: SourceSegment[];
  footnotes: SourceSegment[];
  id: string;
  kind: 'text' | 'visual';
  segments: SourceSegment[];
};

const HIDDEN_SEGMENT_TYPES = new Set<SourceSegment['segment_type']>([
  'page_header',
  'page_footer',
  'page_number'
]);

export function buildReflowSegmentGroups(segments: SourceSegment[]) {
  const sorted = segments
    .filter((segment) => !HIDDEN_SEGMENT_TYPES.has(segment.segment_type))
    .sort(compareDocumentSegments);
  // A table caption can precede its body. Collect groups once so the caption
  // isn't also rendered as standalone text, and keep headings independent.
  const members = new Map<string, SourceSegment[]>();
  const bodies = new Map<string, SourceSegment>();
  for (const segment of sorted) {
    const id = segment.visual_group_id;
    if (!id || segment.segment_type === 'heading') continue;
    const group = members.get(id);
    if (group) group.push(segment);
    else members.set(id, [segment]);
    if (!bodies.has(id) && visualComponentKey(segment)) bodies.set(id, segment);
  }
  const groups: ReflowSegmentGroup[] = [];

  for (const segment of sorted) {
    const id = segment.segment_type !== 'heading' && segment.visual_group_id;
    if (id && bodies.has(id)) {
      if (bodies.get(id) === segment) groups.push(buildVisualSegmentGroup(segment, members.get(id)!));
      continue;
    }

    groups.push({
      assetPath: segment.asset_path,
      body: segment,
      captions: [],
      footnotes: [],
      id: segment.uid,
      kind: visualComponentKey(segment) ? 'visual' : 'text',
      segments: [segment]
    });
  }

  return groups;
}

function buildVisualSegmentGroup(bodySegment: SourceSegment, sorted: SourceSegment[]): ReflowSegmentGroup {
  const captions = sorted.filter((segment) => segment.block_role === 'caption');
  const footnotes = sorted.filter((segment) => segment.block_role === 'footnote');

  return {
    assetPath: bodySegment.asset_path,
    body: bodySegment,
    captions,
    footnotes,
    id: bodySegment.visual_group_id ?? bodySegment.uid,
    kind: 'visual',
    segments: sorted
  };
}

/** Keep grouping, configuration and rendering consistent when parser labels disagree. */
export function visualComponentKey(segment: SourceSegment) {
  if (segment.segment_type === 'heading' || segment.block_role === 'caption' || segment.block_role === 'footnote') return null;
  if (segment.segment_type === 'table' || segment.raw_type === 'table') return 'table';
  if (segment.raw_type === 'chart') return 'chart';
  if (segment.segment_type === 'figure' || segment.raw_type === 'image') return 'figure';
  return null;
}

import { describe, expect, it } from 'vitest';

import type { SourceSegment } from '@/shared/types/domain';

import type { ReflowSegmentGroup } from './buildReflowBlocks';
import {
  buildReflowGroupIndex,
  estimateReflowGroupSize,
  reflowColumnLayout,
  reflowColumnWidth
} from './reflowVirtualization';

describe('reflow virtualization helpers', () => {
  it('fills the entire pane beside the rail even at fractional width ratios', () => {
    for (const viewport of [1920, 1380, 1283, 800, 420, 320, 240]) {
      const column = reflowColumnLayout(viewport);
      expect(column.min).toBeLessThanOrEqual(1);
      expect(column.max).toBeGreaterThan(1);
      expect(reflowColumnWidth(column, 1)).toBeLessThan(viewport - 48);
      expect(reflowColumnWidth(column, column.max)).toBe(viewport - 48);
      expect(reflowColumnWidth(column, column.max - 0.01)).toBeLessThan(viewport - 48);
    }
    expect(reflowColumnLayout(1380).base).toBe(860);
  });

  it('maps every segment in a visual group to the same virtual row', () => {
    const body = segment('body', 'figure', 'images/figure.png');
    const caption = segment('caption', 'paragraph', 'Figure caption');
    const groups: ReflowSegmentGroup[] = [{
      assetPath: 'images/figure.png',
      body,
      captions: [caption],
      footnotes: [],
      id: 'visual:body',
      kind: 'visual',
      segments: [body, caption]
    }];

    const index = buildReflowGroupIndex(groups);

    expect(index.get('body')).toBe(0);
    expect(index.get('caption')).toBe(0);
  });

  it('does not reserve a second block for short bilingual headings', () => {
    const body = segment('title', 'heading', 'Introduction');
    const group: ReflowSegmentGroup = { body, captions: [], footnotes: [], id: 'title', kind: 'text', segments: [body] };
    expect(estimateReflowGroupSize(group, 'bilingual')).toBe(estimateReflowGroupSize(group, 'source'));
    expect(estimateReflowGroupSize(group, 'sentences', 280, 20)).toBeGreaterThan(estimateReflowGroupSize(group, 'source'));
  });

  it('reserves more initial space for bilingual and visual content', () => {
    const body = segment('paragraph', 'paragraph', 'A '.repeat(500));
    const textGroup: ReflowSegmentGroup = {
      body,
      captions: [],
      footnotes: [],
      id: 'text:paragraph',
      kind: 'text',
      segments: [body]
    };
    const visualGroup: ReflowSegmentGroup = {
      assetPath: 'images/figure.png',
      body: segment('figure', 'figure', ''),
      captions: [],
      footnotes: [],
      id: 'visual:figure',
      kind: 'visual',
      segments: []
    };

    expect(estimateReflowGroupSize(textGroup, 'bilingual')).toBeGreaterThan(
      estimateReflowGroupSize(textGroup, 'source')
    );
    expect(estimateReflowGroupSize(visualGroup, 'source')).toBe(520);
    expect(estimateReflowGroupSize(textGroup, 'source', 520)).toBeGreaterThan(
      estimateReflowGroupSize(textGroup, 'source', 980)
    );
  });
});

function segment(
  uid: string,
  segmentType: SourceSegment['segment_type'],
  text: string
): SourceSegment {
  return {
    bbox: null,
    markdown: null,
    page_idx: 0,
    segment_type: segmentType,
    text,
    uid
  };
}

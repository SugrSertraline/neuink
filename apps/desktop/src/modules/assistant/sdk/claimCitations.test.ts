import { describe, expect, it } from 'vitest';
import type { ConversationSourceLink } from '@/shared/ipc/assistantApi';
import { claimCitationAudit, splitClaimSentences } from './claimCitations';

const source = (entry_id: string): ConversationSourceLink => ({
  provider: 'local',
  entry_id,
  entry_title: 'Paper',
  segment_uid: 's1',
  page_idx: 0,
  quote: 'quoted evidence'
});

describe('claimCitations', () => {
  it('splits Chinese, English, list and code-free sentences into claims', () => {
    const answer = [
      '- 第一句有引用 [S1]。第二句没有引用！',
      '1. First claim [S2]. Second claim?',
      '```ts',
      'const ignored = "not a claim";',
      '```',
      '> Quote with [S3].'
    ].join('\n');
    expect(splitClaimSentences(answer)).toEqual([
      '第一句有引用 [S1]。',
      '第二句没有引用！',
      'First claim [S2].',
      'Second claim?',
      'Quote with [S3].'
    ]);
  });

  it('attributes valid and invalid markers to their own sentence', () => {
    const audit = claimCitationAudit('Supported [S1]. Missing [S9]. Plain claim.', new Map([[1, source('a')]]));
    expect(audit.claims).toHaveLength(3);
    expect(audit.citedClaimCount).toBe(1);
    expect(audit.uncitedClaimCount).toBe(2);
    expect(audit.invalidMarkerCount).toBe(1);
    expect(audit.claims[1].invalidMarkers).toEqual([9]);
    expect(audit.claims[2].markers).toEqual([]);
  });
});

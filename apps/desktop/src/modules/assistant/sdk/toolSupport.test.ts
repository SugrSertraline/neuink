import { describe, expect, it } from 'vitest';

import {
  formatSearchSegmentsOutput,
  formatSciverseSearchOutput,
  applyMarkdownPatchPreview,
  entryIdOrSingleScope,
  markdownPatchOperations,
  noteProposalAction,
  noteProposalInputSchema,
  normalizeToolInput,
  prependMarkdownPreview,
  scopedEntryIds,
  sourcesFromMarkers
} from './toolSupport';
import type { ScopeSnapshot } from '@/shared/ipc/assistantApi';

describe('local search degradation', () => {
  it.each(['semantic_fallback_keyword', 'hybrid_fallback_keyword', 'keyword'])(
    'does not echo backend warning payloads for %s', mode => {
      const output = formatSearchSegmentsOutput({ query: 'participants', mode, index_generation: 1,
        total_hit_count: 0, entries: [], warnings: ['Embedding unavailable at C:\\Private\\models\\secret-model.onnx; Authorization: Bearer secret-token']
      }, () => 1);
      // Fallback modes add the keyword notice before the generic limitation notice.
      expect(output.modelOutput.warnings).toHaveLength(mode === 'keyword' ? 1 : 2);
      expect(output.modelOutput.warnings[0]).toContain(mode === 'keyword' ? 'limitation' : 'keyword fallback');
      expect(JSON.stringify(output)).not.toMatch(/Private|secret-model|Authorization|secret-token/);
    }
  );
  it('does not invent a warning for an unqualified successful search', () => {
    const output = formatSearchSegmentsOutput({ query: 'participants', mode: 'keyword', index_generation: 1,
      total_hit_count: 0, entries: [] }, () => 1);
    expect(output.modelOutput.warnings).toEqual([]);
  });

  it('forwards post-ranking surrounding_context to evidence without polluting citation quotes', () => {
    const output = formatSearchSegmentsOutput({
      query: 'accuracy',
      mode: 'hybrid',
      index_generation: 1,
      total_hit_count: 1,
      entries: [{
        entry_id: 'e1',
        entry_title: 'Paper A',
        hit_count: 1,
        max_score: 0.9,
        hits: [{
          entry_id: 'e1',
          entry_title: 'Paper A',
          source: {
            kind: 'segment',
            label: 'Segment',
            field_name: null,
            tag_id: null,
            note_id: null,
            segment_uid: 's2',
            page_idx: 2
          },
          target: { kind: 'segment', entry_id: 'e1', segment_uid: 's2', page_idx: 2 },
          title: 'Results',
          snippet: 'Table 2 reports 91.4% F1.',
          score: 0.9,
          matched_terms: [],
          surrounding_context: '[Prev] Experimental setup.\n[Next] Ablations confirm the gain.'
        }]
      }],
      warnings: []
    }, () => 1);
    expect(output.modelOutput.evidence).toHaveLength(1);
    expect(output.modelOutput.evidence[0]?.surrounding_context).toBe(
      '[Prev] Experimental setup.\n[Next] Ablations confirm the gain.'
    );
    expect(output.sources[0]?.quote).toBe('Table 2 reports 91.4% F1.');
  });

  it('attaches a search image_id only for visual segment types', () => {
    const run = (segmentType: string) => formatSearchSegmentsOutput({
      query: 'table',
      mode: 'hybrid',
      index_generation: 1,
      total_hit_count: 1,
      entries: [{
        entry_id: 'e1',
        entry_title: 'Paper A',
        hit_count: 1,
        max_score: 0.9,
        hits: [{
          entry_id: 'e1',
          entry_title: 'Paper A',
          source: {
            kind: 'segment',
            label: 'Segment',
            field_name: null,
            tag_id: null,
            note_id: null,
            segment_uid: 's-table',
            page_idx: 2,
            segment_type: segmentType,
            asset_path: 'images/table.jpg'
          },
          target: { kind: 'segment', entry_id: 'e1', segment_uid: 's-table', page_idx: 2 },
          title: 'Table',
          snippet: 'Table body',
          score: 0.9,
          matched_terms: []
        }]
      }],
      warnings: []
    }, () => 1);

    expect(run('table').modelOutput.evidence[0]?.image_id).toBe('seg:e1:s-table');
    expect(run('table').modelOutput.evidence[0]?.visual_hint).toContain('read_image');
    expect(run('paragraph').modelOutput.evidence[0]?.image_id).toBeUndefined();
  });
});

describe('prepend note proposals', () => {
  it('accepts prepend as a model-visible proposal action', () => {
    const schema = noteProposalInputSchema();
    const action = schema.properties?.action as { enum?: unknown[] };

    expect(action.enum).toContain('prepend');
    expect(noteProposalAction('prepend', {
      currentNote: null,
      hasPlannedMarkdownNote: true,
      targetKind: 'markdown_note'
    })).toBe('prepend');
  });

  it('places generated Markdown before the existing note', () => {
    expect(prependMarkdownPreview('# Existing\n\nBody\n', '# New\n')).toBe(
      '# New\n\n# Existing\n\nBody\n'
    );
  });
});

describe('line-precise Markdown patches', () => {
  it('replaces, inserts, and deletes only the addressed logical lines', () => {
    const replaced = applyMarkdownPatchPreview('# Title\nfirst\nsecond\nlast\n', [{
      endLine: 3,
      expectedText: 'first\nsecond',
      newText: 'updated',
      startLine: 2,
      type: 'replace_lines'
    }]);
    expect(replaced).toBe('# Title\nupdated\nlast\n');

    const inserted = applyMarkdownPatchPreview(replaced, [{
      expectedText: 'updated', line: 2, position: 'after', text: 'added', type: 'insert_lines'
    }]);
    expect(inserted).toBe('# Title\nupdated\nadded\nlast\n');

    expect(applyMarkdownPatchPreview(inserted, [{
      endLine: 3, expectedText: 'added', startLine: 3, type: 'delete_lines'
    }])).toBe('# Title\nupdated\nlast\n');
  });

  it('rejects a stale expected line before preview or apply', () => {
    expect(() => applyMarkdownPatchPreview('# Title\nchanged\n', [{
      endLine: 2, expectedText: 'old', startLine: 2, type: 'delete_lines'
    }])).toThrow(/expected_text/);
  });

  it('parses model line coordinates into the typed patch contract', () => {
    expect(markdownPatchOperations([{
      end_line: 4,
      expected_text: 'old',
      new_text: 'new',
      start_line: 4,
      type: 'replace_lines'
    }])).toEqual([{
      endLine: 4,
      expectedText: 'old',
      newText: 'new',
      startLine: 4,
      type: 'replace_lines'
    }]);
  });
});

describe('Sciverse assistant tools', () => {
  it('normalizes bounded search input and preserves remote source identifiers', () => {
    expect(normalizeToolInput('search_sciverse_evidence', {
      query: 'graphene battery',
      sub_queries: 99,
      top_k: 99
    }, {
      root: 'workspace',
      scope: { entry_ids: [], entry_titles: [], tag_ids: [], tag_names: [] }
    })).toEqual({
      query: 'graphene battery',
      sub_queries: 4,
      top_k: 20
    });

    const sources: unknown[] = [];
    const formatted = formatSciverseSearchOutput({
      hits: [{
        chunk: 'Measured cycle stability improved after 500 cycles.',
        chunk_id: 'chunk-7',
        doc_id: 'doc-42',
        doi: '10.1000/example',
        access_is_oa: true,
        access_oa_url: 'https://example.com/paper.pdf',
        author: ['A. Author'],
        file_name: 'papers/doc-42.pdf',
        offset: 1200,
        page_no: 8,
        publication_published_year: 2026,
        publication_venue_name_unified: 'Example Journal',
        score: 0.91,
        title: 'Graphene Battery Study'
      }]
    }, (source) => {
      sources.push(source);
      return sources.length;
    }, 'graphene battery');

    expect(formatted.modelOutput.evidence[0]).toMatchObject({
      doc_id: 'doc-42',
      marker: '[S1]',
      page_no: 8
    });
    expect(sources[0]).toMatchObject({
      provider: 'sciverse',
      doc_id: 'doc-42',
      chunk_id: 'chunk-7',
      authors: ['A. Author'],
      publication_year: 2026,
      access_oa_url: 'https://example.com/paper.pdf',
      resource_file_name: 'papers/doc-42.pdf'
    });
  });

  it('does not convert remote citations into local workspace note links', () => {
    const ledger = new Map([
      [1, {
        provider: 'sciverse' as const,
        doc_id: 'doc-42',
        title: 'Remote paper',
        quote: 'Remote evidence'
      }],
      [2, {
        entry_id: 'entry-1',
        entry_title: 'Local paper',
        page_idx: 2,
        quote: 'Local evidence',
        segment_uid: 'segment-3'
      }]
    ]);

    expect(() => sourcesFromMarkers(['S1', 'S2'], ledger)).toThrow('External evidence');
    const sources = sourcesFromMarkers(['S2'], ledger);

    expect(sources).toEqual([{
      entryId: 'entry-1',
      entryTitle: 'Local paper',
      marker: 'S2',
      pageIdx: 2,
      quote: 'Local evidence',
      segmentUid: 'segment-3'
    }]);
  });

  it('bounds structured metadata and Paper Schema search inputs', () => {
    const scope = { entry_ids: [], entry_titles: [], tag_ids: [], tag_names: [] };
    expect(normalizeToolInput('search_sciverse_metadata', {
      fields: ['title', 42, 'doi'], page: 0, page_size: 99, query: 'retrieval augmented generation'
    }, { root: 'workspace', scope })).toEqual({
      fields: ['title', 'doi'], page: 1, page_size: 20, query: 'retrieval augmented generation'
    });
    expect(normalizeToolInput('search_sciverse_paper_schema', {
      page: 999, page_size: 0, query: 'benchmark'
    }, { root: 'workspace', scope })).toEqual({ page: 100, page_size: 1, query: 'benchmark' });
    expect(normalizeToolInput('get_sciverse_metadata_catalog', {}, { root: 'workspace', scope })).toEqual({});
  });
});

const frozenScope: ScopeSnapshot = {
  tag_ids: [],
  tag_names: [],
  entry_ids: ['Kk7-HVa15guV-M2X', 'MeZ6gjESjMdVABhs', 'c6RD33rP-Jg3kGQA'],
  entry_titles: [
    '3830397.3841887.pdf-1933de06-bc45-4c67-960b-c28664d93a10',
    '2026.acl-long.818.pdf',
    '2026.acl-long.818'
  ],
  scope_intent: 'selection'
};

describe('frozen entry id resolution', () => {
  it('maps a unique in-scope title to the real entry id', () => {
    expect(entryIdOrSingleScope('3830397.3841887.pdf-1933de06-bc45-4c67-960b-c28664d93a10', frozenScope))
      .toBe('Kk7-HVa15guV-M2X');
    expect(scopedEntryIds(['2026.acl-long.818.pdf', 'c6RD33rP-Jg3kGQA'], frozenScope))
      .toEqual(['MeZ6gjESjMdVABhs', 'c6RD33rP-Jg3kGQA']);
  });

  it('rejects a title outside the frozen scope and an ambiguous title', () => {
    expect(() => entryIdOrSingleScope('not-in-scope.pdf', frozenScope))
      .toThrow(/outside the frozen Assistant scope/);
    const tied: ScopeSnapshot = {
      ...frozenScope,
      entry_ids: ['a', 'b'],
      entry_titles: ['Same Paper', 'Same Paper']
    };
    expect(() => scopedEntryIds(['Same Paper'], tied)).toThrow(/超出冻结范围/);
    expect(() => entryIdOrSingleScope('Same Paper', tied)).toThrow(/outside the frozen Assistant scope/);
  });
});

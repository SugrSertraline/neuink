import { expect, it } from 'vitest';
import type { AssistantToolTraceEvent, ConversationSourceLink } from '@/shared/ipc/assistantApi';
import { CORRECTED_INVALID_ARGUMENT_SUMMARY, recoverCorrectedInvalidArgumentRetries } from './toolRecovery';

const invalidArguments = (id: string, input: unknown, toolName = 'search_library'): AssistantToolTraceEvent => ({
  id, toolName, input, status: 'error',
  summary: '工具参数无效，本次未执行。请依据工具参数定义纠正后再调用。',
  error: '输入或结果校验未通过', failureCode: 'TOOL_INVALID_ARGUMENTS'
});
const done = (id: string, input: unknown, toolName = 'search_library',
  extra: Partial<AssistantToolTraceEvent> = {}): AssistantToolTraceEvent => ({
  id, toolName, input, status: 'done', summary: 'retrieved', ...extra
});
const source = (entry_id: string): ConversationSourceLink => ({
  entry_id, entry_title: entry_id, segment_uid: `seg-${entry_id}`, page_idx: 1, quote: 'quote'
});
const searchFailure = {
  question: 'Compare rerankers',
  planned_tasks: [{ id: 't1', question: 'Which rerankers?', target_entry_ids: ['entry-a'] }],
  sub_queries: ['a', 'b', 'c', 'd']
};
const searchSuccess = (question: string, entries: string[]) =>
  done('success', { question }, 'search_library', { sources: entries.map(source) });

it('recovers search_library retries only with the covered question and explicit targets', () => {
  const events = [
    invalidArguments('first', searchFailure),
    invalidArguments('second', { ...searchFailure, sub_queries: ['a', 'b', 'c'] }),
    searchSuccess('Compare rerankers', ['entry-a'])
  ];
  const recovered = recoverCorrectedInvalidArgumentRetries(events);
  expect(recovered[0]).toMatchObject({ recovered: true, summary: CORRECTED_INVALID_ARGUMENT_SUMMARY });
  expect(recovered[1]).toMatchObject({ recovered: true, summary: CORRECTED_INVALID_ARGUMENT_SUMMARY });
  expect(recovered[2]).toEqual(events[2]);
  expect(events[0].recovered).toBeUndefined();
});

it('does not recover when the retry changes the question, misses the target, or has malformed targets', () => {
  const cases = [
    [invalidArguments('failed', searchFailure), searchSuccess('A different question', ['entry-a'])],
    [invalidArguments('failed', searchFailure), searchSuccess('Compare rerankers', ['entry-b'])],
    [invalidArguments('failed', searchFailure), searchSuccess('Compare rerankers', [])],
    [invalidArguments('failed', { question: 'Compare rerankers', target_entry_ids: 'entry-a' }),
      searchSuccess('Compare rerankers', ['entry-a'])]
  ];
  for (const events of cases) {
    expect(recoverCorrectedInvalidArgumentRetries(events)[0].recovered).toBeUndefined();
  }
});

it('recovers targetless and planned-task retries when the resolved question matches', () => {
  expect(recoverCorrectedInvalidArgumentRetries([
    invalidArguments('failed', { question: 'Compare rerankers' }),
    searchSuccess('Compare rerankers', ['entry-a'])
  ])[0].recovered).toBe(true);
  expect(recoverCorrectedInvalidArgumentRetries([
    invalidArguments('failed', { planned_tasks: [{ question: 'A' }, { question: 'B' }] }),
    searchSuccess('A；B', ['entry-a'])
  ])[0].recovered).toBe(true);
});

it.each(['read_pdf_pages', 'search_pdf_text'])('leaves %s coverage to the page-aware audit', toolName => {
  const events = [
    invalidArguments('failed', { entry_id: 'entry-a', query: 'rank', top_k: 8 }, toolName),
    done('success', { entry_id: 'entry-a', start_page: 1, page_count: 5 }, toolName)
  ];
  expect(recoverCorrectedInvalidArgumentRetries(events)[0].recovered).toBeUndefined();
});

it('recovers generic tools only when target IDs and primary intent fields still match', () => {
  const diagramFailure = { kind: 'mindmap', title: 'Example', nodes: [{ id: 'root', label: 'Root', top_k: 8 }] };
  const diagramSuccess = { kind: 'mindmap', title: 'Example', nodes: [{ id: 'root', label: 'Root' }] };
  expect(recoverCorrectedInvalidArgumentRetries([
    invalidArguments('failed', diagramFailure, 'present_diagram'),
    done('success', diagramSuccess, 'present_diagram')
  ])[0].recovered).toBe(true);
  expect(recoverCorrectedInvalidArgumentRetries([
    invalidArguments('failed', diagramFailure, 'present_diagram'),
    done('success', { ...diagramSuccess, title: 'Another diagram' }, 'present_diagram')
  ])[0].recovered).toBeUndefined();

  expect(recoverCorrectedInvalidArgumentRetries([
    invalidArguments('failed', { entry_id: 'entry-a', segment_uid: 's1', top_k: 8 }, 'read_segment_content'),
    done('success', { entry_id: 'entry-a', segment_uid: 's1' }, 'read_segment_content')
  ])[0].recovered).toBe(true);
  expect(recoverCorrectedInvalidArgumentRetries([
    invalidArguments('failed', { entry_id: 'entry-a', segment_uid: 's1', top_k: 8 }, 'read_segment_content'),
    done('success', { entry_id: 'entry-a', segment_uid: 's2' }, 'read_segment_content')
  ])[0].recovered).toBeUndefined();
});

it('unwraps MCP success arguments and matches target and intent fields', () => {
  const events = [
    invalidArguments('failed', { entry_id: 'entry-a', query: 'ranker', top_k: 8 }, 'mcp.server.lookup'),
    done('success', { args: { entry_id: 'entry-a', query: 'ranker' }, tool_name: 'mcp.server.lookup' },
      'mcp.server.lookup')
  ];
  expect(recoverCorrectedInvalidArgumentRetries(events)[0].recovered).toBe(true);
  events[1] = done('success', { args: { entry_id: 'entry-b', query: 'ranker' }, tool_name: 'mcp.server.lookup' },
    'mcp.server.lookup');
  expect(recoverCorrectedInvalidArgumentRetries(events)[0].recovered).toBeUndefined();
});

it('leaves failures unrecovered without a later covering success of the same tool', () => {
  expect(recoverCorrectedInvalidArgumentRetries([
    invalidArguments('failed', searchFailure), done('other', { question: 'Compare rerankers' }, 'read_note')
  ])[0].recovered).toBeUndefined();
  expect(recoverCorrectedInvalidArgumentRetries([
    searchSuccess('Compare rerankers', ['entry-a']), invalidArguments('failed', searchFailure)
  ])[1].recovered).toBeUndefined();
  expect(recoverCorrectedInvalidArgumentRetries([
    invalidArguments('failed', searchFailure)
  ])[0].recovered).toBeUndefined();
  expect(recoverCorrectedInvalidArgumentRetries([
    invalidArguments('failed', { top_k: 8 }, 'custom_tool'), done('success', {}, 'custom_tool')
  ])[0].recovered).toBeUndefined();
});

it('uses any later covering success even when the final call is unrelated', () => {
  const events = [
    invalidArguments('failed', searchFailure),
    searchSuccess('Compare rerankers', ['entry-a']),
    done('unrelated', { question: 'Other' }, 'search_library', { sources: [] })
  ];
  expect(recoverCorrectedInvalidArgumentRetries(events)[0].recovered).toBe(true);
});

it('preserves already recovered events and ignores non-argument failures', () => {
  const alreadyRecovered: AssistantToolTraceEvent = {
    ...invalidArguments('already', searchFailure), recovered: true, summary: 'custom recovery note'
  };
  expect(recoverCorrectedInvalidArgumentRetries([
    alreadyRecovered, searchSuccess('Compare rerankers', ['entry-a'])
  ])[0]).toEqual(alreadyRecovered);

  const semanticFailure: AssistantToolTraceEvent = {
    id: 'semantic', toolName: 'search_library', input: searchFailure, status: 'error', error: '外部服务未完成',
    summary: '工具未能完成请求。可纠正参数、尝试其他方案，或根据已有信息说明限制。'
  };
  expect(recoverCorrectedInvalidArgumentRetries([
    semanticFailure, searchSuccess('Compare rerankers', ['entry-a'])
  ])[0].recovered).toBeUndefined();
});

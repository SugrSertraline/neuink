import { expect, it } from 'vitest';
import type { AssistantToolTraceEvent } from '@/shared/ipc/assistantApi';
import { CORRECTED_INVALID_ARGUMENT_SUMMARY, recoverCorrectedInvalidArgumentRetries } from './toolRecovery';

const invalidArguments = (id: string, toolName = 'search_library'): AssistantToolTraceEvent => ({
  id, toolName, input: {}, status: 'error',
  summary: '工具参数无效，本次未执行。请依据工具参数定义纠正后再调用。',
  error: '输入或结果校验未通过', failureCode: 'TOOL_INVALID_ARGUMENTS'
});
const done = (id: string, toolName = 'search_library'): AssistantToolTraceEvent => ({
  id, toolName, status: 'done', summary: 'retrieved'
});

it('marks invalid-argument attempts recovered only when the same tool later succeeds', () => {
  const events = [invalidArguments('first'), invalidArguments('second'), done('success')];
  const recovered = recoverCorrectedInvalidArgumentRetries(events);
  expect(recovered.slice(0, 2)).toEqual(events.slice(0, 2).map(event => ({
    ...event, recovered: true, summary: CORRECTED_INVALID_ARGUMENT_SUMMARY
  })));
  expect(recovered[2]).toEqual(events[2]);
  expect(events[0].recovered).toBeUndefined();
});

it('leaves failures unrecovered without a later success of the same tool', () => {
  expect(recoverCorrectedInvalidArgumentRetries([invalidArguments('failed'), done('other', 'read_note')]))
    .toEqual([invalidArguments('failed'), done('other', 'read_note')]);
  expect(recoverCorrectedInvalidArgumentRetries([done('success'), invalidArguments('failed')]))
    .toEqual([done('success'), invalidArguments('failed')]);
  expect(recoverCorrectedInvalidArgumentRetries([invalidArguments('failed')]))
    .toEqual([invalidArguments('failed')]);
});

it('does not recover a failure that occurs after the last success or a non-argument failure', () => {
  const semanticFailure: AssistantToolTraceEvent = {
    id: 'semantic', toolName: 'search_library', status: 'error', error: '外部服务未完成',
    summary: '工具未能完成请求。可纠正参数、尝试其他方案，或根据已有信息说明限制。'
  };
  const events = [invalidArguments('early'), done('success'), invalidArguments('late'), semanticFailure];
  const recovered = recoverCorrectedInvalidArgumentRetries(events);
  expect(recovered[0].recovered).toBe(true);
  expect(recovered[2].recovered).toBeUndefined();
  expect(recovered[3].recovered).toBeUndefined();
  expect(recoverCorrectedInvalidArgumentRetries([semanticFailure, done('success')])[0].recovered).toBeUndefined();
});

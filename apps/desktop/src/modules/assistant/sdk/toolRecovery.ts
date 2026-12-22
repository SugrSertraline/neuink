import type { AssistantToolTraceEvent } from '@/shared/ipc/assistantApi';

export const CORRECTED_INVALID_ARGUMENT_SUMMARY = '调用参数已纠正，后续调用已成功。';

/**
 * A schema-rejected call never executes. If the same tool later succeeds in this run,
 * keep the rejected attempt in the trace but mark it corrected so the final run status
 * does not claim an operation is still unfinished.
 */
export function recoverCorrectedInvalidArgumentRetries(events: readonly AssistantToolTraceEvent[]): AssistantToolTraceEvent[] {
  const lastDoneAt = new Map<string, number>();
  events.forEach((event, index) => {
    if (event.status === 'done') lastDoneAt.set(event.toolName, index);
  });
  return events.map((event, index) => {
    if (event.status !== 'error' || event.recovered || event.failureCode !== 'TOOL_INVALID_ARGUMENTS') return event;
    const doneAt = lastDoneAt.get(event.toolName);
    if (doneAt === undefined || doneAt <= index) return event;
    return { ...event, recovered: true, summary: CORRECTED_INVALID_ARGUMENT_SUMMARY };
  });
}

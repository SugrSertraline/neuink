import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DisclosureIcon } from '@/components/ui/disclosure-icon';
import type { AssistantToolTraceEvent } from '@/shared/ipc/assistantApi';
import type { AssistantAgentRun } from '@/shared/types/assistant';
import { resolveAssistantRunStatus } from './AssistantRunStatus';
import { ASSISTANT_TOOL_ANSWERED, assistantToolErrorNotice, formatAssistantError, useAssistantDebug } from '@/shared/lib/assistantDebug';

/** Each message owns its disclosure; only the expanded details own an inner scroll area. */
export function ExecutionDetails({ children, streaming, hasAnswer, run, events, reasoning = '', awaitingApproval = false }: {
  awaitingApproval?: boolean;
  children: ReactNode;
  streaming: boolean;
  hasAnswer: boolean;
  run?: AssistantAgentRun | null;
  events: AssistantToolTraceEvent[];
  reasoning?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const debug = useAssistantDebug();
  const detailsId = useId();
  const reasoningPreview = reasoning.slice(-220).replace(/\s+/g, ' ').trim();
  const errors = events.filter(event => !event.recovered && (event.status === 'error' || Boolean(event.error)));
  const recoveredEvents = events.filter(event => event.recovered);
  const recovered = recoveredEvents.length > 0;
  const readRecovery = recovered && recoveredEvents.every(event => event.toolName.endsWith('read_pdf_pages'));
  const failed = run?.status === 'failed' || errors.length > 0;
  const errorNotice = assistantToolErrorNotice({ streaming, hasAnswer, runStatus: run?.status });
  const answered = errorNotice === ASSISTANT_TOOL_ANSWERED;
  const running = [...events].reverse().find(event => event.status === 'running');
  const awaitingInput = streaming && running?.toolName === 'ask_user';
  const label = awaitingInput ? '等待你的选择' : awaitingApproval ? '等待你的确认' : streaming
    ? running?.toolName === 'agent.memory' ? '正在整理记录' : resolveAssistantRunStatus({
      busy: true, error: null, queued: false, streaming: hasAnswer, toolEvents: events,
    }).label
    : run?.status === 'canceled' ? '已停止' : failed ? answered ? '已回答 · 部分操作未完成' : '本次未完成'
      : recovered ? (readRecovery ? '已完成 · 已纠正读取请求' : '已完成 · 已纠正调用') : '执行详情';
  const latestError = errors[errors.length - 1]?.error
    ?? errors[errors.length - 1]?.summary
    ?? run?.nodes.find(node => node.status === 'failed')?.error;
  return <div className="mb-1 min-w-0 text-[11px] text-muted-foreground">
    <Button
      type="button" size="xs" variant="ghost"
      className="h-6 max-w-full justify-start gap-1 px-1 font-normal"
      aria-label={expanded ? '收起执行详情' : '展开执行详情'}
      aria-expanded={expanded} aria-controls={detailsId}
      onClick={() => setExpanded(value => !value)}
    >
      <DisclosureIcon open={expanded} size={12} />
      {streaming && !awaitingApproval && !awaitingInput ? <span aria-hidden="true" className="inline-flex shrink-0 items-center gap-0.5" data-thinking-animation="true">
        {[0, 1, 2].map(index => <span key={index} className="size-1 rounded-full bg-current motion-safe:animate-pulse motion-reduce:animate-none" style={{ animationDelay: `${index * 200}ms` }} />)}
      </span> : null}
      <span role="status" className={failed && !streaming ? answered ? 'truncate text-warning' : 'truncate text-destructive' : 'truncate'}>{label}</span>
      {reasoningPreview ? <span className="shrink-0">· 思考过程</span> : null}
      {!streaming && run?.durationMs !== undefined
        ? <span className="shrink-0 tabular-nums">· {(run.durationMs / 1000).toFixed(1)} 秒</span> : null}
    </Button>
    {streaming && !expanded && reasoningPreview ? <p aria-label="思考预览" className="line-clamp-2 break-words pl-1 text-muted-foreground">{reasoningPreview}</p> : null}
    {!streaming && failed ? <p className={`line-clamp-2 break-words ${answered ? 'text-warning' : 'text-destructive'}`}>{formatAssistantError(latestError, { debug, fallback: errorNotice })}</p> : null}
    <div id={detailsId} hidden={!expanded}>
      {expanded ? <div className="my-1 max-h-64 overflow-y-auto overscroll-contain border-l pl-2 pr-1 break-words">
        {children}
      </div> : null}
    </div>
  </div>;
}

import { AlertTriangle, Bell, Trash2, CheckCircle2, ChevronDown, ChevronUp, Clock3, Loader2, MessageSquare, Pause, Square, X } from 'lucide-react';
import { NotificationIcon } from './NotificationIcon';
import { useEffect, useId, useMemo, useState } from 'react';

import { clearNotificationHistory, liveNotificationAction, removeNotification, useNotificationHistory, type NotificationRecord } from '../lib/notificationHistory';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import type { Job } from '@/shared/ipc/workspaceApi';
import { compareJobTimes } from '@/shared/lib/backgroundJobs';
import { sameWorkspacePath } from '@/shared/lib/workspacePath';
import { useAssistantDebug } from '@/shared/lib/assistantDebug';
import {
  assistantTaskStatusLabels, formatJobProgress, isUnfinishedJob, jobDescription, jobStatusLabel, jobTitle, summarizeTasks,
  type AssistantDockTask,
} from './jobStatusPresentation';

export type { AssistantDockTask } from './jobStatusPresentation';

const EMPTY_ASSISTANT_TASKS: AssistantDockTask[] = [];
type UnfinishedTask = { kind: 'assistant'; task: AssistantDockTask } | { kind: 'job'; job: Job };

function unfinishedTaskPriority(item: UnfinishedTask) {
  const status = item.kind === 'assistant' ? item.task.status : item.job.status;
  return status === 'paused' ? 3 : status === 'queued' ? 2 : status === 'waiting' ? 1 : 0;
}

function jobVersion(job: Job) {
  return JSON.stringify([job.id, job.status, job.created_at, job.updated_at, job.scope]);
}

export function JobStatusDock({ jobs: allJobs, assistantTasks = EMPTY_ASSISTANT_TASKS, entryTitles, onOpenAssistantTask, onStopAssistantTask, onOpenJob, onOpenNotification }: {
  /** Accepted for existing callers; displayed counts are derived from actual task states. */
  activeCount?: number;
  jobs: Job[];
  assistantTasks?: AssistantDockTask[];
  entryTitles?: Readonly<Record<string, string>>;
  onOpenAssistantTask?: (id: string) => void;
  onStopAssistantTask?: (id: string) => void;
  onOpenJob?: (job: Job) => void;
  onOpenNotification?: (notification: NotificationRecord) => void;
}) {
  const notifications = useNotificationHistory();
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const jobs = useMemo(() => {
    // Only the latest completed cloud check for a library can require attention.
    const checks = allJobs.filter(job => job.id.startsWith('cloud-task:') && job.scope?.kind === 'workspace'
      && (job.status === 'succeeded' || job.status === 'failed'));
    return allJobs.filter(job => {
      if (isUnfinishedJob(job)) return true;
      if (hidden.has(jobVersion(job))) return false;
      if (job.status !== 'failed' || !checks.includes(job)) return true;
      return !checks.some(other => sameWorkspacePath(job.scope!.root, other.scope!.root)
        && compareJobTimes(other, job) > 0);
    });
  }, [allJobs, hidden]);
  function hideJobs(items: Job[]) {
    // Only hide the exact finished attempts. Never cancel a task or suppress a retry.
    setHidden(previous => {
      const next = new Set(allJobs.map(jobVersion).filter(key => previous.has(key)));
      for (const item of items) if (!isUnfinishedJob(item)) next.add(jobVersion(item));
      return next;
    });
  }
  const [expanded, setExpanded] = useState(false);
  const [showRecent, setShowRecent] = useState(false);
  const recentId = useId();
  const debug = useAssistantDebug();
  const summary = useMemo(() => summarizeTasks(jobs, assistantTasks, debug), [jobs, assistantTasks, debug]);
  const unfinished = useMemo(() => {
    const items: UnfinishedTask[] = [
      ...assistantTasks.map(task => ({ kind: 'assistant' as const, task })),
      ...jobs.filter(isUnfinishedJob).map(job => ({ kind: 'job' as const, job })),
    ];
    return items.sort((left, right) => unfinishedTaskPriority(left) - unfinishedTaskPriority(right));
  }, [jobs, assistantTasks]);
  const failures = useMemo(() => jobs.filter(job => job.status === 'failed'), [jobs]);
  const recent = useMemo(() => jobs.filter(job => !isUnfinishedJob(job) && job.status !== 'failed'), [jobs]);
  const [muted, setMuted] = useState<Set<string>>(() => new Set());
  const liveKeys = useMemo(() => new Set(unfinished.map(taskKey)), [unfinished]);
  useEffect(() => {
    // Drop ended attempts and surface status changes (especially requests for user input).
    setMuted(current => {
      if (!current.size) return current;
      const next = new Set([...current].filter(key => liveKeys.has(key)));
      return next.size === current.size ? current : next;
    });
  }, [liveKeys]);
  const active = unfinished.filter(item => !muted.has(taskKey(item)));
  const hiddenCount = unfinished.length - active.length;
  const finished = failures.length + recent.length;
  const clearLabel = !finished ? '清空通知' : !notifications.length ? '清除已结束' : '清空记录';
  const needsAttention = failures.length > 0 || notifications.some(item => item.tone === 'danger');
  const SummaryIcon = summary.tone === 'running' ? Loader2 : needsAttention ? AlertTriangle : summary.tone === 'waiting' ? Clock3 : Bell;
  const iconClass = summary.tone === 'running' ? 'text-primary animate-spin motion-reduce:animate-none'
    : needsAttention ? 'text-destructive' : summary.tone === 'waiting' ? 'text-warning' : 'text-muted-foreground';

  function openAssistant(id: string) { setExpanded(false); onOpenAssistantTask?.(id); }
  function openJob(job: Job) { setExpanded(false); onOpenJob?.(job); }
  function clearRecords() {
    if (notifications.length) clearNotificationHistory();
    if (finished) hideJobs([...recent, ...failures]);
    setShowRecent(false);
  }

  return (
    <Popover open={expanded} onOpenChange={setExpanded}>
      <PopoverTrigger asChild>
        <Button className="ml-auto max-w-full shrink-0 gap-1.5" size="sm" type="button" variant="outline" aria-label={`实时任务：${summary.title}`}>
          <SummaryIcon className={cn('size-3.5 shrink-0', iconClass)} aria-hidden="true" />
          <span className="truncate">{summary.count ? summary.title : '通知与任务'}</span>
          {!!notifications.length && <span className={cn('rounded-md bg-muted px-1 text-[10px] tabular-nums', needsAttention && 'bg-destructive/10 text-destructive')}>{notifications.length}</span>}
          <ChevronUp className={cn('size-3.5 shrink-0 transition-transform', expanded && 'rotate-180')} aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="实时任务" viewportAligned data-native-browser-overlay="task-dock"
        className="w-[24rem] max-w-[var(--radix-popover-content-available-width)] max-h-[var(--radix-popover-content-available-height)] gap-0 overflow-hidden p-0 data-open:animate-none data-closed:animate-none"
        side="top" sideOffset={8}>
        <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2.5">
          <Bell aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <h2 className="min-w-0 flex-1 text-sm font-semibold">通知与任务</h2>
          {(finished > 0 || notifications.length > 0) && <Button size="xs" variant="ghost" title="清除通知和已结束记录，保留未完成任务" onClick={clearRecords}>
            <Trash2 aria-hidden="true" />{clearLabel}
          </Button>}
          <Button aria-label="收起任务面板" title="收起任务面板" size="icon-xs" type="button" variant="ghost" onClick={() => setExpanded(false)}>
            <ChevronDown size={14} aria-hidden="true" />
          </Button>
        </div>
        <div className="min-h-0 max-h-[min(32rem,70vh)] overflow-x-hidden overflow-y-auto overscroll-contain px-3 [scrollbar-gutter:stable] [&>section+section]:border-t">
          {!!notifications.length && <NotificationList items={notifications} onAction={() => setExpanded(false)} onOpen={onOpenNotification ? item => {
            setExpanded(false); onOpenNotification(item);
          } : undefined} />}
          {failures.length > 0 && <section aria-label="需要处理的任务">
            <h3 className="pt-2.5 text-xs font-medium text-destructive">需要处理 · {failures.length}</h3>
            <div className="divide-y">{failures.map(job => <JobTaskRow key={job.id} job={job} onDismiss={() => hideJobs([job])} debug={debug} entryTitles={entryTitles} onOpen={onOpenJob ? openJob : undefined} />)}</div>
          </section>}
          {unfinished.length > 0 && <section aria-label="未完成任务">
            <div className="flex flex-wrap items-center justify-between gap-1 pt-2.5 text-xs text-muted-foreground">
              <h3 className="font-medium">{summary.description}</h3>
              {hiddenCount > 0 && <Button size="xs" variant="ghost" onClick={() => setMuted(new Set())}>显示已隐藏的 {hiddenCount} 项</Button>}
            </div>
            <div className="divide-y">{active.map(item => {
              const key = taskKey(item);
              const hide = () => setMuted(previous => new Set(previous).add(key));
              return item.kind === 'assistant'
                ? <AssistantTaskRow key={key} task={item.task} onHide={hide}
                  onOpen={onOpenAssistantTask ? openAssistant : undefined} onStop={onStopAssistantTask} />
                : <JobTaskRow key={key} job={item.job} onDismiss={hide} debug={debug} entryTitles={entryTitles} onOpen={onOpenJob ? openJob : undefined} />;
            })}</div>
          </section>}
          {recent.length > 0 && <section className="py-1">
            <Button type="button" size="sm" variant="ghost" className="w-full justify-between px-0 text-xs"
              aria-expanded={showRecent} aria-controls={recentId} onClick={() => setShowRecent(value => !value)}>
              <span>最近已结束 · {recent.length}</span>
              <ChevronDown className={cn('size-3.5', showRecent && 'rotate-180')} aria-hidden="true" />
            </Button>
            {showRecent && <section id={recentId} aria-label="最近已结束任务" className="divide-y">
              {recent.map(job => <JobTaskRow key={job.id} job={job} onDismiss={() => hideJobs([job])} debug={debug} entryTitles={entryTitles} onOpen={onOpenJob ? openJob : undefined} />)}
            </section>}
          </section>}
          {!finished && !notifications.length && !unfinished.length && <p className="py-8 text-center text-sm text-muted-foreground">暂无通知或任务</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function taskKey(item: UnfinishedTask) {
  return item.kind === 'job'
    ? JSON.stringify(['job', item.job.id, item.job.scope, item.job.created_at, item.job.status])
    : JSON.stringify(['assistant', item.task.id, item.task.status, item.task.question]);
}

function DismissButton({ label, onClick, live }: { label: string; onClick: () => void; live?: boolean }) {
  return <Button size="icon-xs" type="button" className="shrink-0 text-muted-foreground" variant="ghost"
    aria-label={label} title={live ? '隐藏此项，任务仍会继续' : '清除此条记录'} onClick={onClick}>
    <X size={14} aria-hidden="true" />
  </Button>;
}

function NotificationList({ items, onAction, onOpen }: { items: NotificationRecord[]; onAction: () => void; onOpen?: (item: NotificationRecord) => void }) {
  const [showAll, setShowAll] = useState(false);
  const visible = items.filter((item, index) => index < 3 || item.tone === 'danger' || liveNotificationAction(item.id));
  return <section aria-label="最近通知">
    <h3 className="pt-2.5 text-xs font-medium text-muted-foreground">最近通知 · {items.length}</h3>
    <div className="divide-y">{(showAll ? items : visible).map(item => {
      const date = new Date(item.time);
      const action = liveNotificationAction(item.id);
      return <div key={item.id} className="flex items-start gap-2 py-2.5">
        <NotificationIcon tone={item.tone} />
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className={cn('min-w-0 flex-1 text-[13px] font-medium leading-5', item.tone === 'danger' && 'text-destructive')}>{item.title}</span>
            <time className="shrink-0 text-[11px] tabular-nums text-muted-foreground" title={date.toLocaleString()} dateTime={date.toISOString()}>{date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
          </div>
          {item.description && <p className="mt-0.5 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{item.description}</p>}
          {item.navigation && onOpen ? <Button size="xs" variant="outline" className="mt-1.5" onClick={() => onOpen(item)}>
            {item.navigation.kind === 'entry-title' ? '查看条目' : '立即处理'}
          </Button>
            : action && <div className="mt-1.5 flex flex-wrap gap-1" onClick={event => {
              if ((event.target as Element).closest('button,a')) onAction();
            }}>{action}</div>}
        </div>
        <DismissButton label={`删除通知：${item.title}`} onClick={() => removeNotification(item.id)} />
      </div>;
    })}</div>
    {visible.length < items.length && <Button size="xs" variant="ghost" className="mb-1 w-full" aria-expanded={showAll}
      onClick={() => setShowAll(value => !value)}>{showAll ? '收起较早通知' : `查看其余 ${items.length - visible.length} 条通知`}</Button>}
  </section>;
}

function AssistantTaskRow({ task, onOpen, onStop, onHide }: {
  onHide: () => void;
  task: AssistantDockTask;
  onOpen?: (id: string) => void;
  onStop?: (id: string) => void;
}) {
  const status = assistantTaskStatusLabels[task.status];
  const category = task.category === 'research' ? 'Research 调研' : '助手对话';
  const openLabel = task.category === 'research' ? '查看研究' : '返回对话';
  const stopLabel = task.category === 'research' ? '停止研究' : '停止对话';
  const Icon = task.status === 'running' ? Loader2 : task.status === 'paused' ? Pause
    : task.status === 'waiting' || task.status === 'queued' ? Clock3 : MessageSquare;
  return (
    <div className="py-2.5" role="group" aria-label={`${category}：${task.title}`}>
      <div className="flex items-start gap-2">
        <Icon aria-hidden="true" className={cn('mt-0.5 size-3.5 shrink-0 text-primary', task.status === 'running' && 'animate-spin motion-reduce:animate-none')} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            <span className="font-medium">{category}</span><span className="ml-auto text-muted-foreground">{status}</span>
            <DismissButton live label={`隐藏任务：${task.title}`} onClick={onHide} />
          </div>
          <div className="mt-0.5 truncate text-xs font-medium" title={task.title}>{task.title}</div>
          {task.question && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]" title={task.question}>{task.question}</p>}
          {task.detail && <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{task.detail}</p>}
          {(task.queuedCount ?? 0) > 0 && <p className="mt-1 text-xs text-muted-foreground">{task.queuedCount} 条消息待发送</p>}
          <div className="mt-1.5 flex flex-wrap gap-1">
            {onOpen && <Button size="xs" variant="outline" type="button" disabled={!task.canOpen} onClick={() => onOpen(task.id)}
              aria-label={`${openLabel}：${task.title}`}>{task.status === 'waiting' ? '前往处理' : openLabel}</Button>}
            {onStop && task.status !== 'queued' && task.status !== 'paused' && <Button size="xs" variant="ghost" type="button"
              disabled={!task.canStop || task.status === 'stopping'} onClick={() => onStop(task.id)} aria-label={`${stopLabel}：${task.title}`}>
              <Square size={11} aria-hidden="true" />{task.status === 'stopping' ? '正在停止' : '停止'}
            </Button>}
          </div>
        </div>
      </div>
    </div>
  );
}

function JobTaskRow({ job, debug, entryTitles, onOpen, onDismiss }: {
  onDismiss?: () => void;
  job: Job;
  debug: boolean;
  entryTitles?: Readonly<Record<string, string>>;
  onOpen?: (job: Job) => void;
}) {
  const Icon = job.status === 'processing' ? Loader2 : job.status === 'failed' ? AlertTriangle
    : job.status === 'succeeded' ? CheckCircle2 : Clock3;
  const color = job.status === 'failed' ? 'text-destructive' : job.status === 'succeeded' ? 'text-success'
    : job.status === 'paused' || job.status === 'canceled' ? 'text-warning' : 'text-primary';
  const progressColor = job.status === 'failed' ? 'bg-destructive' : job.status === 'succeeded' ? 'bg-success'
    : job.status === 'paused' || job.status === 'canceled' ? 'bg-warning' : 'bg-primary';
  const progress = formatJobProgress(job);
  const title = jobTitle(job);
  const entryTitle = job.scope?.kind === 'entry' ? entryTitles?.[job.scope.entry_id] : undefined;
  return (
    <div className="py-2.5" role="group" aria-label={title}>
      <div className="flex items-start gap-2">
        <Icon className={cn('mt-0.5 size-3.5 shrink-0', color, job.status === 'processing' && 'animate-spin motion-reduce:animate-none')} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
            <span className="text-xs font-medium">{title}</span>
            <span className="ml-auto text-[11px] text-muted-foreground">{jobStatusLabel(job)}{progress ? ` · ${progress}` : ''}</span>
            {onDismiss && <DismissButton live={isUnfinishedJob(job)} label={`${isUnfinishedJob(job) ? '隐藏任务' : '移除任务记录'}：${title}`} onClick={onDismiss} />}
          </div>
          {entryTitle && <div className="mt-0.5 truncate text-xs font-medium" title={entryTitle}>{entryTitle}</div>}
          <div className="mt-0.5 whitespace-pre-wrap text-xs text-muted-foreground [overflow-wrap:anywhere]">{jobDescription(job, debug)}</div>
          {progress && <Progress className="mt-2 h-1.5" aria-label={`${title}进度`} indicatorClassName={progressColor}
            value={Math.max(0, Math.min(100, job.progress.percent || 0))} />}
          {onOpen && (job.scope?.kind === 'entry' || job.id.startsWith('cloud-task:')) && <Button className="mt-1.5" size="xs" type="button" variant="outline"
            onClick={() => onOpen(job)} aria-label={`${job.status === 'failed' ? '立即处理' : '查看任务'}：${title}`}>{job.status === 'failed' ? '立即处理' : '查看任务'}</Button>}
        </div>
      </div>
    </div>
  );
}

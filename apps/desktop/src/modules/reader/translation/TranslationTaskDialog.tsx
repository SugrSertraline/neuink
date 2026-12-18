import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, RotateCcw } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { hasSegmentText } from './translationEligibility';
import { ReaderTaskBody, ReaderTaskProgress, ReaderTaskRow, ReaderTaskStatus, ReaderTaskTable,
  taskDialogClass, taskFooterClass, taskFilterRowClass, taskFiltersClass } from '../components/ReaderTaskLayout';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import type { EntryTranslation, JobProgress, TranslatedSegmentStatus } from '@/shared/ipc/workspaceApi';
import type { SegmentType, SourceSegment } from '@/shared/types/domain';
import { ReadingExportButton } from '../export/ReadingExportButton';

type Filter = 'all' | 'pending' | 'translated' | 'failed';
type RunMode = 'pending' | 'retry' | 'force';

const ALL_SEGMENT_TYPES: SegmentType[] = [
  'paragraph',
  'heading',
  'table',
  'math',
  'figure',
  'code',
  'list',
  'page_header',
  'page_footer',
  'page_number',
  'aside_text',
  'page_footnote'
];

export function TranslationTaskDialog({
  open,
  segments,
  translation,
  busy = false,
  stopPending,
  onPause,
  onCancel,
  onResume,
  message,
  progress,
  onOpenChange,
  onTranslate,
  exportContext
}: {
  open: boolean;
  segments: SourceSegment[];
  translation: EntryTranslation | null;
  busy?: boolean;
  stopPending?: 'pause' | 'cancel' | 'resume' | null;
  onPause?: () => void;
  onCancel?: () => void;
  onResume?: () => void;
  detail?: string | null;
  message?: string | null;
  progress?: JobProgress | null;
  onOpenChange: (open: boolean) => void;
  onTranslate: (segments: SourceSegment[], mode: RunMode) => Promise<void>;
  exportContext?: { entryId: string; entryTitle: string; workspaceRoot: string | null };
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectedTypes, setSelectedTypes] = useState<Set<SegmentType>>(new Set());
  const initializedForOpenRef = useRef(false);
  const previousTaskIdRef = useRef<string | null>(null);
  const statuses = useMemo(
    () => new Map((translation?.segments ?? []).map((segment) => [segment.segment_uid, segment])),
    [translation]
  );
  const rows = useMemo(
    () => segments.filter(hasSegmentText).map((segment) => {
      const translated = statuses.get(segment.uid);
      return {
        segment,
        status: translated?.status ?? 'pending',
        error: translated?.status === 'skipped' ? null : translated?.error ?? null
      };
    }),
    [segments, statuses]
  );
  const visible = rows.filter(
    (row) =>
      selectedTypes.has(row.segment.segment_type) &&
      (filter === 'all' || (filter === 'pending' ? row.status === 'pending' || row.status === 'skipped' : row.status === filter))
  );
  const counts = rows.reduce<Record<Filter, number>>((current, row) => {
    current.all += 1;
    if (row.status === 'translated') current.translated += 1;
    else if (row.status === 'failed') current.failed += 1;
    else current.pending += 1;
    return current;
  }, { all: 0, pending: 0, translated: 0, failed: 0 });
  const completedCount = counts.translated;
  const selectedCount = rows.filter(row => selected.has(row.segment.uid) && row.status !== 'skipped').length;
  const blankCount = segments.length - rows.length;
  const paused = !busy && translation?.status === 'paused' && Boolean(translation.task);
  const taskLocked = busy || paused || Boolean(stopPending);
  const displayedCompleted = busy && progress ? progress.current : completedCount;
  const displayedTotal = busy && progress ? progress.total : rows.length;
  const runningMessage = stopPending
    ? stopPending === 'resume' ? '正在继续翻译…' : stopPending === 'pause' ? '正在暂停翻译…' : '正在取消翻译…'
    : busy && message?.startsWith('正在整理论文背景') ? message
    : busy && message?.startsWith('正在翻译') ? message
    : busy ? '正在翻译' : message;
  const progressValue = busy && progress
    ? progress.percent
    : rows.length > 0
      ? (completedCount / rows.length) * 100
      : 0;
  const actionableVisible = visible.filter((row) => isActionable(row.status));
  const allVisibleSelected = actionableVisible.length > 0 && actionableVisible.every((row) => selected.has(row.segment.uid));

  useEffect(() => {
    if (!open) {
      initializedForOpenRef.current = false;
      return;
    }
    if (initializedForOpenRef.current || rows.length === 0) return;
    initializedForOpenRef.current = true;
    setSelectedTypes(new Set(ALL_SEGMENT_TYPES));
    setSelected(new Set());
  }, [open, rows]);

  useEffect(() => {
    if (!open) return;
    const task = translation?.task;
    if (task) setSelected(new Set(Object.keys(task.source_hashes)));
    else if (previousTaskIdRef.current) setSelected(new Set());
    previousTaskIdRef.current = task?.job_id ?? null;
  }, [open, translation?.task?.job_id]);

  const toggleType = (segmentType: SegmentType) => {
    const enabled = selectedTypes.has(segmentType);
    setSelectedTypes((current) => {
      const next = new Set(current);
      if (enabled) next.delete(segmentType);
      else next.add(segmentType);
      return next;
    });
    setSelected((current) => {
      const next = new Set(current);
      for (const row of rows) {
        if (row.segment.segment_type !== segmentType) continue;
        if (enabled) next.delete(row.segment.uid);
      }
      return next;
    });
  };

  const run = (mode: RunMode) => {
    if (taskLocked) return;
    const candidates = rows.filter((row) => {
      if (!selected.has(row.segment.uid) || row.status === 'skipped') return false;
      if (mode === 'force') return true;
      if (mode === 'retry') return row.status === 'failed';
      return isActionable(row.status);
    });
    if (candidates.length === 0) return;
    void onTranslate(candidates.map((row) => row.segment), mode);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-guide="translation-task" layout="bounded" className={taskDialogClass}>
        <DialogHeader>
          <DialogTitle>翻译任务</DialogTitle>
          <DialogDescription>
            自动跳过空白片段。同一 API 自动排队，关闭窗口后任务继续。
          </DialogDescription>
        </DialogHeader>

        <ReaderTaskBody>
          <ReaderTaskProgress label="翻译进度" value={progressValue} title={busy || stopPending
            ? `${runningMessage || '正在翻译'} · ${displayedCompleted}/${displayedTotal}`
            : `${translation?.status === 'paused' ? '已暂停' : translation?.status === 'canceled' ? '已取消' : '翻译进度'}：已完成 ${completedCount}/${rows.length}`}>
            {blankCount > 0 && <p className="text-xs text-muted-foreground">已跳过 {blankCount} 个空白片段</p>}
            {(busy || paused) && (onPause || onCancel || onResume) ? <div className="flex flex-wrap items-center gap-2">
              {paused && onResume ? <Button size="xs" disabled={Boolean(stopPending)} onClick={onResume}>继续翻译</Button> : null}
              {onPause ? <Button size="xs" variant="outline" disabled={Boolean(stopPending)} onClick={onPause}>暂停翻译</Button> : null}
              {onCancel ? <Button size="xs" variant="outline" disabled={Boolean(stopPending)} onClick={onCancel}>取消翻译</Button> : null}
              <span className="text-xs text-muted-foreground">{paused ? `任务已保留，剩余 ${translation?.task?.remaining_segment_uids.length ?? 0} 个片段；继续后处理原选择范围。` : '暂停可继续当前任务；取消结束任务，已有译文保留。'}</span>
            </div> : null}
            {!busy && translation?.status === 'canceled' ? <p className="text-xs text-muted-foreground">翻译任务已取消，已有译文保留。如有需要，请重新选择内容创建新任务。</p> : null}
            {!busy && translation?.error && counts.failed === 0 ? <p className="text-xs text-destructive" role="alert">翻译任务失败，已有译文已保留。请检查模型连接后重新选择未完成内容翻译。</p> : null}
            {!busy && counts.failed > 0 ? <p className="text-xs text-destructive" role="alert">{counts.failed} 个片段翻译失败，已有译文已保留；可使用下方“重试失败项”。</p> : null}
          </ReaderTaskProgress>

          <div className={taskFiltersClass}>
            <div className={taskFilterRowClass}>
              <span className="mr-1 text-xs font-semibold text-muted-foreground">翻译状态</span>
              {(['all', 'pending', 'translated', 'failed'] as Filter[]).map((value) => (
                <Button key={value} aria-pressed={filter === value} size="xs" type="button" variant={filter === value ? 'secondary' : 'outline'} onClick={() => setFilter(value)}>
                  {filterLabel(value)} {counts[value]}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-semibold text-muted-foreground">翻译内容类型</span>
              <div className="flex flex-wrap gap-1.5">
                {ALL_SEGMENT_TYPES.map((segmentType) => {
                  const enabled = selectedTypes.has(segmentType);
                  const typeCount = rows.filter((row) => row.segment.segment_type === segmentType).length;
                  return (
                    <Button
                      aria-pressed={enabled}
                      disabled={taskLocked || typeCount === 0}
                      key={segmentType}
                      size="xs"
                      type="button"
                      variant={enabled ? 'secondary' : 'outline'}
                      onClick={() => toggleType(segmentType)}
                    >
                      {segmentTypeLabel(segmentType)} {typeCount}
                    </Button>
                  );
                })}
              </div>
            </div>
          </div>

          <ReaderTaskTable label="翻译片段列表" type="类型"
            empty={!visible.length && (rows.length ? '当前筛选下没有片段，请调整内容类型或状态。' : '没有可翻译的文字。')}
            selectAll={<Checkbox aria-label="全选当前列表"
              checked={allVisibleSelected ? true : actionableVisible.some(row => selected.has(row.segment.uid)) ? 'indeterminate' : false}
              disabled={taskLocked || actionableVisible.length === 0}
              onCheckedChange={checked => setSelected(current => {
                const next = new Set(current);
                for (const row of actionableVisible) {
                  if (checked) next.add(row.segment.uid); else next.delete(row.segment.uid);
                }
                return next;
              })} />}>
                {visible.map(({ segment, status, error }) => {
                  const text = (segment.markdown ?? segment.text).trim();
                  return (
                    <ReaderTaskRow key={segment.uid}>
                      <span role="cell"><Checkbox
                        aria-label={`选择第 ${segment.page_idx + 1} 页 ${segmentTypeLabel(segment.segment_type)}`}
                        checked={selected.has(segment.uid)}
                        disabled={taskLocked || status === 'skipped'}
                        onCheckedChange={checked => setSelected(current => {
                          const next = new Set(current);
                          if (checked) next.add(segment.uid); else next.delete(segment.uid);
                          return next;
                        })}
                      /></span>
                      <span role="cell">第 {segment.page_idx + 1} 页</span>
                      <span className="truncate text-muted-foreground" role="cell" title={segmentTypeLabel(segment.segment_type)}>{segmentTypeLabel(segment.segment_type)}</span>
                      <span className="flex min-w-0 items-center gap-1" role="cell">
                        <span className="min-w-0 flex-1 truncate" title={text || undefined}>{text || '无文本'}</span>
                        <SourcePreview segment={segment} />
                      </span>
                      <span className="flex items-center justify-end gap-1.5" role="cell">
                        <Status status={status} />
                        {status === 'failed' ? (
                          <Button
                            aria-label={`重试第 ${segment.page_idx + 1} 页`}
                            disabled={taskLocked}
                            size="icon-xs"
                            title="重试此片段"
                            type="button"
                            variant="ghost"
                            onClick={() => void onTranslate([segment], 'retry')}
                          >
                            <RotateCcw aria-hidden="true" size={13} />
                          </Button>
                        ) : null}
                        {error ? <span className="sr-only">翻译失败，可重试</span> : null}
                      </span>
                    </ReaderTaskRow>
                  );
                })}
          </ReaderTaskTable>
        </ReaderTaskBody>

        <DialogFooter className={taskFooterClass}>
          {exportContext ? <ReadingExportButton {...exportContext} disabled={busy || completedCount === 0}
            scope={{ kinds: ['translation'] }} label="导出已保存译文" scopeLabel="导出已保存译文" /> : null}
          <Button disabled={taskLocked || counts.failed === 0} size="sm" type="button" variant="outline"
            onClick={() => void onTranslate(rows.filter((row) => row.status === 'failed').map((row) => row.segment), 'retry')}>
            重试失败项（{counts.failed}）
          </Button>
          <Button disabled={taskLocked || selectedCount === 0} size="sm" type="button" variant="outline" onClick={() => run('force')}>
            重新翻译选中
          </Button>
          <Button disabled={taskLocked || selectedCount === 0} size="sm" type="button" onClick={() => run('pending')}>
            翻译选中（{selectedCount}）
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SourcePreview({ segment }: { segment: SourceSegment }) {
  const text = (segment.markdown ?? segment.text).trim();

  return (
    <HoverCard>
      <HoverCardTrigger asChild openOnClick>
        <Button
          aria-label="查看原文"
          size="icon-xs"
          type="button"
          variant="ghost"
          onClick={(event) => {
            event.stopPropagation();
          }}
        >
          <Eye aria-hidden="true" size={14} />
        </Button>
      </HoverCardTrigger>
      <HoverCardContent
        align="end"
        className="w-[32rem]"
        side="left"
      >
        <div className="mb-2 text-xs font-medium text-muted-foreground">原文 · 第 {segment.page_idx + 1} 页</div>
        <div className="whitespace-pre-wrap break-words rounded-md bg-muted/50 p-2 text-sm leading-relaxed">
          {text || '该 Block 没有可显示的原文。'}
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}

function Status({ status }: { status: TranslatedSegmentStatus }) {
  const label = { translated: '已翻译', failed: '失败', skipped: '已跳过', pending: '待翻译' }[status];
  return <ReaderTaskStatus tone={status === 'translated' ? 'done' : status === 'failed' ? 'error' : 'pending'}>{label}</ReaderTaskStatus>;
}

function isActionable(status: TranslatedSegmentStatus) {
  return status === 'pending' || status === 'failed';
}

function filterLabel(filter: Filter) {
  return { all: '全部', pending: '待翻译', translated: '已翻译', failed: '失败' }[filter];
}

function segmentTypeLabel(type: SegmentType) {
  const labels: Record<SegmentType, string> = {
    paragraph: '段落',
    heading: '标题',
    table: '表格',
    math: '公式',
    figure: '图片',
    code: '代码',
    list: '列表',
    page_header: '页眉',
    page_footer: '页脚',
    page_number: '页码',
    aside_text: '侧栏文字',
    page_footnote: '脚注'
  };
  return labels[type];
}

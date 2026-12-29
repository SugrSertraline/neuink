import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { FoldLevel, FoldReader } from './useFoldReader';

export const FOLD_LEVELS: Array<{ value: Exclude<FoldLevel, 'off'>; label: string }> = [
  { value: 'full', label: '原文' },
  { value: 'brief', label: '精简' }, { value: 'key', label: '要点' },
  { value: 'takeaway', label: '结论' }, { value: 'topic', label: '主题' }
];

const detailHints = {
  full: '完整段落', brief: '保留关键原句', key: '概括主要内容',
  takeaway: '提炼核心结论', topic: '只看段落主题',
};

export function FoldControls({ fold, onLevelChange, onShowProgress }: { fold: FoldReader; onLevelChange: (level: FoldLevel) => void; onShowProgress: () => void }) {
  const progress = fold.task?.progress;
  const completed = progress ? progress.completed + progress.failed + (progress.canceledSegmentUids?.length ?? 0) : 0;
  const current = FOLD_LEVELS.find(item => item.value === fold.level);
  const adjusted = Object.keys(fold.overrides ?? {}).length;
  const hasResults = useMemo(() => fold.segments?.some(segment => {
    const record = fold.records?.[segment.uid];
    return record && segment.segment_type === 'paragraph' && record.source === segment.text.trim();
  }), [fold.records, fold.segments]);
  const taskLabel = fold.running
    ? (progress?.total ? `查看进度 ${completed}/${progress.total}` : '查看进度')
    : hasResults || fold.task ? '详略任务' : '生成详略';
  const status = fold.task?.status === 'paused' ? '已暂停' : fold.task?.status === 'pausing' ? '正在暂停…'
    : fold.task?.status === 'stopping' ? '正在停止…' : fold.running ? ''
    : fold.loadState === 'loading' ? '正在读取' : fold.loadState === 'error' ? '读取失败'
    : fold.error ? '部分任务未完成' : current && current.value !== 'full' && !hasResults ? '尚未生成，显示原文' : '';
  return <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="文本折叠">
    <span className="fold-controls-label shrink-0 text-xs text-muted-foreground">文本折叠</span>
    <Select value={fold.level === 'off' ? '' : fold.level} onValueChange={value => onLevelChange(value as FoldLevel)}>
      <Tooltip><TooltipTrigger asChild><span className="fold-controls-level inline-flex">
        <SelectTrigger size="sm" className="w-[104px]" aria-label="阅读详略"><SelectValue placeholder="逐句模式">{current?.label}</SelectValue></SelectTrigger>
      </span></TooltipTrigger><TooltipContent>{fold.level === 'off'
        ? '逐句模式下暂不使用段落详略；选择任一详略级别可回到整段阅读。'
        : '原文表示完整、未压缩的内容；不改变源语言和中文译文的显示设置。'}</TooltipContent></Tooltip>
      <SelectContent className="min-w-52">
        {FOLD_LEVELS.map(item => <SelectItem key={item.value} value={item.value} textValue={item.label} aria-description={detailHints[item.value]}>
          <span className="inline-block w-10">{item.label}</span>
          <span aria-hidden className="text-xs text-muted-foreground">{detailHints[item.value]}</span>
        </SelectItem>)}
      </SelectContent>
    </Select>
    <Button size="sm" variant="outline" title="查看结果并选择要生成的段落" onClick={onShowProgress}>{taskLabel}</Button>
    {adjusted > 0 && current && <Button size="sm" variant="ghost" title="清除本次阅读的段落详略覆盖" onClick={fold.resetOverrides}>
      {adjusted} 段恢复跟随
    </Button>}
    {(status || fold.loadState === 'error') && <div className="fold-controls-status flex flex-wrap items-center gap-1.5">
      {status && <span role="status" className="text-xs text-muted-foreground">{status}</span>}
      {fold.loadState === 'error' && <Button size="sm" variant="ghost" onClick={() => void fold.reload()}>重试读取</Button>}
    </div>}
  </div>;
}

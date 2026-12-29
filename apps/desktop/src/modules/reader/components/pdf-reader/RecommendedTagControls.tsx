import { Check, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { useRef } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { TagRecommendation } from '@/shared/ipc/assistantApi';
import { pendingTagRecommendations } from './entryTagSuggestionStore';

export function RecommendedTagControls({ inline, renderMenu, menuTrigger, error, appliedPaths, busy, open, recommendedTags,
  selectedRecommendedTagPaths, onApply, onDismiss, onOpenChange, onToggleTag,
  onGenerate, disabledReason, generatedAt, phase }: {
  menuTrigger?: React.RefObject<HTMLButtonElement>;
  renderMenu?: (label: string, open: () => void) => React.ReactNode;
  inline?: boolean; error?: string | null; appliedPaths: string[]; busy: boolean; open: boolean;
  recommendedTags: TagRecommendation[]; selectedRecommendedTagPaths: string[];
  onApply: () => void | Promise<boolean | void>; onDismiss: () => void; onOpenChange: (open: boolean) => void;
  onToggleTag: (tag: TagRecommendation) => void; onGenerate?: () => void;
  disabledReason?: string | null; generatedAt?: string | null; phase?: 'idle' | 'generating' | 'applying';
}) {
  const pending = pendingTagRecommendations(recommendedTags, appliedPaths);
  const selected = new Set(selectedRecommendedTagPaths);
  const selectedCount = pending.filter(tag => selected.has(tag.path)).length;
  const generating = phase === 'generating';
  const trigger = useRef<HTMLButtonElement>(null);
  const toolbar = useRef<HTMLElement | null>(null);
  const content = <>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">推荐标签</p>
        {onGenerate && (inline || !generatedAt) ? <Button size="xs" variant="outline" disabled={busy || Boolean(disabledReason)}
          title={disabledReason ?? undefined} onClick={onGenerate}>
          {generating ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={12} aria-hidden="true" />}
          {generating ? '正在生成…' : generatedAt ? '重新生成标签' : error ? '重试生成' : '生成推荐标签'}
        </Button> : null}
      </div>
      <div className={`grid min-h-0 min-w-0 gap-2 [overflow-wrap:anywhere] ${inline ? '' : 'overflow-y-auto pr-1 [scrollbar-gutter:stable]'}`}>
        {pending.map(tag => <Button key={tag.path} className="h-auto min-w-0 gap-2 whitespace-normal px-3 py-2 text-left aria-pressed:border-primary/50 aria-pressed:bg-accent"
          size="sm" type="button" variant="outline" disabled={busy}
          aria-label={tag.path} aria-pressed={selected.has(tag.path)} onClick={() => onToggleTag(tag)}>
          <Check aria-hidden="true" className={selected.has(tag.path) ? 'text-primary' : 'invisible'} />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span>{tag.path}</span><span className="text-[11px] text-muted-foreground">{tag.dimension} · {tag.reason}</span>
          </span>
          <Badge variant="outline" className="shrink-0">{Math.round(tag.confidence * 100)}%</Badge>
        </Button>)}
        {!pending.length ? <p className="text-xs text-muted-foreground">{generating ? '正在分析论文，生成推荐标签…' : generatedAt ? '暂无新的推荐标签。' : '配置模型并完成解析后，将自动生成推荐标签。'}</p> : null}
        {disabledReason ? <p className="text-xs text-muted-foreground">{disabledReason}</p> : null}
        {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      </div>
  </>;
  if (inline) return <section className="grid gap-2 border-b pb-3">{content}</section>;
  return <Popover open={open} onOpenChange={onOpenChange}>
    {renderMenu ? <PopoverAnchor asChild><div className="flex shrink-0">
      {renderMenu(pending.length ? '推荐标签 · ' + pending.length : '推荐标签', () => onOpenChange(true))}
    </div></PopoverAnchor> : <PopoverTrigger asChild>
      <Button ref={trigger} onFocus={event => { toolbar.current = event.currentTarget.closest('[data-guide="pdf-tools"]'); }} aria-label={generating ? '推荐标签，正在生成' : `推荐标签 ${pending.length} 项`} size="sm"
        className="shrink-0" title={error ? '推荐标签生成或保存失败，点击查看' : '查看并添加推荐标签'}
        type="button" variant={open ? 'secondary' : 'outline'}>
        {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
        <span className="pdf-reader-toolbar-label">{generating ? '生成中…' : '推荐标签'}</span>
        {pending.length > 0 ? <Badge variant="outline">{pending.length}</Badge> : null}
      </Button>
    </PopoverTrigger>}
    <PopoverContent viewportAligned align="end" side="bottom" sideOffset={8} collisionPadding={16}
      onCloseAutoFocus={event => {
        if (menuTrigger?.current) {
          event.preventDefault();
          menuTrigger.current.focus({ preventScroll: true });
          return;
        }
        if (!trigger.current?.isConnected && toolbar.current?.isConnected) {
          event.preventDefault();
          toolbar.current.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
        }
      }}
      className="flex max-h-[min(32rem,var(--radix-popover-content-available-height))] w-96 max-w-[calc(100vw-2rem)] flex-col gap-3 overflow-hidden p-4">
      {content}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t pt-2">
        <Button disabled={busy} size="xs" type="button" variant="ghost" onClick={onDismiss}>不接受</Button>
        {pending.length > 0 ? <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">已选 {selectedCount} 项</span>
          <Button disabled={busy || selectedCount === 0} size="xs" type="button" onClick={onApply}>
            {phase === 'applying' ? '添加中…' : '确认添加'}
          </Button>
        </div> : null}
      </div>
      <p className="text-xs text-muted-foreground">之后可在条目详情中重新生成推荐标签。</p>
    </PopoverContent>
  </Popover>;
}

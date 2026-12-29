import { EntryFieldRecommendations } from './EntryFieldRecommendations';
import { Check, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ReaderSection } from './ReaderSurfacePrimitives';
import { useEntryTagSuggestions } from './pdf-reader/useEntryTagSuggestions';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';

export function EntryTagRecommendations({ refresh, entry, workspaceRoot, onApplyEntryTagPaths }: {
  refresh?: () => Promise<void>;
  entry: LibraryEntry; workspaceRoot: string | null;
  onApplyEntryTagPaths?: (entryId: string, paths: string[]) => Promise<unknown> | unknown;
}) {
  const suggestions = useEntryTagSuggestions({ entry, workspaceRoot, onApplyEntryTagPaths });
  if (refresh && workspaceRoot) return <EntryFieldRecommendations overview root={workspaceRoot} entry={entry} refresh={refresh}
    tags={{
      busy: suggestions.busy, open: suggestions.open, error: suggestions.error, appliedPaths: entry.tags,
      recommendedTags: suggestions.recommendations, selectedRecommendedTagPaths: [...suggestions.selectedPaths],
      onApply: suggestions.apply, onDismiss: suggestions.discard, onOpenChange: suggestions.setOpen,
      onToggleTag: suggestions.toggleRecommendation, onGenerate: suggestions.generate,
      disabledReason: suggestions.disabledReason, generatedAt: suggestions.generatedAt, phase: suggestions.phase,
    }} />;
  return <ReaderSection guideId="entry-tags" className="entry-overview-section" title="推荐标签"
    description="根据论文内容自动推荐，仅显示尚未添加的标签。"
    actions={<Button variant="outline" size="sm" disabled={suggestions.busy || Boolean(suggestions.disabledReason)} title={suggestions.disabledReason ?? undefined} onClick={() => void suggestions.generate()}>
      {suggestions.phase === 'generating' ? <Loader2 size={13} className="animate-spin" /> : suggestions.generatedAt ? <RefreshCw size={13} /> : null}
      {suggestions.phase === 'generating' ? '正在生成…' : suggestions.generatedAt ? '重新生成' : '生成推荐标签'}
    </Button>}>
    {suggestions.recommendations.length ? <div className="flex flex-wrap gap-2">{suggestions.recommendations.map(tag => {
      const selected = suggestions.selectedPaths.has(tag.path);
      return <Button key={tag.path} size="sm" variant={selected ? 'secondary' : 'outline'} className="h-auto min-w-0 max-w-full whitespace-normal py-1.5 text-left"
        aria-pressed={selected} disabled={suggestions.busy} title={tag.reason || tag.path} aria-label={tag.path}
        onClick={() => suggestions.toggleRecommendation(tag)}>
        {selected ? <Check size={12} className="shrink-0" /> : null}<span className="min-w-0 [overflow-wrap:anywhere]">{tag.path}</span>
      </Button>;
    })}</div> : <p className="text-sm text-muted-foreground">{suggestions.phase === 'generating' ? '正在分析论文，生成推荐标签…' : suggestions.generatedAt ? '暂无新的推荐标签。' : '配置模型并完成解析后，将自动生成推荐标签。'}</p>}
    {suggestions.disabledReason ? <p className="mt-2 text-xs text-muted-foreground">{suggestions.disabledReason}</p> : null}
    {suggestions.error ? <p role="alert" className="mt-2 text-sm text-destructive">{suggestions.error}</p> : null}
    {suggestions.recommendations.length ? <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">选择要添加的标签，已有关联保持不变。</span>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" disabled={suggestions.busy} onClick={suggestions.discard}>丢弃推荐</Button>
        <Button size="sm" disabled={suggestions.busy || !suggestions.canApply || !onApplyEntryTagPaths} onClick={() => void suggestions.apply()}>{suggestions.phase === 'applying' ? '添加中…' : '添加所选标签'}</Button>
      </div>
    </div> : null}
  </ReaderSection>;
}

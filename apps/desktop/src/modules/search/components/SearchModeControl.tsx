import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { SearchMode } from '@/shared/ipc/workspaceApi';

export function SearchModeControl({ disabled, mode, onModeChange }: {
  disabled: boolean;
  mode: SearchMode;
  onModeChange: (mode: SearchMode) => void;
}) {
  return <ToggleGroup aria-label="检索模式" className="h-8 shrink-0 rounded-md border bg-muted p-0.5"
    type="single" size="sm" spacing={0} disabled={disabled} value={mode}
    onValueChange={value => { if (value === 'hybrid' || value === 'keyword') onModeChange(value); }}>
    {([['hybrid', '混合检索'], ['keyword', '关键词']] as const).map(([value, label]) =>
      <ToggleGroupItem key={value} value={value} aria-label={label}
        title={value === 'hybrid' ? '结合关键词和文本向量搜索' : '仅按关键词查找'}
        className="h-full rounded-sm px-2 text-xs text-muted-foreground data-[state=on]:bg-background data-[state=on]:text-primary data-[state=on]:shadow-xs">
        {label}
      </ToggleGroupItem>)}
  </ToggleGroup>;
}

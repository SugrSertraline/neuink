import { useId } from 'react';
import { Check, ChevronDown, Loader2, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useEntryTagSuggestions } from '@/modules/reader/components/pdf-reader/useEntryTagSuggestions';
import type { TagMeta } from '@/shared/types/domain';
import { parseTagInput } from '../utils/tagSelection';
import type { LibraryEntry } from './LibrarySidebar';
import { TagQuickPicker } from './TagQuickPicker';

type Props = {
  entry: LibraryEntry;
  root: string | null;
  tags: TagMeta[];
  paths: string[];
  text: string;
  focus?: boolean;
  disabled: boolean;
  onChange: (paths: string[], text: string) => void;
};

export function EntryTagEditor({ entry, root, tags, paths, text, focus, disabled, onChange }: Props) {
  const id = useId();
  const toggle = (path: string) => onChange(paths.includes(path) ? paths.filter(value => value !== path) : [...paths, path], text);
  const commit = () => onChange([...new Set([...paths, ...parseTagInput(text)])], '');
  return <div className="grid min-w-0 gap-2">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <Label htmlFor={id}>我的标签</Label>
      {!!(tags.length || (root && entry.status === 'Parsed')) && <Popover>
        <PopoverTrigger asChild>
          <Button type="button" size="xs" variant="ghost" disabled={disabled}>选择标签<ChevronDown /></Button>
        </PopoverTrigger>
        <PopoverContent viewportAligned align="end" aria-label="选择标签"
          className="w-80 max-w-[var(--radix-popover-content-available-width)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto">
          {!!tags.length && <TagQuickPicker allowMultiple disabled={disabled} selectedPaths={paths} tags={tags} onTogglePath={toggle} />}
          {root && entry.status === 'Parsed' && <TagSuggestions entry={entry} root={root} paths={paths} onToggle={toggle} disabled={disabled} />}
        </PopoverContent>
      </Popover>}
    </div>
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 rounded-md border border-input bg-background p-1.5 focus-within:ring-2 focus-within:ring-ring/50">
      {paths.map(path => <Button key={path} type="button" variant="secondary" size="xs" className="max-w-full" title={path}
        aria-label={`移除标签 ${path}`} onClick={() => toggle(path)}>
        <span className="truncate">{path}</span><X size={12} aria-hidden />
      </Button>)}
      <Input id={id} autoFocus={focus} value={text} className="h-7 min-w-0 flex-[1_1_12rem] border-0 bg-transparent px-1 shadow-none focus-visible:ring-0"
        placeholder="输入标签，按回车添加" onChange={event => onChange(paths, event.target.value)}
        onBlur={() => { if (text.trim()) commit(); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
            event.preventDefault(); event.stopPropagation(); commit();
          }
        }} />
    </div>
  </div>;
}

// Suggestions here only change the draft. Saving the entry is the sole write.
function TagSuggestions({ entry, root, paths, disabled, onToggle }: Pick<Props, 'entry' | 'root' | 'paths' | 'disabled'> & { onToggle: (path: string) => void }) {
  const suggestions = useEntryTagSuggestions({ entry, workspaceRoot: root, automatic: false });
  return <div className="grid min-w-0 gap-1">
    <Button type="button" variant="outline" size="xs" disabled={disabled || suggestions.busy || !!suggestions.disabledReason}
      title={suggestions.disabledReason ?? undefined} onClick={() => void suggestions.generate()}>
      {suggestions.busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
      {suggestions.generatedAt ? '重新生成推荐标签' : '生成推荐标签'}
    </Button>
    {suggestions.error && <p role="alert" className="text-xs text-destructive">{suggestions.error}</p>}
    {suggestions.recommendations.map(tag => <Button type="button" key={tag.path} variant="ghost" size="xs" disabled={disabled || suggestions.busy}
      aria-pressed={paths.includes(tag.path)} className="min-w-0 justify-start" onClick={() => onToggle(tag.path)}>
      {paths.includes(tag.path) && <Check />}<span className="truncate">{tag.path}</span>
    </Button>)}
  </div>;
}

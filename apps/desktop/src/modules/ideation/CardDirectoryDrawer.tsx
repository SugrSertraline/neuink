import { useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import type { SourceLinkOpenTarget } from '@/modules/notes/editor/SourceLinkNode';
import { EntryPaperCards } from './EntryPaperCards';
import { LibraryCardDirectory } from './LibraryCardDirectory';

export type CardDirectoryMode = 'docked' | 'floating';

export function CardDirectoryDrawer({ id, mode, preferredMode, entry, entries, onModeChange, onClose, onOpenEntry, onOpenSource }: {
  id: string;
  mode: CardDirectoryMode;
  preferredMode: CardDirectoryMode | null;
  entry: LibraryEntry | undefined;
  entries: LibraryEntry[];
  onModeChange: (mode: CardDirectoryMode | null) => void;
  onClose: () => void;
  onOpenEntry: (entryId: string) => void;
  onOpenSource: (target: SourceLinkOpenTarget) => void;
}) {
  const [view, setView] = useState<'paper' | 'library' | null>(null);
  const local = Boolean(entry && (view ?? 'paper') === 'paper');
  return <aside id={id} aria-label="卡片目录" data-placement={mode}
    className="card-directory border-l bg-card text-card-foreground data-[placement=floating]:shadow-lg">
    <header className="border-b px-2 py-1.5">
      <div className="flex flex-wrap items-center gap-1">
        <h2 className="mr-auto text-sm font-medium">卡片目录</h2>
        <div role="group" aria-label="抽屉布局" className="flex flex-wrap items-center gap-0.5">
          {([['自动', null], ['停靠', 'docked'], ['浮层', 'floating']] as const).map(([label, value]) =>
            <Button key={label} size="xs" variant={preferredMode === value ? 'secondary' : 'ghost'}
              aria-pressed={preferredMode === value} onClick={() => onModeChange(value)}>{label}</Button>)}
        </div>
        <Button size="icon-xs" variant="ghost" title="关闭卡片目录" aria-label="关闭卡片目录" onClick={onClose}><X aria-hidden="true" /></Button>
      </div>
      {preferredMode === 'docked' && mode === 'floating' &&
        <p role="status" className="px-1 text-xs text-muted-foreground">当前空间有限，暂用浮层。</p>}
      <div role="group" aria-label="卡片范围" className="mt-1 flex flex-wrap gap-1">
        <Button size="sm" variant={local ? 'secondary' : 'ghost'} disabled={!entry}
          aria-pressed={local} onClick={() => setView('paper')}>本篇论文</Button>
        <Button size="sm" variant={local ? 'ghost' : 'secondary'}
          aria-pressed={!local} onClick={() => setView('library')}>全库卡片</Button>
      </div>
    </header>
    <div key={local ? `paper:${entry?.id}` : 'library'} className="min-h-0 flex-1 overflow-auto overscroll-contain p-2.5">
      {local && entry
        ? <EntryPaperCards entryId={entry.id} parsed={entry.status === 'Parsed'} onOpenSource={onOpenSource} compact />
        : <LibraryCardDirectory entries={entries} onOpenEntry={id => { setView('library'); onOpenEntry(id); }}
          onOpenSource={target => { setView('library'); onOpenSource(target); }} />}
    </div>
  </aside>;
}

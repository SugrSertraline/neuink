import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import type { SourceLinkOpenTarget } from '@/modules/notes/editor/SourceLinkNode';
import { BasketCardButton } from './BasketCardButton';
import { cardSourceTitle, compactCardLabels } from './cardPresentation';
import { CardTypeLabel } from './CardTypeLabel';
import { PaperCardDetails } from './PaperCardDetails';
import { useIdeationContext } from './IdeationContext';

const PAGE_SIZE = 20;
export function LibraryCardDirectory({ entries, onOpenEntry, onOpenSource }: {
  entries: LibraryEntry[];
  onOpenEntry: (entryId: string) => void;
  onOpenSource: (target: SourceLinkOpenTarget) => void;
}) {
  const context = useIdeationContext();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [source, setSource] = useState('all');
  const [page, setPage] = useState(0);
  if (!context) return null;
  const { collection, error, retryLoad, workspaceRoot } = context;
  if (!collection) return error
    ? <div role="alert" className="text-sm text-destructive">卡片库读取失败。<Button size="sm" variant="ghost" onClick={retryLoad}>重新读取</Button></div>
    : <p role="status" className="text-sm text-muted-foreground">正在读取卡片库…</p>;

  const entryTitles = new Map(entries.map(entry => [entry.id, entry.title]));
  const titleFor = (id: string) => cardSourceTitle(id, entryTitles.get(id));
  const sources = new Map(collection.cards.map(card => [`entry:${card.entry_id}`, titleFor(card.entry_id)]));
  const search = query.trim().toLowerCase();
  const matches = collection.cards.filter(card => (kind === 'all' || card.kind === kind)
    && (source === 'all' || source === `entry:${card.entry_id}`)
    && (!search || `${card.title} ${card.body} ${titleFor(card.entry_id)}`.toLowerCase().includes(search)));
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  return <div className="space-y-2">
    <SearchInput label="搜索全库卡片" placeholder="搜索卡片或论文" value={query} onValueChange={value => { setQuery(value); setPage(0); }} />
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-1.5">
      <Select value={source} onValueChange={value => { setSource(value); setPage(0); }}>
        <SelectTrigger className="w-full min-w-0" aria-label="筛选来源论文"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="all">全部来源</SelectItem>
          {[...sources].map(([value, title]) => <SelectItem key={value} value={value}>{title}</SelectItem>)}
          {source !== 'all' && !sources.has(source) && <SelectItem value={source}>{titleFor(source.slice('entry:'.length))}</SelectItem>}
        </SelectContent>
      </Select>
      <Select value={kind} onValueChange={value => { setKind(value); setPage(0); }}>
        <SelectTrigger className="w-full min-w-0" aria-label="筛选卡片类型"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="all">全部类型</SelectItem>
          {Object.entries(compactCardLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
    {!matches.length && <p className="py-2 text-sm text-muted-foreground">{collection.cards.length ? '没有匹配的卡片。' : '资料库暂无卡片。'}</p>}
    {matches.length > 0 && <ul className="divide-y border-y">
      {matches.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map(card => {
        const available = entryTitles.has(card.entry_id);
        const open = available ? onOpenSource : undefined;
        return <li key={card.id} className="min-w-0 py-2">
          <PaperCardDetails card={card} root={workspaceRoot} onOpenSource={open} />
          <div className="flex items-center justify-between gap-1">
            <span className="min-w-0 truncate text-xs text-muted-foreground" title={titleFor(card.entry_id)}>
              <CardTypeLabel kind={card.kind} /> · {titleFor(card.entry_id)}
            </span>
            <BasketCardButton cardId={card.id} />
          </div>
          {available && <Button size="xs" variant="link" className="h-auto px-0"
            aria-label={`打开来源论文 ${titleFor(card.entry_id)}`} onClick={() => onOpenEntry(card.entry_id)}>打开论文</Button>}
        </li>;
      })}
    </ul>}
    {pages > 1 && <nav aria-label="全库卡片分页" className="flex flex-wrap items-center justify-between gap-1">
      <Button size="xs" variant="outline" disabled={current === 0} onClick={() => setPage(current - 1)}>上一页</Button>
      <span className="text-xs text-muted-foreground">{current + 1} / {pages} 页 · {matches.length} 张</span>
      <Button size="xs" variant="outline" disabled={current + 1 === pages} onClick={() => setPage(current + 1)}>下一页</Button>
    </nav>}
  </div>;
}

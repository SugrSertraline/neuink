import { useId, useState } from 'react';
import { GripHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import type { SourceLinkOpenTarget } from '@/modules/notes/editor/SourceLinkNode';
import { CardTypeLabel } from './CardTypeLabel';
import { SourceEvidence } from './SourceEvidence';
import { useIdeationContext } from './IdeationContext';
import { useCardBasketPosition } from './useCardBasketPosition';
import { cardSourceTitle } from './cardPresentation';

export function CardBasket({ entries, onOpenSource, onOpenIdeation }: {
  entries: LibraryEntry[];
  onOpenSource: (target: SourceLinkOpenTarget) => void;
  onOpenIdeation: () => void;
}) {
  const context = useIdeationContext()!;
  const [expanded, setExpanded] = useState(false);
  const { host, panel, style, handle, reset } = useCardBasketPosition();
  const id = useId();
  const { basketCardIds, collection, workspaceRoot } = context;
  const titles = new Map(entries.map(entry => [entry.id, entry.title]));
  const cards = expanded && collection && basketCardIds.length
    ? new Map(collection.cards.map(card => [card.id, card])) : null;

  return <div className="card-basket-area" ref={host}>
    <aside ref={panel} style={style} aria-label="卡片篮" data-expanded={expanded}
      className="card-basket rounded-md border bg-card text-card-foreground shadow-sm">
      <header className="flex min-w-0 flex-nowrap items-center gap-0.5 p-1">
        <Button size="icon-xs" variant="ghost" className="touch-none cursor-grab active:cursor-grabbing"
          aria-label="移动卡片篮" title="拖动，或用方向键移动，Home 复位" {...handle}><GripHorizontal aria-hidden="true" /></Button>
        <Button size="xs" variant="ghost" className="min-w-0 shrink px-1.5" aria-expanded={expanded}
          aria-controls={expanded ? id : undefined} onClick={() => setExpanded(!expanded)}>
          <span className="truncate">卡片篮 {basketCardIds.length}</span>
        </Button>
      </header>
      {expanded && <div id={id} className="min-h-0 space-y-1.5 overflow-auto overscroll-contain border-t px-2 py-1.5">
        {!basketCardIds.length && <p className="text-xs text-muted-foreground">篮子为空。</p>}
        {basketCardIds.length > 0 && !collection && <p role={context.error ? 'alert' : 'status'} className="text-xs text-muted-foreground">
          {context.error ? '卡片库读取失败。' : '正在读取篮内卡片…'}
        </p>}
        {cards && <ul className="divide-y">
          {basketCardIds.map(cardId => {
            const card = cards.get(cardId);
            if (!card) return null;
            const title = titles.get(card.entry_id);
            const sourceTitle = cardSourceTitle(card.entry_id, title);
            return <li key={cardId} className="py-1.5">
              <p className="break-words text-sm font-medium">{card.title}</p>
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="min-w-0 truncate text-xs text-muted-foreground" title={sourceTitle}>
                  <CardTypeLabel kind={card.kind} /> · {sourceTitle}
                </span>
                <Button size="xs" variant="ghost" aria-label={`移出 ${card.title}`} onClick={() => context.removeFromBasket(cardId)}>移出</Button>
              </div>
              {card.sources?.map((source, index) => <SourceEvidence key={`${source.segment_uid}:${index}`}
                root={workspaceRoot} entryId={card.entry_id} source={source} onOpen={title !== undefined ? onOpenSource : undefined} />)}
            </li>;
          })}
        </ul>}
        <div className="flex flex-wrap items-center gap-1">
          <Button size="xs" variant="outline" onClick={onOpenIdeation}>研究构思</Button>
          <Button size="xs" variant="ghost" onClick={reset}>复位位置</Button>
          <Button size="xs" variant="ghost" disabled={!basketCardIds.length} onClick={context.clearBasket}>清空篮子</Button>
        </div>
      </div>}
    </aside>
  </div>;
}

import { useState } from 'react';
import type { SourceLinkOpenTarget } from '@/modules/notes/editor/SourceLinkNode';
import { SourceSnapshotPreview } from '@/shared/components/SourceSnapshotPreview';
import type { PaperCard } from '@/shared/ipc/ideationApi';
import { SourceEvidence } from './SourceEvidence';
import { cardSummary } from './cardPresentation';

export function PaperCardDetails({ card, root, onOpenSource }: {
  card: PaperCard;
  root: string;
  onOpenSource?: (target: SourceLinkOpenTarget) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const excerpt = expanded ? '' : (cardSummary(card) || card.body).slice(0, 240);
  return <details onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary className="cursor-pointer break-words text-sm font-medium">{card.title}
      {!expanded && <span className="line-clamp-2 break-words text-xs font-normal text-muted-foreground">{excerpt}</span>}
    </summary>
    {expanded && <div className="mt-2 min-w-0 space-y-2">
      <SourceSnapshotPreview markdown={card.body} normalization="none" />
      {card.sources?.map((source, index) =>
        <SourceEvidence key={`${source.segment_uid}:${index}`} root={root} entryId={card.entry_id}
          source={source} expanded onOpen={onOpenSource} />)}
    </div>}
  </details>;
}

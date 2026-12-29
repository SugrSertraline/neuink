import { useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import type { SourceLinkOpenTarget } from '@/modules/notes/editor/SourceLinkNode';
import { CardBasket } from './CardBasket';
import { CardDirectoryDrawer } from './CardDirectoryDrawer';
import { useIdeationContext } from './IdeationContext';
import { CARD_DIRECTORY_WIDTH, useCardDirectoryPlacement, type useCardDirectory } from './useCardDirectory';

type Directory = ReturnType<typeof useCardDirectory>;

export function CardDirectoryTrigger({ directory }: { directory: Directory }) {
  const context = useIdeationContext();
  if (!context) return null;
  return <Button ref={directory.trigger} size="xs" variant={directory.open ? 'secondary' : 'ghost'}
    aria-expanded={directory.open} aria-controls={directory.open ? directory.id : undefined} onClick={directory.toggle}>
    卡片目录 <span className="text-muted-foreground">{context.basketCardIds.length}</span>
  </Button>;
}

export function CardWorkspace({ directory, entry, entries, onOpenEntry, onOpenSource, onOpenIdeation, children }: {
  directory: Directory;
  entry: LibraryEntry | undefined;
  entries: LibraryEntry[];
  onOpenEntry: (id: string) => void;
  onOpenSource: (target: SourceLinkOpenTarget) => void;
  onOpenIdeation: () => void;
  children: ReactNode;
}) {
  const context = useIdeationContext();
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const { open, split, preferredMode } = directory;
  const mode = useCardDirectoryPlacement(host, split, preferredMode);
  return <div ref={setHost} className="card-workspace" data-directory={open ? mode : undefined}
    style={{ '--card-directory-target-width': `${CARD_DIRECTORY_WIDTH}px` } as CSSProperties}>
    {children}
    {context && host && createPortal(<>
      {open && <CardDirectoryDrawer id={directory.id} mode={mode} preferredMode={directory.preferredMode}
        entry={entry} entries={entries} onClose={directory.close} onModeChange={directory.setPreferredMode}
        onOpenEntry={onOpenEntry} onOpenSource={onOpenSource} />}
      <CardBasket entries={entries} onOpenSource={onOpenSource} onOpenIdeation={onOpenIdeation} />
    </>, host)}
  </div>;
}

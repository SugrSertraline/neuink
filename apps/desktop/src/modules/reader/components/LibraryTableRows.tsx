import { defaultRangeExtractor, measureElement, observeElementRect, useVirtualizer } from '@tanstack/react-virtual';
import { Fragment, useCallback, useMemo, useState, type ReactNode, type RefObject, type SyntheticEvent } from 'react';
import { TableBody } from '@/components/ui/table';
import type { LibraryEntry } from '../../library/components/LibrarySidebar';

const ESTIMATED_ROW_HEIGHT = 49;
const VIRTUALIZE_ABOVE = 120;

type RowAttributes = {
  'aria-rowindex'?: number;
  'data-index'?: number;
  ref?: (row: HTMLTableRowElement | null) => void;
};

export function LibraryTableRows({ entries, columnCount, draggingEntryId, shellRef, children }: {
  entries: LibraryEntry[];
  columnCount: number;
  draggingEntryId: string | null;
  shellRef: RefObject<HTMLDivElement>;
  children: (entry: LibraryEntry, attributes: RowAttributes) => ReactNode;
}) {
  const virtual = entries.length > VIRTUALIZE_ABOVE;
  const [interactingId, setInteractingId] = useState<string | null>(null);
  const getItemKey = useCallback((index: number) => entries[index].id, [entries]);
  const retainedIndexes = useMemo(() => {
    const indexes = new Set([0, entries.length - 1]);
    // Keep native Tab order around the focused row and keep an open editor or drag source mounted.
    const focused = interactingId ? entries.findIndex(entry => entry.id === interactingId) : -1;
    if (focused >= 0) {
      indexes.add(Math.max(0, focused - 1));
      indexes.add(focused);
      indexes.add(Math.min(entries.length - 1, focused + 1));
    }
    const dragged = draggingEntryId ? entries.findIndex(entry => entry.id === draggingEntryId) : -1;
    if (dragged >= 0) indexes.add(dragged);
    return indexes;
  }, [entries, interactingId, draggingEntryId]);
  const rows = useVirtualizer<HTMLDivElement, HTMLTableRowElement>({
    enabled: virtual,
    count: entries.length,
    getItemKey,
    estimateSize: () => ESTIMATED_ROW_HEIGHT,
    overscan: 6,
    getScrollElement: () => shellRef.current?.querySelector<HTMLDivElement>('[data-slot="table-container"]') ?? null,
    rangeExtractor: range => [...new Set([...defaultRangeExtractor(range), ...retainedIndexes])].sort((a, b) => a - b),
    // A hidden library layout has zero dimensions. Keep its last geometry and scroll position.
    observeElementRect: (instance, update) => observeElementRect(instance, rect => {
      if (rect.height) update(rect);
    }),
    measureElement: (element, observation, instance) => measureElement(element, observation, instance)
      || instance.itemSizeCache.get(element.dataset.entryId!) || ESTIMATED_ROW_HEIGHT
  });
  const rememberRow = (event: SyntheticEvent) => {
    if (!(event.target instanceof Element)) return;
    const id = event.target.closest<HTMLTableRowElement>('tr[data-entry-id]')?.dataset.entryId;
    if (id) setInteractingId(id);
  };
  const items = rows.getVirtualItems();
  const spacer = (height: number) => height > 0 && (
    <tr aria-hidden="true" style={{ height }}><td colSpan={columnCount} className="border-0 p-0" /></tr>
  );
  return <TableBody onFocusCapture={virtual ? rememberRow : undefined} onContextMenuCapture={virtual ? rememberRow : undefined}>
    {virtual ? items.map((row, i) => <Fragment key={row.key}>
      {spacer(row.start - (items[i - 1]?.end ?? 0))}
      {children(entries[row.index], { 'aria-rowindex': row.index + 2, 'data-index': row.index, ref: rows.measureElement })}
    </Fragment>) : entries.map(entry => <Fragment key={entry.id}>{children(entry, {})}</Fragment>)}
    {virtual && spacer(rows.getTotalSize() - (items[items.length - 1]?.end ?? 0))}
  </TableBody>;
}

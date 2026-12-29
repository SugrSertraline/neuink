import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { workspaceStorageIdentity } from '@/shared/lib/workspaceStorageIdentity';
import type { SourceSegment } from '@/shared/types/domain';

const views = ['all', 'note', 'annotations', 'original', 'translation'] as const;
export type RecordView = typeof views[number];
export type RecordSide = 'left' | 'right' | null;
type Preference = { view: RecordView; side: RecordSide };
const isView = (value: unknown): value is RecordView => views.some(view => view === value);

// Both readers resolve content from their own source segments. Only identifiers and presentation
// preferences are shared, so drafts and document text never enter local storage.
const memories = new Map<string, ReturnType<typeof createMemory>>();
function createMemory(identity: string) {
  const key = 'neuink.reader.records.v1:' + identity;
  const cards = new Map<string, Preference>();
  const ids = new Set<string>();
  let openUid: string | null = null;
  let lastView: RecordView = 'all';
  function read(source: string) {
    try {
      const raw = localStorage.getItem(source);
      const stack = localStorage.getItem(source + ':open');
      if (!raw && !stack) return false;
      const saved = JSON.parse(raw ?? 'null');
      if (isView(saved?.lastView)) lastView = saved.lastView;
      if (Array.isArray(saved?.cards)) {
        for (const card of saved.cards) {
          if (typeof card?.uid === 'string' && isView(card.view)) {
            cards.set(card.uid, { view: card.view, side: card.side === 'left' || card.side === 'right' ? card.side : null });
          }
        }
      }
      const active = typeof saved?.openUid === 'string' ? saved.openUid : null;
      const list = stack ? JSON.parse(stack) : [active];
      if (Array.isArray(list)) for (const uid of list) if (typeof uid === 'string') ids.add(uid);
      if (active && ids.has(active)) openUid = active;
      return true;
    } catch { return false; }
  }
  if (!read(key)) {
    read('neuink.reflow.records.v1:' + identity);
    read('neuink.pdf.records.v1:' + identity);
  }
  const listeners = new Set<() => void>();
  const guards = new Set<(uid: string) => boolean>();
  const exits = new Map<string, ReturnType<typeof setTimeout>>();
  let snapshot = { ids: [...ids], closing: [] as string[] };
  const preference = (uid: string) => cards.get(uid) ?? { view: lastView, side: null };
  let timer: ReturnType<typeof setTimeout> | undefined;
  function flush() {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    try {
      localStorage.setItem(key, JSON.stringify({ openUid, lastView, cards: Array.from(cards, ([uid, item]) => ({ uid, ...item })) }));
      localStorage.setItem(key + ':open', JSON.stringify(snapshot.ids.filter(id => !exits.has(id))));
    } catch { /* Keep in-memory choices when storage is unavailable. */ }
  }
  function publish(next = snapshot.ids, persist = true) {
    snapshot = { ids: next, closing: [...exits.keys()] };
    if (persist) {
      clearTimeout(timer);
      timer = setTimeout(flush, 140);
    }
    listeners.forEach(notify => notify());
  }
  function open(uid: string, side?: RecordSide) {
    const previous = preference(uid);
    const next = side === undefined ? previous.side : side;
    if (uid === openUid && previous.side === next && !exits.has(uid)) return;
    clearTimeout(exits.get(uid));
    exits.delete(uid);
    openUid = uid;
    cards.set(uid, { ...previous, side: next });
    publish(snapshot.ids.includes(uid) ? snapshot.ids : [...snapshot.ids, uid]);
  }
  function close(uid: string) {
    if (!snapshot.ids.includes(uid) || exits.has(uid)) return;
    for (const guard of guards) if (!guard(uid)) return;
    if (openUid === uid) openUid = null;
    const without = () => snapshot.ids.filter(id => id !== uid);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      publish(without());
      return;
    }
    // Leave the exiting panel in its original slot. Reopening cancels just its own timer.
    exits.set(uid, setTimeout(() => {
      exits.delete(uid);
      publish(without(), false);
    }, 160));
    publish();
  }
  function changeView(uid: string, view: RecordView) {
    cards.set(uid, { ...preference(uid), view });
    lastView = view;
    publish();
  }
  function move(uid: string, side: RecordSide) {
    if (side === preference(uid).side) return;
    cards.set(uid, { ...preference(uid), side });
    publish();
  }
  function subscribe(listener: () => void) {
    listeners.add(listener);
    memories.set(identity, memory);
    window.addEventListener('pagehide', flush);
    return () => {
      listeners.delete(listener);
      if (listeners.size) return;
      window.removeEventListener('pagehide', flush);
      flush();
      if (exits.size) {
        const remaining = snapshot.ids.filter(id => !exits.has(id));
        exits.forEach(timer => clearTimeout(timer));
        exits.clear();
        publish(remaining, false);
      }
      if (memories.get(identity) === memory) memories.delete(identity);
    };
  }
  const memory = { preference, open, close, move, changeView, guards, subscribe, snapshot: () => snapshot, active: () => openUid };
  return memory;
}

function getMemory(identity: string) {
  const existing = memories.get(identity);
  if (existing) return existing;
  const memory = createMemory(identity);
  memories.set(identity, memory);
  return memory;
}

export function useRecordMemory({ workspaceRoot, entryId, documentId, findSegment, ready, allowRestore,
  openUid, side, restore, onSharedClose, canClose }: {
  workspaceRoot: string | null;
  entryId: string;
  documentId: string | null | undefined;
  surface: 'pdf' | 'reflow';
  findSegment: (uid: string) => SourceSegment | null | undefined;
  ready: boolean;
  allowRestore: boolean;
  openUid: string | null;
  side?: RecordSide;
  restore: (segment: SourceSegment, side: RecordSide) => void;
  onSharedClose?: () => void;
  canClose?: () => boolean;
}) {
  const identity = JSON.stringify([workspaceRoot ? workspaceStorageIdentity(workspaceRoot) : null, entryId, documentId]);
  const memory = useMemo(() => getMemory(identity), [identity]);
  const stack = useSyncExternalStore(memory.subscribe, memory.snapshot);
  const restored = useRef<typeof memory | null>(null);
  const visible = useRef<{ memory: typeof memory; uid: string | null }>();
  useEffect(() => {
    if (!ready || restored.current === memory) return;
    restored.current = memory;
    const active = memory.active();
    if (!allowRestore || !active || openUid) return;
    const segment = findSegment(active);
    if (segment) restore(segment, memory.preference(active).side);
  }, [ready, allowRestore, memory, openUid, findSegment, restore]);

  useLayoutEffect(() => {
    if (!ready || !openUid || !canClose) return;
    const guard = (uid: string) => uid !== openUid || canClose();
    memory.guards.add(guard);
    return () => { memory.guards.delete(guard); };
  }, [memory, ready, openUid, canClose]);
  useLayoutEffect(() => {
    if (!ready) return;
    const previous = visible.current;
    visible.current = { memory, uid: openUid };
    if (openUid) memory.open(openUid, side);
    else if (previous?.memory === memory && previous.uid) memory.close(previous.uid);
  }, [memory, ready, openUid, side]);
  useLayoutEffect(() => {
    if (!ready || !openUid) return;
    const current = memory.snapshot();
    if (current.closing.includes(openUid) || !current.ids.includes(openUid)) onSharedClose?.();
  }, [memory, stack, ready, openUid, onSharedClose]);

  const panels = ready ? stack.ids.flatMap(uid => {
    const segment = findSegment(uid);
    return segment ? [{ segment, closing: stack.closing.includes(uid), active: uid === openUid }] : [];
  }) : [];
  return {
    panelUids: stack.ids as readonly string[],
    panels,
    closeOther: (uid: string) => { if (uid !== openUid) memory.close(uid); },
    moveOther: memory.move,
    changeOtherView: memory.changeView,
    preference: memory.preference,
    changeView: (view: RecordView) => { if (openUid) memory.changeView(openUid, view); },
  };
}

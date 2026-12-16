import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { listReadingStates } from '@/shared/ipc/workspaceApi';
import { subscribeReadingStateUpdated } from '@/shared/lib/readingStateEvents';
import type { EntryReadingState } from '@/shared/types/domain';

const EMPTY: Record<string, EntryReadingState> = {};
const hidden = { states: EMPTY, loading: false, error: false };
const inactive = () => () => {};
const pending = new Map<string, ReturnType<typeof listReadingStates>>();

function load(root: string) {
  const previous = pending.get(root);
  if (previous) return previous;
  const request = listReadingStates(root);
  pending.set(root, request);
  const release = () => pending.delete(root);
  void request.then(release, release);
  return request;
}

// A retained tab keeps its progress snapshot, but only a visible list subscribes
// to React updates. Reading events still advance the snapshot while hidden.
function readingSnapshot(root: string | null) {
  let value = { ...hidden, loading: Boolean(root) };
  let started = false;
  let updates: Record<string, EntryReadingState> = {};
  const listeners = new Set<() => void>();
  const publish = (next: typeof value) => {
    value = next;
    listeners.forEach(listener => listener());
  };
  const refresh = () => {
    if (!root || (started && value.loading)) return;
    started = true;
    updates = {};
    if (!value.loading) publish({ ...value, loading: true, error: false });
    void load(root).then(states => {
      publish({ states: { ...Object.fromEntries(states.map(state => [state.entry_id, state])), ...updates },
        loading: false, error: false });
    }).catch(() => publish({ states: { ...value.states, ...updates }, loading: false, error: true }));
  };
  return {
    read: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    update(state: EntryReadingState) {
      if (!started) return;
      if (value.loading) updates[state.entry_id] = state;
      publish({ ...value, states: { ...value.states, [state.entry_id]: state } });
    },
    start() { if (!started || value.error) refresh(); },
    refresh,
  };
}

export function useLibraryReadingStates(root: string | null, enabled = true) {
  const store = useMemo(() => readingSnapshot(root), [root]);
  useEffect(() => root ? subscribeReadingStateUpdated(store.update) : undefined, [store, root]);
  useEffect(() => { if (enabled) store.start(); }, [enabled, store]);
  const snapshot = useSyncExternalStore(enabled ? store.subscribe : inactive, enabled ? store.read : () => hidden);
  return { ...snapshot, refresh: store.refresh };
}

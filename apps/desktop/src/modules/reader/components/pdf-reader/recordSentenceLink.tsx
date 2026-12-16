import { createContext, useCallback, useContext, useId, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { ReadingSentence } from '../../translation/sentenceAlignment';

type RecordSentences = {
  uid: string;
  source: string;
  pairs: ReadingSentence[] | null;
  active: ReadingSentence | null;
  owner: string | null;
};

// One link per reader. Only the open translation and its PDF pages subscribe.
function createLink() {
  let current: RecordSentences | null = null;
  const listeners = new Set<() => void>();
  const publish = (next: RecordSentences | null) => {
    current = next;
    listeners.forEach(notify => notify());
  };
  return {
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    read: () => current,
    register(uid: string, source: string, pairs: ReadingSentence[] | null) {
      publish({ uid, source, pairs, active: null, owner: null });
      return () => { if (current?.uid === uid) publish(null); };
    },
    focus(uid: string, owner: string, index: number | null) {
      if (current?.uid !== uid) return;
      const active = index === null ? null : current.pairs?.find(pair =>
        index >= pair.sourceStartIndex && index < pair.sourceEndIndex) ?? null;
      // A late leave from one surface must not clear the other surface's highlight.
      if (!active && current.owner !== owner) return;
      if (current.active === active && current.owner === owner) return;
      publish({ ...current, active, owner: active ? owner : null });
    },
  };
}

const Link = createContext<ReturnType<typeof createLink> | null>(null);
const inactive = () => null;
const skip = () => () => {};

export function RecordSentenceProvider({ children }: { children: ReactNode }) {
  const [link] = useState(createLink);
  return <Link.Provider value={link}>{children}</Link.Provider>;
}

export function useRecordSentences(uid?: string) {
  const owner = useId();
  const link = useContext(Link);
  const enabled = uid && link;
  const current = useSyncExternalStore(enabled ? link.subscribe : skip, enabled ? link.read : inactive);
  const focus = useCallback((index: number | null) => {
    if (uid) link?.focus(uid, owner, index);
  }, [link, uid, owner]);
  useLayoutEffect(() => () => focus(null), [focus]);
  return { record: current && current.uid === uid ? current : null, register: link?.register, focus, owner };
}

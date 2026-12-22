import { createContext, useCallback, useContext, useId, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { HoverTranslation, ReadingSentence } from '../../translation/sentenceAlignment';

type Registration = { source: string; rows: HoverTranslation[] | null };
type SentenceFocus = {
  uid: string;
  active: ReadingSentence | null;
  owner: string;
  isolated: boolean;
};

// Multiple cards may be open, but only one pointer or keyboard target owns focus.
function createLink() {
  const cards = new Map<string, Registration>();
  let current: SentenceFocus | null = null;
  const listeners = new Set<() => void>();
  const publish = (next: SentenceFocus | null) => {
    current = next;
    listeners.forEach(notify => notify());
  };
  return {
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    read: () => current,
    get: (uid: string) => cards.get(uid),
    register(uid: string, source: string, rows: HoverTranslation[] | null) {
      const card = { source, rows };
      cards.set(uid, card);
      return () => {
        if (cards.get(uid) !== card) return;
        cards.delete(uid);
        if (current?.uid === uid) publish(null);
      };
    },
    focus(uid: string | undefined, owner: string, index: number | null, isolated: boolean) {
      const card = uid && cards.get(uid);
      // A late leave from one surface must not clear the other surface's highlight.
      if (!uid || !card || (index === null && !isolated)) {
        if (current?.owner === owner) publish(null);
        return;
      }
      const active = index === null ? null : card.rows?.find(({ match }) =>
        match && index >= match.sourceStartIndex && index < match.sourceEndIndex)?.match ?? null;
      if (current?.uid === uid && current.active === active && current.owner === owner && current.isolated === isolated) return;
      publish({ uid, active, owner, isolated });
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

export function useRecordSentences(uid?: string, anchors?: ReadonlySet<string>) {
  const owner = useId();
  const link = useContext(Link);
  const enabled = (uid || anchors?.size) && link;
  const accepts = (key: string) => key === uid || anchors?.has(key);
  const read = () => {
    const current = link?.read();
    return current && accepts(current.uid) ? current : null;
  };
  const record = useSyncExternalStore(enabled ? link.subscribe : skip, enabled ? read : inactive);
  const matches = (key: string, source: string) => accepts(key) && link?.get(key)?.source === source;
  const focus = useCallback((index: number | null, key = uid, isolated = false) => {
    link?.focus(key, owner, index, isolated);
  }, [link, uid, owner]);
  useLayoutEffect(() => () => focus(null), [focus]);
  return { record, matches, register: link?.register, focus, owner };
}

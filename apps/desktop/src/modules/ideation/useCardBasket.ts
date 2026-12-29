import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { IdeationState } from '@/shared/ipc/ideationApi';

function readCardIds(key: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (value?.version === 1 && Array.isArray(value.cardIds) &&
        value.cardIds.every((id: unknown) => typeof id === 'string' && id.trim())) {
      return [...new Set<string>(value.cardIds)];
    }
  } catch { /* The basket is optional when storage is unavailable or invalid. */ }
  return [];
}

// Used by the root-keyed provider. Closing or switching libraries never writes on cleanup.
export function useCardBasket(root: string, savedState: IdeationState | null, hasSavedCard: (id: string) => boolean) {
  const key = `neuink:ideation-basket:v1:${root}`;
  const [basketCardIds, setCardIds] = useState(() => readCardIds(key));
  const ids = useRef(basketCardIds);
  const live = useRef(false);

  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  const change = useCallback((update: (current: string[]) => string[]) => {
    if (!live.current) return;
    const next = update(ids.current);
    if (next.length === ids.current.length && next.every((id, index) => id === ids.current[index])) return;
    ids.current = next;
    setCardIds(next);
    try { localStorage.setItem(key, JSON.stringify({ version: 1, cardIds: next })); }
    catch { /* Keep the in-window basket usable when storage is unavailable. */ }
  }, [key]);

  useLayoutEffect(() => {
    if (!savedState || !ids.current.length) return;
    const authority = new Set(savedState.cards.map(card => card.id));
    change(current => current.filter(id => authority.has(id)));
  }, [savedState, change]);

  return {
    basketCardIds,
    addToBasket: (cardId: string) => {
      if (ids.current.includes(cardId) || !hasSavedCard(cardId)) return;
      change(current => [...current, cardId]);
    },
    removeFromBasket: (cardId: string) => change(current => current.filter(id => id !== cardId)),
    clearBasket: () => change(() => []),
    isInBasket: (cardId: string) => basketCardIds.includes(cardId),
  };
}

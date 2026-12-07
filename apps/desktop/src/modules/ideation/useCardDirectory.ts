import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CardDirectoryMode } from './CardDirectoryDrawer';

export const CARD_DIRECTORY_WIDTH = 360;

export function useCardDirectory(root: string | null, split: boolean) {
  const [open, setOpen] = useState(false);
  const [preferredMode, setPreferredMode] = useState<CardDirectoryMode | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  useLayoutEffect(() => { setOpen(false); setPreferredMode(null); }, [root]);

  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!open) return;
    let pending: number | undefined;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || pending !== undefined) return;
      // Reader interactions can also handle Escape at window level. Let the event
      // finish dispatching before checking whether a higher interaction used it.
      pending = window.setTimeout(() => {
        pending = undefined;
        if (!event.defaultPrevented) close();
      }, 0);
    };
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
      window.clearTimeout(pending);
    };
  }, [open, close]);

  return { open, toggle: () => { if (open) close(); else setOpen(true); }, close, preferredMode,
    setPreferredMode, split, id, trigger };
}

export function useCardDirectoryPlacement(host: HTMLDivElement | null, split: boolean, preferredMode: CardDirectoryMode | null): CardDirectoryMode {
  const [contentWidth, setContentWidth] = useState(0);
  useLayoutEffect(() => {
    if (!host) return;
    setContentWidth(host.clientWidth);
    const observer = new ResizeObserver(([entry]) => setContentWidth(entry.contentRect.width));
    observer.observe(host);
    return () => observer.disconnect();
  }, [host]);

  // Measure the outer host. Its width is independent of where the drawer is placed.
  const predictedWidth = contentWidth - CARD_DIRECTORY_WIDTH;
  const minimumWidth = preferredMode === 'docked' ? 400 : 540;
  return !split && preferredMode !== 'floating' && predictedWidth >= minimumWidth ? 'docked' : 'floating';
}

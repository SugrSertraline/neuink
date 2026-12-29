import { useCallback, useEffect, useRef, useState } from 'react';

export const READER_ACTION_GRACE_MS = 650;

/** Keep an action reachable across the gap between its source and its button.
 * Repeated pointer samples in empty space must not extend the deadline. */
export function useReaderHoverAction<T>(openDelay = 0) {
  const [value, setValue] = useState<T | null>(null);
  const active = useRef<T | null>(null);
  const pending = useRef<number>();
  const cancelOpen = useCallback(() => {
    if (pending.current !== undefined) window.clearTimeout(pending.current);
    pending.current = undefined;
  }, []);
  const timer = useRef<number>();
  const keep = useCallback(() => {
    if (timer.current === undefined) return;
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }, []);
  const show = useCallback((next: T | null) => {
    keep();
    if (active.current === next) return;
    cancelOpen();
    active.current = next;
    if (next === null || !openDelay) { setValue(next); return; }
    setValue(null);
    pending.current = window.setTimeout(() => {
      pending.current = undefined;
      setValue(next);
    }, openDelay);
  }, [keep, openDelay, cancelOpen]);
  const leave = useCallback(() => {
    if (pending.current !== undefined) { show(null); return; }
    if (active.current === null || timer.current !== undefined) return;
    timer.current = window.setTimeout(() => show(null), READER_ACTION_GRACE_MS);
  }, [show]);
  useEffect(() => () => { keep(); cancelOpen(); }, [keep, cancelOpen]);
  return { value, show, leave, keep };
}

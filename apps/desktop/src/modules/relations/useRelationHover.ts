import { useCallback, useEffect, useRef, useState } from 'react';

const ENTER_DELAY = 180;
const LEAVE_DELAY = 70;

/** Mesh and label share one dwell timer. Crossing the small gap must not restart a visible preview. */
export function useRelationHover() {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const focus = useRef<string | null>(null);
  const label = useRef<string | null>(null);
  const pointer = useRef<string | null>(null);
  const timer = useRef<number>();
  const pressing = useRef(false);
  const blockedUntil = useRef(0);

  const schedule = useCallback((id: string | null) => {
    window.clearTimeout(timer.current);
    if (pressing.current || performance.now() < blockedUntil.current || pointer.current === id) return;
    timer.current = window.setTimeout(() => {
      pointer.current = id;
      setHoveredId(id ?? focus.current);
    }, id ? ENTER_DELAY : LEAVE_DELAY);
  }, []);
  const setCanvas = useCallback((id: string | null) => {
    if (!label.current) schedule(id);
  }, [schedule]);
  const setLabel = useCallback((id: string | null) => {
    label.current = id;
    schedule(id);
  }, [schedule]);
  const setFocus = useCallback((id: string | null) => {
    focus.current = id;
    if (id) {
      window.clearTimeout(timer.current);
      pointer.current = null;
    }
    setHoveredId(id ?? pointer.current);
  }, []);
  const clear = useCallback(() => {
    window.clearTimeout(timer.current);
    label.current = pointer.current = focus.current = null;
    setHoveredId(null);
  }, []);
  const beginDrag = useCallback(() => { pressing.current = true; clear(); }, [clear]);
  const zooming = useCallback(() => { blockedUntil.current = performance.now() + 140; clear(); }, [clear]);
  useEffect(() => {
    const release = () => { pressing.current = false; };
    const reset = () => { release(); clear(); };
    const visibility = () => { if (document.visibilityState === 'hidden') reset(); };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', reset, true);
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', reset, true);
      window.removeEventListener('blur', reset);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [clear]);
  return { hoveredId, setCanvas, setLabel, setFocus, clear, beginDrag, zooming };
}

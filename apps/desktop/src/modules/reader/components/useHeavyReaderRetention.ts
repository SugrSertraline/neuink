import { readerRuntimeBudget } from '@/shared/lib/runtimeBudget';
import { useEffect, useRef, useState } from 'react';
import { surfaceKey, type WorkspaceSurfaceLayout } from '@/app/workspaceSurface';
import { hasUnsavedSegmentEditors } from './segmentEditorDirtyRegistry';
import { HEAVY_READER_SWEEP_INTERVAL_MS, isHeavyReaderSurface } from './readerRetention';

export function useHeavyReaderRetention(layout: WorkspaceSurfaceLayout) {
  // Restoring tabs must not mount a document until it has actually been visited.
  const visited = useRef(new Set<string>());
  const inactiveSince = useRef(new Map<string, number>());
  const [expiredKeys, setExpiredKeys] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const sweep = () => {
      const now = Date.now();
      const activeKeys = new Set([surfaceKey(layout.left), layout.right ? surfaceKey(layout.right) : '']);
      const heavyKeys = new Set([...layout.leftTabs, ...layout.rightTabs].filter(isHeavyReaderSurface).map(surfaceKey));
      for (const key of visited.current) if (!heavyKeys.has(key)) visited.current.delete(key);
      for (const key of heavyKeys) {
        if (activeKeys.has(key) || hasUnsavedSegmentEditors(key)) visited.current.add(key);
      }
      for (const key of inactiveSince.current.keys()) {
        if (!heavyKeys.has(key) || activeKeys.has(key) || hasUnsavedSegmentEditors(key)) inactiveSince.current.delete(key);
      }
      for (const key of heavyKeys) {
        if (visited.current.has(key) && !activeKeys.has(key) && !hasUnsavedSegmentEditors(key) && !inactiveSince.current.has(key)) inactiveSince.current.set(key, now);
      }
      const budget = readerRuntimeBudget();
      const candidates = [...inactiveSince.current].sort((a, b) => b[1] - a[1]);
      const next = new Set(candidates.filter(([, start], index) =>
        index >= budget.retainedHiddenReaders || now - start >= budget.idleReaderMs
      ).map(([key]) => key));
      setExpiredKeys((current) => current.size === next.size && [...current].every((key) => next.has(key)) ? current : next);
    };
    sweep();
    const timer = window.setInterval(sweep, HEAVY_READER_SWEEP_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [layout]);
  const unavailable = new Set(expiredKeys);
  const active = new Set([surfaceKey(layout.left), layout.right && surfaceKey(layout.right)]);
  for (const tab of [...layout.leftTabs, ...layout.rightTabs]) {
    if (!isHeavyReaderSurface(tab)) continue;
    const key = surfaceKey(tab);
    if (active.has(key) || hasUnsavedSegmentEditors(key)) unavailable.delete(key);
    else if (!visited.current.has(key)) unavailable.add(key);
  }
  return unavailable;
}

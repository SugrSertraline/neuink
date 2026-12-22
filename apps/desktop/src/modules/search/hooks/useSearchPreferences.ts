import { useSyncExternalStore } from 'react';

const key = 'neuink.search.preferences.v1';
const defaults = { bilingual: true, preview: true, keyword: false };
type Preferences = typeof defaults;
let current: Preferences | undefined;
const listeners = new Set<() => void>();

function read() {
  if (current) return current;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    current = { bilingual: saved.bilingual !== false, preview: saved.preview !== false, keyword: saved.keyword === true };
  } catch { current = defaults; }
  return current;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function update(changes: Partial<Preferences>) {
  current = { ...read(), ...changes };
  try { localStorage.setItem(key, JSON.stringify(current)); } catch { /* Keep this session's choices. */ }
  listeners.forEach(listener => listener());
}

export function useSearchPreferences() {
  return { preferences: useSyncExternalStore(subscribe, read), update };
}

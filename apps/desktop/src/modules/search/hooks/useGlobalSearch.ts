import { useEffect, useState } from 'react';
import { searchEntries, type SearchMode, type SearchResults } from '@/shared/ipc/workspaceApi';

export function useGlobalSearch({ root, status, query, englishQuery, mode = 'hybrid', limit = 60, revision }: {
  root: string | null;
  status: 'loading' | 'ready' | 'error';
  query: string;
  englishQuery?: string | null;
  mode?: SearchMode;
  limit?: number;
  revision?: number;
}) {
  const term = query.trim();
  const [response, setResponse] = useState<{
    root: string; term: string; mode: SearchMode; results: SearchResults | null; error: string | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!root || status !== 'ready' || term.length < 2) {
      setResponse(null);
      setBusy(false);
      return;
    }
    let cancelled = false;
    setBusy(true);
    const timer = window.setTimeout(() => {
      void searchEntries(root, term, { limit, mode, englishQuery: englishQuery ?? undefined })
        .then(results => {
          if (!cancelled) setResponse({ root, term, mode, results, error: null });
        })
        .catch(cause => {
          if (!cancelled) setResponse({ root, term, mode, results: null, error: cause instanceof Error ? cause.message : String(cause) });
        })
        .finally(() => { if (!cancelled) setBusy(false); });
    }, englishQuery ? 0 : 180);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [englishQuery, limit, mode, root, status, term, revision]);

  // Keep initial matches while the English terms arrive, never select a hit from an earlier query.
  const current = status === 'ready' && response?.root === root && response?.term === term && response.mode === mode ? response : null;
  return { busy, results: current?.results ?? null, error: current?.error ?? null };
}

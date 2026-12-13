import { useEffect, useState } from 'react';

import {
  getSearchIndexBuildStatus,
  type SearchIndexBuildStatus
} from '@/shared/ipc/workspaceApi';

const SEARCH_BUILD_POLL_INTERVAL_MS = 900;

export function useSearchIndexBuildStatus({
  enabled = true,
  root
}: {
  enabled?: boolean;
  root: string | null;
}) {
  const [status, setStatus] = useState<SearchIndexBuildStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !root) {
      setStatus(null);
      setError(null);
      return undefined;
    }

    let cancelled = false;
    let requestRunning = false;
    const refresh = async () => {
      if (requestRunning) return;
      requestRunning = true;
      try {
        const next = await getSearchIndexBuildStatus(root);
        if (!cancelled) {
          // Idle responses can receive a new server timestamp on every poll.
          // Keep the previous object unless displayed progress really changed.
          setStatus(prev => prev && prev.root === next.root && prev.state === next.state &&
            prev.scope === next.scope && prev.phase === next.phase && prev.completed === next.completed &&
            prev.total === next.total && prev.message === next.message && prev.error === next.error &&
            (next.state === 'idle' || (prev.started_at_ms === next.started_at_ms && prev.updated_at_ms === next.updated_at_ms))
            ? prev : next);
          setError(null);
        }
      } catch (caught) {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      } finally {
        requestRunning = false;
      }
    };

    void refresh();
    const timer = window.setInterval(() => void refresh(), SEARCH_BUILD_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled, root]);

  return {
    searchIndexBuildError: error,
    searchIndexBuildStatus: status
  };
}

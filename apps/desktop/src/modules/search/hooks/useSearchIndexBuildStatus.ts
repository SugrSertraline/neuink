import { useEffect, useState } from 'react';

import {
  getSearchIndexBuildStatus,
  type SearchIndexBuildStatus
} from '@/shared/ipc/workspaceApi';

const SEARCH_BUILD_POLL_INTERVAL_MS = 900;
const QUIET_POLL_MS = 5000;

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
    let quietPolls = 0;
    let timer: number | undefined;
    const refresh = async () => {
      if (requestRunning || cancelled) return;
      window.clearTimeout(timer);
      requestRunning = true;
      try {
        const next = await getSearchIndexBuildStatus(root);
        if (!cancelled) {
          quietPolls = next.state === 'queued' || next.state === 'running' ? 0 : quietPolls + 1;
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
        if (!cancelled) {
          const delay = document.hidden ? 30000 : quietPolls >= 3 ? QUIET_POLL_MS : SEARCH_BUILD_POLL_INTERVAL_MS;
          timer = window.setTimeout(refresh, delay);
        }
      }
    };

    void refresh();
    const resume = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', resume);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [enabled, root]);

  return {
    searchIndexBuildError: error,
    searchIndexBuildStatus: status
  };
}

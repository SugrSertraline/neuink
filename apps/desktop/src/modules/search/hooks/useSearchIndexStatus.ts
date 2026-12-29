import { createContext, useEffect, useState } from 'react';
import { useIndexJob } from '../indexJobs';

import {
  getSearchIndexStatus,
  type SearchIndexBuildStatus,
  type SearchIndexStatus
} from '@/shared/ipc/workspaceApi';

// The app already watches these values. Settings must not scan the library or poll progress again.
export const WorkspaceIndexContext = createContext<{
  root: string | null;
  status: SearchIndexStatus | null;
  error: string | null;
  build: SearchIndexBuildStatus | null;
} | null>(null);

export function useSearchIndexStatus({
  enabled = true,
  refreshKey,
  root,
  segmentsOnly = false
}: {
  enabled?: boolean;
  refreshKey?: string | number | null;
  root: string | null;
  segmentsOnly?: boolean;
}) {
  const { revision, active } = useIndexJob(root);
  const [snapshot, setSnapshot] = useState<{ root: string; status: SearchIndexStatus | null; error: string | null }>();

  useEffect(() => {
    if (!enabled || !root) {
      setSnapshot(undefined);
      return undefined;
    }
    if (active) return;

    let cancelled = false;
    void getSearchIndexStatus(root, { segmentsOnly })
      .then((nextStatus) => {
        if (!cancelled) {
          setSnapshot({ root, status: nextStatus, error: null });
        }
      })
      .catch((caught) => {
        if (!cancelled) {
          setSnapshot({ root, status: null, error: caught instanceof Error ? caught.message : String(caught) });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, refreshKey, root, segmentsOnly, revision, active]);

  return {
    searchIndexError: snapshot?.root === root ? snapshot.error : null,
    searchIndexStatus: snapshot?.root === root ? snapshot.status : null
  };
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import { listIdeationDrafts, type IdeationDraftListError, type IdeationDraftSummary, type IdeationState } from '@/shared/ipc/ideationApi';

/** Read-only catalog. Card generation is exclusively a user-triggered action. */
export function useIdeationBackground(root: string, _entries: LibraryEntry[], _state: IdeationState | null, _libraryReady: boolean, available = true) {
  const [summaries, setSummaries] = useState<IdeationDraftSummary[] | null>(null);
  const [draftErrors, setDraftErrors] = useState<IdeationDraftListError[]>([]);
  const [error, setError] = useState<string | null>(null);
  const scope = useMemo(() => ({ root, available }), [root, available]);
  const currentScope = useRef<typeof scope | null>(null);
  const requestRef = useRef(0);
  const refresh = useCallback(async () => {
    if (!scope.available || currentScope.current !== scope) return;
    const request = ++requestRef.current;
    try {
      const { summaries, errors } = await listIdeationDrafts(scope.root);
      if (request !== requestRef.current) return;
      setSummaries(summaries);
      setDraftErrors(errors);
      setError(null);
    } catch {
      if (request === requestRef.current) setError('卡片记录读取失败，请重试。');
    }
  }, [scope]);
  useEffect(() => {
    currentScope.current = scope;
    setSummaries(scope.available ? null : []);
    setDraftErrors([]);
    setError(null);
    void refresh();
    return () => {
      currentScope.current = null;
      requestRef.current++;
    };
  }, [scope, refresh]);
  return { summaries, draftErrors, error, refresh, activeId: null, progress: null };
}

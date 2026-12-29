import { useCallback, useEffect, useRef, useState } from 'react';
import { movePdfParseQueue, processPdfParseQueue, readPdfParseQueue, type ParseQueueMove, type PdfParseQueue } from '@/shared/ipc/pdfParseQueueApi';
import { cloudAccount } from '@/shared/ipc/cloudAccountApi';

const empty: PdfParseQueue = { waiting: [], active: [], failed: [] };

/** App owns scheduling; hiding the sidebar never stops it. Native metadata owns state/order. */
export function usePdfParseQueue(root: string | null, endpoint: string, apiKey: string | undefined,
  refreshKey: string, onChanged: () => Promise<unknown>) {
  const [state, setState] = useState({ root, queue: empty, error: '', loading: true });
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState({ root, message: '' });
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const currentRoot = useRef(root);
  currentRoot.current = root;
  const moveLock = useRef(false);
  const submitting = useRef(false);
  const cancelling = useRef(new Set<string>());
  const scope = useRef(0);
  useEffect(() => { scope.current++; }, [root]);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    if (!root) { setState({ root, queue: empty, error: '', loading: false }); return; }
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const owner = scope.current;
    let readFailures = 0;
    let fingerprint = '';
    const read = async () => {
      try {
        const queue = await readPdfParseQueue(root);
        if (disposed) return;
        readFailures = 0;
        const next = JSON.stringify(queue);
        setState({ root, queue, error: '', loading: false });
        if (fingerprint && fingerprint !== next) void Promise.resolve().then(() => {
          if (!disposed) return changed.current();
        }).catch(() => {});
        fingerprint = next;
        if (endpoint.trim() && !submitting.current && ((!queue.active.length && queue.waiting.length) || queue.active.some(e => !e.pdf?.parse.task_id || (endpoint === 'neuink-account' && e.pdf?.parse.status === 'uploading' && e.pdf.parse.endpoint?.startsWith('neuink-account:'))))) {
          submitting.current = true;
          void processPdfParseQueue(root, endpoint, apiKey).then(async () => {
            if (mounted.current && scope.current === owner) await changed.current();
          }).catch(error => {
            if (mounted.current && scope.current === owner) setState(s => ({ ...s, error: String(error) }));
          }).finally(() => { submitting.current = false; });
        }
        // No idle polling, no overlapping snapshots, and one timer per mounted App.
        if (queue.waiting.length || queue.active.length || submitting.current) timer = setTimeout(read, 2000);
      } catch (error) {
        if (disposed) return;
        setState(s => ({ root, queue: s.root === root ? s.queue : empty, loading: false, error: String(error) }));
        // A temporary metadata lock must not strand the rest of the queue.
        timer = setTimeout(read, Math.min(30000, 2000 * 2 ** Math.min(readFailures++, 4)));
      }
    };
    void read();
    return () => { disposed = true; clearTimeout(timer); };
  }, [root, endpoint, apiKey, refreshKey, revision]);

  const move = useCallback(async (id: string, movement: ParseQueueMove) => {
    if (!root || moveLock.current) return;
    moveLock.current = true; setBusy(true); setActionError({ root, message: '' });
    try {
      const queue = await movePdfParseQueue(root, id, movement);
      if (!mounted.current || currentRoot.current !== root) return;
      setState({ root, queue, error: '', loading: false });
      await changed.current();
    } catch (error) {
      if (mounted.current && currentRoot.current === root) setActionError({ root, message: String(error) });
    } finally {
      moveLock.current = false;
      if (mounted.current) setBusy(false);
      if (mounted.current && currentRoot.current === root) setRevision(v => v + 1);
    }
  }, [root]);

  const cancelAccount = useCallback(async (id: string) => {
    if (!root || cancelling.current.has(id)) return;
    const owner = scope.current;
    const current = () => mounted.current && owner === scope.current;
    cancelling.current.add(id);
    setActionError({ root, message: '' });
    try {
      await cloudAccount({ action: 'parse_task_cancel', id });
      if (current()) await changed.current();
    } catch (error) {
      if (current()) setActionError({ root, message: String(error) });
    } finally {
      cancelling.current.delete(id);
      if (current()) setRevision(v => v + 1);
    }
  }, [root]);
  return { queue: state.root === root ? state.queue : empty,
    error: (actionError.root === root ? actionError.message : '') || (state.root === root ? state.error : ''),
    loading: state.root !== root || state.loading, busy, move, cancelAccount,
    refresh: () => { setActionError({ root, message: '' }); setRevision(v => v + 1); }, configured: Boolean(endpoint.trim()) };
}

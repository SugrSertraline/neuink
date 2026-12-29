import { sameIdeationData } from './sameIdeationData';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { registerSegmentEditorCloseHandler, setSegmentEditorDirty } from '@/modules/reader/components/segmentEditorDirtyRegistry';
import { readIdeation, saveIdeation, type IdeationSnapshot, type IdeationState } from '@/shared/ipc/ideationApi';
import { migrateIdeation, repairConfirmedResearchLinks } from './ideationBoards';

type SaveWaiter = { targetSeq: number; resolve: (saved: boolean) => void };
type Session = {
  scope: object;
  snapshot: IdeationSnapshot | null;
  state: IdeationState | null;
  mutationSeq: number;
  writing: boolean;
  waiters: SaveWaiter[];
};

// A submitted desktop IPC outlives a Provider, including a quick switch away and back.
const authorityWrites = new Map<string, Promise<IdeationSnapshot>>();

function rejectWaiters(session: Session) {
  // Later optimistic actions must undo their changes before earlier actions on the same rows.
  for (const waiter of session.waiters.splice(0).reverse()) waiter.resolve(false);
}

function settle(session: Session, through: number) {
  session.waiters = session.waiters.filter(waiter => {
    if (waiter.targetSeq > through) return true;
    waiter.resolve(true);
    return false;
  });
}

export function useIdeation(root: string) {
  const [snapshot, setSnapshot] = useState<IdeationSnapshot | null>(null);
  const [state, setState] = useState<IdeationState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadKey, reload] = useState(0);
  const scope = useMemo(() => ({ root, loadKey }), [root, loadKey]);
  const active = useRef<Session | null>(null);
  const dirty = state !== null && snapshot !== null && state !== snapshot.state;

  useLayoutEffect(() => {
    const session: Session = { scope, state: null, snapshot: null, mutationSeq: 0, writing: false, waiters: [] };
    active.current = session;
    setSnapshot(null); setState(null); setSaving(false); setError(null);
    const read = async () => {
      const previous = authorityWrites.get(scope.root);
      if (previous) await previous.catch(() => {});
      if (active.current !== session) return;
      let value = await readIdeation(scope.root);
      if (active.current !== session) return;
      value = { ...value, state: migrateIdeation(value.state) };
      session.snapshot = value; session.state = value.state;
      setSnapshot(value); setState(value.state);
    };
    void read().catch(cause => { if (active.current === session) setError(String(cause)); });
    return () => {
      active.current = null;
      rejectWaiters(session);
    };
  }, [scope]);

  const getCollection = useCallback(() => active.current?.scope === scope ? active.current.state : null, [scope]);
  const hasSavedCard = useCallback((id: string) => {
    const session = active.current;
    return session?.scope === scope && Boolean(session.snapshot?.state.cards.some(card => card.id === id));
  }, [scope]);
  const getSavedCollection = useCallback(async () => {
    const session = active.current;
    if (session?.scope !== scope) return null;
    if (session.writing) {
      await new Promise<boolean>(resolve => session.waiters.push({ targetSeq: session.mutationSeq, resolve }));
    }
    return active.current === session ? session.snapshot?.state ?? null : null;
  }, [scope]);
  const update = useCallback((change: (current: IdeationState) => IdeationState) => {
    const session = active.current;
    if (session?.scope !== scope || !session.state || !session.snapshot) return;
    let next = change(session.state);
    if (sameIdeationData(next, session.state)) return;
    if (!session.writing && sameIdeationData(next, session.snapshot.state)) next = session.snapshot.state;
    session.mutationSeq++;
    session.state = next;
    setState(next);
  }, [scope]);

  const save = useCallback(async () => {
    const session = active.current;
    if (session?.scope !== scope) return false;
    if (!session.state || !session.snapshot) {
      setError(current => current ?? '构思尚未读取，无法保存。');
      return false;
    }
    update(repairConfirmedResearchLinks);
    if (!session.writing && sameIdeationData(session.state, session.snapshot.state)) {
      session.state = session.snapshot.state; setState(session.state);
      return true;
    }

    const receipt = new Promise<boolean>(resolve => session.waiters.push({ targetSeq: session.mutationSeq, resolve }));
    if (session.writing) return receipt;

    session.writing = true;
    setSaving(true); setError(null);
    const drain = async () => {
      try {
        while (active.current === session && session.state && session.snapshot) {
          const previous = authorityWrites.get(scope.root);
          if (previous) {
            await previous.catch(() => {});
            continue;
          }
          const current = session.state;
          const targetSeq = session.mutationSeq;
          if (sameIdeationData(current, session.snapshot.state)) {
            session.state = session.snapshot.state; setState(session.state);
            settle(session, targetSeq);
            break;
          }
          const write = saveIdeation(scope.root, session.snapshot.revision, current);
          authorityWrites.set(scope.root, write);
          const saved = await write.finally(() => authorityWrites.delete(scope.root));
          if (active.current !== session) return;
          session.snapshot = saved; setSnapshot(saved);
          const caughtUp = sameIdeationData(session.state, current);
          if (caughtUp) { session.state = saved.state; setState(saved.state); }
          settle(session, caughtUp ? session.mutationSeq : targetSeq);
          if (caughtUp) break;
        }
      } catch (cause) {
        if (active.current === session) setError(String(cause));
        rejectWaiters(session);
      } finally {
        session.writing = false;
        if (active.current === session) setSaving(false);
      }
    };
    void drain();
    return receipt;
  }, [scope, update]);

  useEffect(() => {
    if (!dirty || saving || error) return;
    const timer = window.setTimeout(() => void save(), 800);
    return () => window.clearTimeout(timer);
  }, [dirty, saving, error, state, save]);
  useEffect(() => {
    const owner = `ideation:${root}`;
    setSegmentEditorDirty('ideation', owner, dirty);
    const unregister = registerSegmentEditorCloseHandler('ideation', owner, {
      isDirty: () => {
        const session = active.current;
        return session?.scope === scope && (session.writing || outOfSync(session));
      },
      save,
      discard: () => {
        const session = active.current;
        if (session?.scope === scope && session.snapshot) update(() => session.snapshot!.state);
      },
    });
    return () => { unregister(); setSegmentEditorDirty('ideation', owner, false); };
  }, [root, scope, dirty, save, update]);
  return { state, savedState: snapshot?.state ?? null, hasSavedCard, getCollection, getSavedCollection, update, save, dirty, saving, error, retryLoad: () => reload(key => key + 1) };
}

function outOfSync(session: Session) {
  return session.state !== null && session.state !== session.snapshot?.state;
}

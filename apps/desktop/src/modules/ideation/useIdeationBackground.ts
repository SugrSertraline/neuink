import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { runLocalBackgroundJob } from '@/shared/lib/localBackgroundJobs';
import { listIdeationDrafts, readIdeationDraft, saveIdeationDraft, type IdeationDraft, type IdeationDraftListError, type IdeationDraftSnapshot, type IdeationDraftSummary, type IdeationState, type PaperCard } from '@/shared/ipc/ideationApi';
import { cardErrorMessages, classifyCardError, generatePaperCards, waitForAbort } from './generateCards';
import { maxDraftCards, maxDraftRelations, samePaperCardContent } from './paperCardOperations';

type Scan = {
  root: string;
  entryId: string;
  runId: string;
  controller: AbortController;
  phase: 'scanning' | 'saving';
  progress: string;
};
type ScanResult = { message: string; error?: boolean };
type DraftChange = (snapshot: IdeationDraftSnapshot) => IdeationDraft | null | Promise<IdeationDraft | null>;

export function useIdeationBackground(root: string, getCollection: () => IdeationState | null, available = true, getSavedCollection = async () => getCollection()) {
  const [summaries, setSummaries] = useState<IdeationDraftSummary[] | null>(null);
  const [draftErrors, setDraftErrors] = useState<IdeationDraftListError[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [scan, setScan] = useState<Scan | null>(null);
  const [scanResults, setScanResults] = useState<Record<string, ScanResult>>({});
  const [draftVersions, setDraftVersions] = useState<Record<string, number>>({});
  const scope = useMemo(() => ({ root }), [root]);
  const currentScope = useRef<typeof scope | null>(null);
  const activeScan = useRef<Scan | null>(null);
  const requestRef = useRef(0);
  const draftWrites = useRef(new Map<string, Promise<unknown>>());

  useLayoutEffect(() => {
    currentScope.current = scope;
    setScan(null); setScanResults({}); setDraftVersions({});
    const writes = draftWrites.current;
    return () => {
      currentScope.current = null;
      activeScan.current?.controller.abort();
      activeScan.current = null;
      writes.clear();
      requestRef.current++;
    };
  }, [scope]);

  const refresh = useCallback(async () => {
    if (!available || currentScope.current !== scope) return;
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
  }, [scope, available]);
  useEffect(() => {
    setSummaries(available ? null : []);
    setDraftErrors([]);
    setError(null);
    void refresh();
    return () => { requestRef.current++; };
  }, [available, refresh]);

  // Draft revision checks must use the version read after earlier local writes.
  const updateDraft = useCallback(async (entryId: string, change: DraftChange, signal?: AbortSignal, beforeWrite?: () => void) => {
    const checkScope = () => {
      signal?.throwIfAborted();
      if (currentScope.current !== scope) throw new DOMException('资料库已切换', 'AbortError');
    };
    checkScope();
    const writes = draftWrites.current;
    const previous = writes.get(entryId);
    const operation = (async () => {
      if (previous) await previous.catch(() => {});
      checkScope();
      const reading = readIdeationDraft(scope.root, entryId);
      const latest = signal ? await waitForAbort(reading, signal) : await reading;
      checkScope();
      const changeResult = Promise.resolve(change(latest));
      const draft = signal ? await waitForAbort(changeResult, signal) : await changeResult;
      checkScope();
      if (!draft) return latest;
      beforeWrite?.();
      checkScope();
      const saved = await saveIdeationDraft(scope.root, latest.revision, draft);
      checkScope();
      setDraftVersions(current => ({ ...current, [entryId]: (current[entryId] ?? 0) + 1 }));
      return saved;
    })();
    writes.set(entryId, operation);
    let saved: IdeationDraftSnapshot;
    try { saved = await operation; }
    finally { if (writes.get(entryId) === operation) writes.delete(entryId); }
    await refresh();
    return saved;
  }, [scope, refresh]);

  const stopPaperScan = useCallback((entryId: string) => {
    const run = activeScan.current;
    if (currentScope.current !== scope || run?.entryId !== entryId || run.phase !== 'scanning') return;
    run.controller.abort();
    activeScan.current = null;
    setScan(null);
    setScanResults(current => ({ ...current, [entryId]: { message: '扫描已停止，原有草稿已保留。' } }));
  }, [scope]);

  const startPaperScan = useCallback(async (entryId: string) => {
    const collection = getCollection();
    if (currentScope.current !== scope || activeScan.current || !collection) return;
    const run: Scan = { root: scope.root, entryId, runId: crypto.randomUUID(), controller: new AbortController(), phase: 'scanning', progress: '准备正文…' };
    const signal = run.controller.signal;
    const isCurrent = () => currentScope.current === scope && activeScan.current?.runId === run.runId;
    activeScan.current = run; setScan({ ...run });
    setScanResults(current => {
      const next = { ...current };
      delete next[entryId];
      return next;
    });
    const finish = (result: ScanResult) => {
      if (isCurrent()) setScanResults(current => ({ ...current, [entryId]: result }));
    };
    try {
      await runLocalBackgroundJob({ kind: 'llm', scope: { kind: 'entry', root: run.root, entry_id: entryId }, idPrefix: 'paper-cards',
        message: '正在整理论文卡片', successMessage: '论文卡片扫描完成', failureMessage: '论文卡片整理未完成，已有内容保留',
      }, async report => {
        const existing = collection.cards.filter(card => card.entry_id === entryId && card.origin !== 'ai_draft');
        const result = await waitForAbort(generatePaperCards(run.root, entryId, signal, (done, total) => {
          if (!isCurrent()) return;
          setScan({ ...run, progress: `整理 ${done}/${total} 批` });
          report({ current: done, total, percent: total > 0 ? done / total * 100 : 0 });
        }, existing), signal);
        let count = 0, partial = result.partial;
        await updateDraft(entryId, async latest => {
          const authoritative = (await getSavedCollection())?.cards.filter(card => card.entry_id === entryId) ?? [];
          const authoritativeIds = new Set(authoritative.map(card => card.id));
          // Legacy reviewed drafts remain available for claiming until they reach the library.
          const reviewed = latest.draft?.cards.filter(card => card.entry_id === entryId && card.origin === 'ai_reviewed' && !authoritativeIds.has(card.id)) ?? [];
          const covered = [...authoritative, ...reviewed];
          const candidates = result.cards.filter(card => !covered.some(other => samePaperCardContent(other, card)));
          const slots = Math.max(0, maxDraftCards - reviewed.length);
          partial ||= candidates.length > slots;
          const newCards: PaperCard[] = candidates.slice(0, slots).map(({ id, kind, title, body, sources, pattern_ids }) => ({ id, entry_id: entryId, kind, title, body, sources, pattern_ids, origin: 'ai_draft' }));
          count = newCards.length;
          if (!count && partial) return null;
          const cards = [...reviewed, ...newCards];
          const ids = new Set(cards.map(card => card.id));
          const reviewedIds = new Set(reviewed.map(card => card.id));
          const relations = [
            ...(latest.draft?.relations ?? []).filter(link => reviewedIds.has(link.from) && reviewedIds.has(link.to)),
            ...(result.relations ?? []).filter(link => ids.has(link.from) && ids.has(link.to)),
          ];
          partial ||= relations.length > maxDraftRelations;
          return { entry_id: entryId, status: 'ready', model: result.model, partial, cards, relations: relations.slice(0, maxDraftRelations) };
        }, signal, () => {
          run.phase = 'saving'; run.progress = '正在保存草稿…';
          setScan({ ...run });
          report({ current: 0, total: 0, percent: 0 }, { message: '正在保存论文卡片草稿' });
        });
        finish({ message: count
          ? (partial ? `部分扫描完成，已保存 ${count} 张新草稿。` : `扫描完成，已保存 ${count} 张新草稿。`)
          : (partial ? '扫描未完整完成，原有草稿已保留。' : '扫描完成，未发现新的遗漏卡片，已清理旧待核对草稿。') });
      });
    } catch (cause) {
      if (!signal.aborted) finish({ error: true, message: run.phase === 'saving'
        ? '草稿保存失败，请重试；已有卡片保留。' : cardErrorMessages[classifyCardError(cause)] });
    } finally {
      if (isCurrent()) { activeScan.current = null; setScan(null); }
    }
  }, [scope, getCollection, getSavedCollection, updateDraft]);

  return { summaries, draftErrors, error, refresh, updateDraft, draftVersions, activeId: scan?.entryId ?? null,
    progress: scan?.progress ?? null, phase: scan?.phase ?? null, scanResults, startPaperScan, stopPaperScan };
}

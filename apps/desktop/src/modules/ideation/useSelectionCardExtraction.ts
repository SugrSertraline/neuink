import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { PaperCard } from '@/shared/ipc/ideationApi';
import type { EligibleCardSelection } from '@/modules/reader/components/selectionCardEligibility';
import { extractSelectionCard, selectionCardDraft, type SelectionCardRequest } from './extractSelectionCard';
import { savePaperCardChange, upsertPaperCard } from './paperCardOperations';
import { useIdeationContext } from './IdeationContext';

type Extraction =
  | { phase: 'extracting'; request: SelectionCardRequest }
  | { phase: 'failed'; request: SelectionCardRequest; error: string }
  | { phase: 'editing'; request: SelectionCardRequest; card: PaperCard; error?: string };

export function useSelectionCardExtraction(root: string | null, entryId: string, scope: string | null) {
  const context = useIdeationContext();
  const enabled = Boolean(root && scope && context?.workspaceRoot === root);
  const [state, setState] = useState<Extraction | null>(null);
  const [saving, setSaving] = useState(false);
  const sequence = useRef(0);
  const active = useRef<{ request: SelectionCardRequest; controller: AbortController } | null>(null);
  const scopeRef = useRef({ root, entryId, scope });
  const saveRequest = useRef<number | null>(null);
  const readerFocus = useRef<HTMLElement | null>(null);

  const invalidate = useCallback(() => {
    sequence.current += 1;
    active.current?.controller.abort();
    active.current = null;
    saveRequest.current = null;
  }, []);
  const close = useCallback(() => {
    if (saveRequest.current !== null) return;
    invalidate();
    setState(null);
  }, [invalidate]);
  useLayoutEffect(() => {
    scopeRef.current = { root, entryId, scope };
    setState(null);
    setSaving(false);
    return () => { readerFocus.current = null; invalidate(); };
  }, [root, entryId, scope, enabled, invalidate]);

  const isCurrent = useCallback((request: SelectionCardRequest) => (
    active.current?.request.requestId === request.requestId &&
    scopeRef.current.root === request.root && scopeRef.current.entryId === request.entryId
  ), []);

  const start = useCallback((selection: EligibleCardSelection) => {
    if (!root || !enabled || saveRequest.current !== null ||
      scopeRef.current.root !== root || scopeRef.current.entryId !== entryId || scopeRef.current.scope !== scope) return;
    invalidate();
    const node = window.getSelection()?.anchorNode;
    const element = node instanceof Element ? node : node?.parentElement;
    readerFocus.current = element?.closest<HTMLElement>('[data-pdf-page-surface], [data-reflow-background-color]') ?? null;
    const controller = new AbortController();
    const { segmentUid, pageIdx, quote, segmentText } = selection;
    const request = Object.freeze({ requestId: sequence.current, cardId: crypto.randomUUID(), root, entryId, segmentUid, pageIdx, quote, segmentText });
    active.current = { request, controller };
    setState({ phase: 'extracting', request });
    void extractSelectionCard(request, controller.signal).then(
      card => { if (isCurrent(request)) setState({ phase: 'editing', request, card }); },
      error => {
        if (isCurrent(request)) setState({ phase: 'failed', request, error: error instanceof Error ? error.message : '提卡失败，请改为手动建卡。' });
      },
    );
  }, [enabled, entryId, invalidate, isCurrent, root, scope]);

  const makeManual = () => {
    if (state?.phase !== 'failed' || !isCurrent(state.request)) return;
    setState({ phase: 'editing', request: state.request, card: selectionCardDraft(state.request) });
  };

  const save = async (card: PaperCard, addToBasket = false) => {
    if (state?.phase !== 'editing' || !isCurrent(state.request) ||
      saveRequest.current !== null || context?.workspaceRoot !== state.request.root || !context.getCollection()) return;
    const { request } = state;
    saveRequest.current = request.requestId;
    setSaving(true);
    const { title, body, kind } = card;
    const confirmed = { ...selectionCardDraft(request), title, body, kind, origin: state.card.origin };
    try {
      await savePaperCardChange(context.updateCollection, context.save, current => upsertPaperCard(current, confirmed));
      if (isCurrent(request)) {
        if (addToBasket) context.addToBasket(confirmed.id);
        setSaving(false);
        invalidate();
        setState(null);
      }
    } catch {
      if (isCurrent(request)) setState({ ...state, error: '卡片保存失败，编辑内容已保留，请重试。' });
    } finally {
      if (saveRequest.current === request.requestId) saveRequest.current = null;
      if (isCurrent(request)) setSaving(false);
    }
  };

  const restoreFocus = (event: Event) => {
    if (active.current || !readerFocus.current?.isConnected) return;
    event.preventDefault();
    readerFocus.current.focus({ preventScroll: true });
    readerFocus.current = null;
  };

  return { start: enabled ? start : undefined, state, close, makeManual, save, saving, canSave: Boolean(context?.collection), restoreFocus };
}

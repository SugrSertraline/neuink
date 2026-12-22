import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { SourceSegment } from '@/shared/types/domain';

export const isVisualSegment = (segment: SourceSegment) =>
  (segment.segment_type === 'figure' || segment.segment_type === 'table') &&
  segment.block_role !== 'caption' && segment.block_role !== 'footnote';

/** Page-local transient UI; no reading position or workspace data is changed. */
export function usePdfVisualDetail(pdf: PDFDocumentProxy, entryId: string, workspaceRoot: string | null, disabled: boolean, gestureKey: string) {
  const [segment, setSegment] = useState<SourceSegment | null>(null);
  const [pendingUid, setPendingUid] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopWatching = useRef<(() => void) | null>(null);
  const clickCandidate = useRef<string | null>(null);
  const cancelClick = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      setPendingUid(null);
    }
    timer.current = null;
    clickCandidate.current = null;
    stopWatching.current?.();
    stopWatching.current = null;
  }, []);
  const close = useCallback(() => { cancelClick(); setSegment(null); }, [cancelClick]);
  useEffect(() => {
    close();
    return cancelClick;
  }, [pdf, entryId, workspaceRoot, close, cancelClick]);
  useEffect(cancelClick, [disabled, gestureKey, cancelClick]);
  useEffect(() => {
    if (!segment) return;
    window.addEventListener('neuink:reader-surface-change', close);
    return () => window.removeEventListener('neuink:reader-surface-change', close);
  }, [segment, close]);
  return { segment, close, cancelClick, clickCandidate, pendingUid,
    open: (next: SourceSegment) => { cancelClick(); if (!disabled && isVisualSegment(next)) setSegment(next); },
    deferTextClick: (uid: string, action: () => void, origin: { x: number; y: number }, page: HTMLElement) => {
      cancelClick();
      setPendingUid(uid);
      // Keep selectable glyphs still until the double-click window has passed.
      const finish = () => {
        cancelClick();
        if (page.isConnected && window.getSelection()?.isCollapsed !== false) action();
      };
      const nextPointer = (event: PointerEvent) => {
        const target = event.target instanceof Element ? event.target : null;
        const sameReader = page.closest('[data-reader-scroll]') ?? page;
        if (event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
            target && sameReader.contains(target) && target.closest('[data-pdf-page-surface]') &&
            !target.closest('button, [data-paper-reference]') &&
            Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 8) finish();
        else cancelClick();
      };
      const onScroll = (event: Event) => {
        if (!(event.target instanceof Element) ||
            event.target.contains(page)) cancelClick();
      };
      const events = ['blur', 'wheel', 'keydown', 'pointercancel', 'neuink:reader-surface-change'];
      window.addEventListener('pointerdown', nextPointer, true);
      window.addEventListener('scroll', onScroll, true);
      events.forEach(event => window.addEventListener(event, cancelClick, true));
      stopWatching.current = () => {
        window.removeEventListener('pointerdown', nextPointer, true);
        window.removeEventListener('scroll', onScroll, true);
        events.forEach(event => window.removeEventListener(event, cancelClick, true));
      };
      timer.current = setTimeout(finish, 240);
    },
  };
}

import { useEffect, useState, type RefObject } from 'react';
import type { Virtualizer } from '@tanstack/react-virtual';
import type { ReflowSegmentGroup } from '../reflow/buildReflowBlocks';
import { useReadingNavigation, type ReadingAdapter } from './ReadingNavigation';
import { observeReadingWidth } from './observeReadingWidth';
import { listItemAddress } from '@/shared/lib/listItemSegments';

export function useReflowReadingNavigation(scrollRef: RefObject<HTMLDivElement>, groups: ReflowSegmentGroup[],
  virtualizer: Virtualizer<HTMLDivElement, Element>, groupIndex: Map<string, number>) {
  const navigation = useReadingNavigation();
  const [flashUid, setFlashUid] = useState<string | null>(null);
  useEffect(() => {
    if (!flashUid) return;
    const timer = window.setTimeout(() => setFlashUid(null), 1200);
    return () => window.clearTimeout(timer);
  }, [flashUid]);
  const register = navigation?.register;
  useEffect(() => {
    if (!groups.length) return;
    let frame = 0;
    let stopCentering: (() => void) | undefined;
    const cancel = () => {
      cancelAnimationFrame(frame);
      stopCentering?.();
      stopCentering = undefined;
    };
    const cancelResize = () => scrollRef.current?.dispatchEvent(new Event('neuink:reading-navigation'));
    const adapter: ReadingAdapter = {
      cancelRestore: cancel,
      capture: () => {
        const scroll = scrollRef.current;
        if (!scroll || scroll.clientWidth <= 0) return null;
        const viewport = scroll.getBoundingClientRect();
        // Virtualizer estimates can differ from measured rows after remount,
        // especially with CSS zoom. Capture the actual visible DOM anchor.
        const row = [...scroll.querySelectorAll<HTMLElement>('[data-reflow-virtual-item]')]
          .find(element => { const rect = element.getBoundingClientRect(); return rect.height > 0 && rect.bottom > viewport.top + 1; });
        const group = row && groups[Number(row.dataset.index)];
        if (!row || !group) return null;
        const rect = row.getBoundingClientRect();
        return { pageIdx: group.body.page_idx, segmentUid: group.body.uid,
          segmentOffset: (viewport.top - rect.top) / rect.height,
          offset: (viewport.top - rect.top) / rect.height, left: scroll.scrollLeft };
      },
      restore: position => {
        cancel();
        const exactIndex = position.segmentUid ? groupIndex.get(position.segmentUid) : undefined;
        const index = exactIndex ?? (position.sourceKind === 'pdf' ? groups.findIndex(group => group.body.page_idx === position.pageIdx) : -1);
        if (index < 0) return;
        // PDF page margins/figure whitespace have no matching reflow length.
        // Clamp to the matching block instead of skipping unrelated paragraphs.
        const offset = position.sourceKind === 'pdf' ? (exactIndex === undefined ? 0 : Math.max(0, Math.min(1, position.segmentOffset ?? 0))) : position.offset;
        virtualizer.scrollToIndex(index, { align: 'start' });
        cancelAnimationFrame(frame);
        const settle = (remaining: number) => {
          frame = requestAnimationFrame(() => {
            const scroll = scrollRef.current;
            const row = scroll?.querySelector<HTMLElement>(`[data-reflow-virtual-item][data-index="${index}"]`);
            if (scroll && row) {
              const viewport = scroll.getBoundingClientRect(), rect = row.getBoundingClientRect();
              const scale = scroll.offsetWidth > 0 ? viewport.width / scroll.offsetWidth : 1;
              if (rect.height > 0 && scale > 0) {
                const delta = (rect.top - viewport.top + offset * rect.height) / scale;
                virtualizer.scrollToOffset(Math.max(0, scroll.scrollTop + delta));
                scroll.scrollLeft = position.left;
              }
            }
            // Bounded correction for asynchronous virtual-row measurements.
            if (remaining > 1) settle(remaining - 1);
          });
        };
        settle(3);
      },
      navigate: target => {
        cancelResize();
        cancel();
        const index = target.segmentUid ? groupIndex.get(target.segmentUid)
          : groups.findIndex(group => group.body.page_idx === target.pageIdx);
        if (index === undefined || index < 0) return false;
        virtualizer.scrollToIndex(index, { align: target.segmentUid ? 'center' : 'start' });
        if (target.focus !== false) scrollRef.current?.focus({ preventScroll: true });
        const uid = target.segmentUid ?? groups[index].body.uid;
        setFlashUid(uid);
        if (listItemAddress(uid)) {
          const settle = (remaining: number) => {
            frame = requestAnimationFrame(() => {
              const scroll = scrollRef.current;
              const item = [...scroll?.querySelectorAll<HTMLElement>('[data-reflow-list-item]') ?? []]
                .find(element => element.dataset.reflowListItem === uid);
              if (scroll && item) {
                const viewport = scroll.getBoundingClientRect(), rect = item.getBoundingClientRect();
                const scale = scroll.offsetWidth > 0 ? viewport.width / scroll.offsetWidth : 1;
                if (scale > 0) virtualizer.scrollToOffset(Math.max(0, scroll.scrollTop + (rect.top - viewport.top - viewport.height / 2 + rect.height / 2) / scale));
              }
              if (remaining > 1) settle(remaining - 1);
            });
          };
          settle(3);
        } else if (target.segmentUid && groups[index]?.kind === 'visual' && scrollRef.current) {
          // Lazy crops change the height of the target and preceding virtual rows.
          // Wheel, pointer, key, history and subsequent navigation all call cancel().
          const scroll = scrollRef.current;
          const recenter = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
              const row = scroll.querySelector<HTMLElement>('[data-reflow-virtual-item][data-index="' + index + '"]');
              if (!row) return;
              const view = scroll.getBoundingClientRect(), bounds = row.getBoundingClientRect();
              const scale = view.width / scroll.offsetWidth;
              const delta = bounds.top - view.top - Math.max(0, (view.height - bounds.height) / 2);
              if (scale > 0 && bounds.height && Math.abs(delta) > 1) virtualizer.scrollToOffset(Math.max(0, scroll.scrollTop + delta / scale));
            });
          };
          const surface = scroll.querySelector('[data-reflow-total-groups]');
          const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(recenter) : undefined;
          if (surface) observer?.observe(surface);
          scroll.addEventListener('load', recenter, true);
          const expiry = window.setTimeout(cancel, 1400);
          stopCentering = () => {
            clearTimeout(expiry);
            observer?.disconnect();
            scroll.removeEventListener('load', recenter, true);
          };
          recenter();
        }
        return true;
      }
    };
    const unregister = register?.(adapter, scrollRef.current);
    const stopObserving = scrollRef.current ? observeReadingWidth(scrollRef.current, adapter) : undefined;
    return () => { stopObserving?.(); cancel(); unregister?.(); };
  }, [groupIndex, groups, register, scrollRef, virtualizer]);
  return { flashUid, linkedTarget: navigation?.linkedTarget, remember: navigation?.remember, navigate: navigation?.navigate, beginUserNavigation: navigation?.beginUserNavigation,
    hasRetainedPosition: navigation?.hasRetainedPosition,
    isJumpHandled: navigation?.isJumpHandled, markJumpHandled: navigation?.markJumpHandled };
}

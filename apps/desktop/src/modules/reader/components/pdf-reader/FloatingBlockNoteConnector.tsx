import { useCallback, useId, useLayoutEffect, useState, type RefObject } from 'react';
import { blockNoteConnector } from './blockNoteConnector';

export function FloatingBlockNoteConnector({ panelRef, segmentUid, open, layoutKey }: {
  panelRef: RefObject<HTMLDivElement | null>; segmentUid?: string; open: boolean; layoutKey: string;
}) {
  const marker = `note-arrow-${useId().replace(/:/g, '')}`;
  const [path, setPath] = useState<string | null>(null);
  const measure = useCallback(() => {
    const panel = panelRef.current, host = panel?.parentElement;
    if (!open || !segmentUid || !panel || !host) { setPath(null); return; }
    const origin = host.getBoundingClientRect();
    const source = Array.from(host.querySelectorAll<HTMLElement>('[data-segment-uid], [data-source-segment-uid], [id^="reflow-segment-"]'))
      .filter(el => el.dataset.segmentUid === segmentUid || el.dataset.sourceSegmentUid === segmentUid || el.id === `reflow-segment-${segmentUid}`)
      .map(el => el.getBoundingClientRect())
      .find(rect => rect.width > 0 && rect.height > 0 && rect.bottom > origin.top && rect.top < origin.bottom && rect.right > origin.left && rect.left < origin.right);
    if (!source) { setPath(null); return; }
    // Clip the target to the reader viewport so arrows never terminate off-screen.
    const target = { left: Math.max(source.left, origin.left) - origin.left, right: Math.min(source.right, origin.right) - origin.left,
      top: Math.max(source.top, origin.top) - origin.top, bottom: Math.min(source.bottom, origin.bottom) - origin.top };
    const rect = panel.getBoundingClientRect();
    setPath(blockNoteConnector({ left: rect.left - origin.left, right: rect.right - origin.left,
      top: rect.top - origin.top, bottom: rect.bottom - origin.top }, target)?.path ?? null);
  }, [open, panelRef, segmentUid]);
  useLayoutEffect(measure, [measure, layoutKey]);
  useLayoutEffect(() => {
    const host = panelRef.current?.parentElement;
    if (!host || !open || !segmentUid) return;
    let frame: number | null = null;
    const schedule = () => { if (frame === null) frame = requestAnimationFrame(() => { frame = null; measure(); }); };
    const resize = new ResizeObserver(schedule);
    resize.observe(host);
    if (panelRef.current) resize.observe(panelRef.current);
    const mutation = new MutationObserver(schedule);
    mutation.observe(host, { childList: true, subtree: true });
    host.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    return () => { resize.disconnect(); mutation.disconnect(); host.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule); if (frame !== null) cancelAnimationFrame(frame); };
  }, [measure, open, panelRef, segmentUid]);
  return open && path ? <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-[54] size-full overflow-hidden" data-block-note-connector>
    <defs><marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="var(--primary)" strokeWidth="1.5"/></marker></defs>
    <path d={path} fill="none" stroke="var(--primary)" strokeWidth="1.5" opacity="0.8" markerEnd={`url(#${marker})`}/>
  </svg> : null;
}

import { recordSource } from './recordStack';
import { useCallback, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { blockNoteConnector } from './blockNoteConnector';

type Measure = (origin?: DOMRect) => void;
type ConnectorGroup = { add: (panel: HTMLElement, measure: Measure) => () => void };
const groups = new WeakMap<HTMLElement, ConnectorGroup>();

// The paper and cards scroll together. Only geometry changes need a new path.
function connectorGroup(host: HTMLElement): ConnectorGroup {
  const existing = groups.get(host);
  if (existing) return existing;
  const panels = new Map<HTMLElement, Measure>();
  const dirty = new Set<HTMLElement>();
  let frame: number | null = null;
  let all = false;
  const schedule = () => {
    if (frame !== null) return;
    frame = requestAnimationFrame(now => {
      frame = null;
      const origin = host.getBoundingClientRect();
      for (const [panel, measure] of panels) if (all || dirty.has(panel)) measure(origin);
      dirty.clear();
      all = false;
      if (now < Number(host.dataset.motionUntil)) refresh();
    });
  };
  const refresh = () => { all = true; schedule(); };
  const resize = new ResizeObserver(entries => {
    for (const { target } of entries) {
      if (target === host) all = true;
      else dirty.add(target as HTMLElement);
    }
    schedule();
  });
  resize.observe(host);
  const anchors = '[data-segment-uid],[data-source-segment-uid]';
  const containsAnchor = (node: Node) => node instanceof Element &&
    (node.matches(anchors) || Boolean(node.firstElementChild && node.querySelector(anchors)));
  const mutation = new MutationObserver(records => {
    for (const record of records) {
      if (Array.prototype.some.call(record.addedNodes, containsAnchor) ||
          Array.prototype.some.call(record.removedNodes, containsAnchor)) {
        refresh();
        return;
      }
    }
  });
  mutation.observe(host, { childList: true, subtree: true });
  host.addEventListener('record-layout', refresh);
  host.addEventListener('record-layout-end', refresh);
  window.addEventListener('resize', refresh);
  const group: ConnectorGroup = {
    add(panel, measure) {
      panels.set(panel, measure);
      resize.observe(panel);
      const settled = (event: AnimationEvent) => {
        if (event.target === panel) { dirty.add(panel); schedule(); }
      };
      panel.addEventListener('animationend', settled);
      if (performance.now() < Number(host.dataset.motionUntil)) refresh();
      return () => {
        panel.removeEventListener('animationend', settled);
        panels.delete(panel);
        dirty.delete(panel);
        resize.unobserve?.(panel);
        if (panels.size) return;
        host.removeEventListener('record-layout', refresh);
        host.removeEventListener('record-layout-end', refresh);
        window.removeEventListener('resize', refresh);
        resize.disconnect();
        mutation.disconnect();
        if (frame !== null) cancelAnimationFrame(frame);
        groups.delete(host);
      };
    },
  };
  groups.set(host, group);
  return group;
}

export function FloatingBlockNoteConnector({ panelRef, segmentUid, open, closing = false, layoutKey, onAnchor }: {
  onAnchor?: (top: number, center: number) => void;
  panelRef: RefObject<HTMLDivElement | null>; segmentUid?: string; open: boolean; closing?: boolean; layoutKey: string;
}) {
  const marker = `note-arrow-${useId().replace(/:/g, '')}`;
  const [line, setLine] = useState<ReturnType<typeof blockNoteConnector>>(null);
  const target = useRef<{ uid: string; node: HTMLElement } | null>(null);
  const measure = useCallback((sharedOrigin?: DOMRect) => {
    const panel = panelRef.current, host = panel?.parentElement;
    if (!open || !segmentUid || !panel || !host) { setLine(null); return; }
    const origin = sharedOrigin ?? host.getBoundingClientRect();
    if (!origin.width || !origin.height) { setLine(null); return; }
    const cached = target.current;
    const node = cached?.uid === segmentUid && host.contains(cached.node) ? cached.node : recordSource(host, segmentUid);
    if (node) target.current = { uid: segmentUid, node };
    const source = node?.getBoundingClientRect();
    if (source && (!source.width || !source.height || source.bottom <= origin.top || source.top >= origin.bottom ||
        source.right <= origin.left || source.left >= origin.right)) { setLine(null); return; }
    if (!source) { setLine(null); return; }
    // DOMRect is in viewport pixels. The overlay is in the reader's local CSS pixels.
    const sx = host.clientWidth / origin.width, sy = host.clientHeight / origin.height;
    const local = (rect: DOMRect) => ({
      left: (Math.max(rect.left, origin.left) - origin.left) * sx,
      right: (Math.min(rect.right, origin.right) - origin.left) * sx,
      top: (Math.max(rect.top, origin.top) - origin.top) * sy,
      bottom: (Math.min(rect.bottom, origin.bottom) - origin.top) * sy
    });
    const block = local(source);
    // Share the connector's measurement with the stack. Never lock in an
    // intermediate transform from the opening/closing animation.
    if (!closing && !(performance.now() < Number(host.dataset.motionUntil))) {
      onAnchor?.(block.top, (block.top + block.bottom) / 2);
    }
    const next = blockNoteConnector(local(panel.getBoundingClientRect()), block);
    if (!next && closing) return;
    setLine(prev => prev?.path === next?.path && prev?.bar === next?.bar ? prev : next);
  }, [closing, open, panelRef, segmentUid, onAnchor]);
  useLayoutEffect(measure, [measure, layoutKey]);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const host = panel?.parentElement;
    if (!host || !panel || !open || !segmentUid) return;
    return connectorGroup(host).add(panel, measure);
  }, [measure, open, panelRef, segmentUid]);
  // When paper initially overlaps the card, join the running animation once a gap opens.
  const svg = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!svg.current || !panel?.getAnimations) return;
    const motion = panel.getAnimations().find(a => 'animationName' in a &&
      a.animationName === (closing ? 'record-hide' : 'record-show'));
    if (motion?.startTime != null) {
      for (const animation of svg.current.getAnimations({ subtree: true })) animation.startTime = motion.startTime;
    } else if (!motion && !closing) {
      for (const animation of svg.current.getAnimations({ subtree: true })) animation.finish();
    }
  }, [Boolean(line), closing, panelRef]);
  return open && line ? <svg ref={svg} aria-hidden="true" className="pointer-events-none absolute inset-0 z-[54] size-full overflow-hidden text-primary"
    data-block-note-connector data-connector-closing={closing || undefined} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <marker id={marker} markerUnits="userSpaceOnUse" viewBox="0 0 14 14" refX="11" refY="7" markerWidth="14" markerHeight="14" orient="auto">
        <path data-record-head pathLength="1" d="M 4.5 3 L 11 7 L 4.5 11" strokeWidth="1.75" />
      </marker>
    </defs>
    <path data-record-curve pathLength="1" d={line.path} strokeWidth="1.5" markerEnd={`url(#${marker})`} />
    {line.bar && <path data-block-note-stop d={line.bar} strokeWidth="2" />}
  </svg> : null;
}

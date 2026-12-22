import { useLayoutEffect, useRef, type ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { HOVER_SURFACE_CLASS } from './hover-interactions';
import { ViewportOverlay } from './viewport-overlay';

export type PreviewAnchor = { x: number; right?: number; top: number; bottom: number };
const MARGIN = 12;
const GAP = 8;
// The PDF drag grip and record button sit immediately outside the block.
const BLOCK_SIDE_GAP = 36 + GAP;

type Rect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
export type PreviewArea = { bounds: Rect; avoid: Rect[] };

/** Keep the interactive surface in its own reading pane, clear of the block and controls. */
export function placeBlockPreview(anchor: PreviewAnchor & { right: number }, size: { width: number; height: number },
  viewport: { width: number; height: number }, area?: PreviewArea | null) {
  const left = Math.max(0, area?.bounds.left ?? 0) + MARGIN;
  const right = Math.min(viewport.width, area?.bounds.right ?? viewport.width) - MARGIN;
  const top = Math.max(0, area?.bounds.top ?? 0) + MARGIN;
  const bottom = Math.min(viewport.height, area?.bounds.bottom ?? viewport.height) - MARGIN;
  const width = Math.min(size.width, right - left);
  const minWidth = Math.min(240, width);
  const minHeight = Math.min(80, size.height);
  const pane = { left, right, top, bottom };
  const spaces = [
    { ...pane, side: 'below', top: Math.max(top, anchor.bottom + GAP, anchor.top + BLOCK_SIDE_GAP) },
    { ...pane, side: 'above', bottom: Math.min(bottom, anchor.top - GAP) },
    { ...pane, side: 'right', left: Math.max(left, anchor.right + BLOCK_SIDE_GAP) },
    { ...pane, side: 'left', right: Math.min(right, anchor.x - BLOCK_SIDE_GAP) },
  ];
  const fits = (r: Rect) => r.right > r.left && r.bottom > r.top &&
    r.right - r.left >= minWidth && r.bottom - r.top >= minHeight;
  const score = (r: Rect) => {
    // Prefer keeping the pointer path short over jumping past another row of controls.
    const distance = Math.max(0, anchor.x - r.right, r.left - anchor.right, anchor.top - r.bottom, r.top - anchor.bottom);
    const visibleArea = Math.min(width, r.right - r.left) * Math.min(size.height, r.bottom - r.top);
    return visibleArea / (1 + distance / Math.max(1, size.height));
  };
  const best = (a: Rect, b: Rect) => score(b) - score(a);
  // Keep just one free rectangle per side so adding many notes never multiplies the search.
  let free = spaces.filter(fits);
  for (const obstacle of area?.avoid ?? []) {
    free = free.flatMap(r => {
      if (obstacle.right + GAP <= r.left || obstacle.left - GAP >= r.right ||
          obstacle.bottom + GAP <= r.top || obstacle.top - GAP >= r.bottom) return [r];
      return [
        { ...r, left: obstacle.right + GAP },
        { ...r, right: obstacle.left - GAP },
        { ...r, top: obstacle.bottom + GAP },
        { ...r, bottom: obstacle.top - GAP },
      ].filter(fits).sort(best).slice(0, 1);
    });
  }
  const space = free.sort(best)[0];
  if (!space) return null;
  const shownWidth = Math.min(width, space.right - space.left);
  const maxHeight = space.bottom - space.top;
  const shownHeight = Math.min(size.height, maxHeight);
  return {
    side: space.side, width: shownWidth, maxHeight, minTop: space.top, bottom: space.bottom,
    left: space.side === 'left' ? space.right - shownWidth : space.side === 'right' ? space.left
      : clamp(anchor.x, space.left, space.right - shownWidth),
    top: space.side === 'above' ? space.bottom - shownHeight
      : space.side === 'below' ? space.top : clamp(anchor.top, space.top, space.bottom - shownHeight),
  };
}

export function placePointerPreview(anchor: PreviewAnchor, size: { width: number; height: number }, viewport: { width: number; height: number }) {
  const rightSpace = viewport.width - MARGIN - anchor.x - GAP;
  const leftSpace = anchor.x - GAP - MARGIN;
  const belowSpace = viewport.height - MARGIN - anchor.bottom - GAP;
  const aboveSpace = anchor.top - GAP - MARGIN;
  return {
    left: clamp(rightSpace >= size.width || rightSpace >= leftSpace ? anchor.x + GAP : anchor.x - GAP - size.width,
      MARGIN, viewport.width - size.width - MARGIN),
    top: clamp(belowSpace >= size.height || belowSpace >= aboveSpace ? anchor.bottom + GAP : anchor.top - GAP - size.height,
      MARGIN, viewport.height - size.height - MARGIN),
  };
}

function clamp(value: number, min: number, max: number) { return Math.max(min, Math.min(value, max)); }

/** The fixed viewport owns positioning; the surface owns scrolling only when interactive.
 * Coordinates arrive in client pixels. The containing block converts CSS UI zoom once.
 * Pointer movement updates only this DOM node, never a whole PDF/reflow document.
 */
export function PointerPreview({
  anchor, width, maxHeight, interactive = false, getScrollFallback, getBlockArea, onMoveReady, inert, className, children, ...props
}: Omit<ComponentProps<'div'>, 'style'> & {
  anchor: PreviewAnchor;
  width: number;
  maxHeight?: number;
  interactive?: boolean;
  inert?: boolean;
  getScrollFallback?: () => HTMLElement | null;
  getBlockArea?: () => PreviewArea | null;
  onMoveReady?: (move: (anchor: PreviewAnchor) => void) => void;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef(anchor);
  const widthRef = useRef(width);
  widthRef.current = width;
  const maxHeightRef = useRef(maxHeight);
  maxHeightRef.current = maxHeight;
  const blockAreaRef = useRef(getBlockArea);
  blockAreaRef.current = getBlockArea;
  const repositionRef = useRef(() => {});

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const surface = surfaceRef.current;
    if (!viewport || !surface) return;
    let frame: number | null = null;
    const place = () => {
      const rect = viewport.getBoundingClientRect();
      const scale = viewport.clientWidth && rect.width ? rect.width / viewport.clientWidth : 1;
      const bounds = { width: viewport.clientWidth || window.innerWidth, height: viewport.clientHeight || window.innerHeight };
      const nextWidth = Math.min(widthRef.current, Math.max(0, bounds.width - MARGIN * 2));
      surface.hidden = false;
      surface.style.width = `${nextWidth}px`;
      surface.style.maxHeight = `${Math.max(0, Math.min(maxHeightRef.current ?? Infinity, bounds.height - MARGIN * 2))}px`;
      const physical = anchorRef.current;
      const logical = { x: (physical.x - rect.left) / scale, top: (physical.top - rect.top) / scale, bottom: (physical.bottom - rect.top) / scale };
      if (physical.right !== undefined) {
        const anchor = { ...logical, right: (physical.right - rect.left) / scale };
        const area = blockAreaRef.current?.();
        const convert = (r: Rect) => ({
          left: (r.left - rect.left) / scale, right: (r.right - rect.left) / scale,
          top: (r.top - rect.top) / scale, bottom: (r.bottom - rect.top) / scale,
        });
        const space = placeBlockPreview(anchor, { width: nextWidth, height: surface.getBoundingClientRect().height / scale },
          bounds, area && { bounds: convert(area.bounds), avoid: area.avoid.map(convert) });
        // A block filling the viewport has no safe hover surface. Its explicit
        // context menu remains available; never cover its text with a hit target.
        if (!space) { surface.hidden = true; return; }
        surface.style.width = `${space.width}px`;
        surface.style.maxHeight = `${Math.min(space.maxHeight, maxHeightRef.current ?? Infinity)}px`;
        const height = surface.getBoundingClientRect().height / scale;
        surface.style.left = `${space.left}px`;
        surface.style.top = `${space.side === 'above' ? space.bottom - height
          : space.side === 'below' ? space.top : clamp(anchor.top, space.minTop, space.bottom - height)}px`;
        return;
      }
      const position = placePointerPreview(logical, { width: nextWidth, height: surface.getBoundingClientRect().height / scale }, bounds);
      surface.style.left = `${position.left}px`;
      surface.style.top = `${position.top}px`;
    };
    const schedule = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => { frame = null; place(); });
    };
    repositionRef.current = place;
    onMoveReady?.((next) => { anchorRef.current = next; schedule(); });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    observer?.observe(viewport);
    observer?.observe(surface);
    place();
    return () => {
      observer?.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
      onMoveReady?.(() => {});
      repositionRef.current = () => {};
    };
  }, [onMoveReady]);

  useLayoutEffect(() => { anchorRef.current = anchor; repositionRef.current(); }, [anchor, width, maxHeight]);
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!interactive || !surface) return;
    const scrollPreview = (event: WheelEvent) => {
      if (event.defaultPrevented || !event.cancelable || event.ctrlKey || event.metaKey || event.shiftKey
        || Math.abs(event.deltaX) > Math.abs(event.deltaY) || !event.deltaY) return;
      const scrollOwner = surface.scrollHeight > surface.clientHeight ? surface : getScrollFallback?.();
      if (!scrollOwner) return;
      const limit = scrollOwner.scrollHeight - scrollOwner.clientHeight;
      if (limit <= 0) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scrollOwner.clientHeight : 1;
      // This portal owns vertical scrolling while the pointer is inside the card.
      event.preventDefault();
      event.stopPropagation();
      scrollOwner.scrollTop = clamp(scrollOwner.scrollTop + event.deltaY * unit, 0, limit);
    };
    surface.addEventListener('wheel', scrollPreview, { passive: false });
    return () => surface.removeEventListener('wheel', scrollPreview);
  }, [getScrollFallback, interactive]);
  useLayoutEffect(() => {
    surfaceRef.current?.toggleAttribute('inert', Boolean(inert));
  }, [inert]);
  if (typeof document === 'undefined') return null;
  return createPortal(<ViewportOverlay enabled layer="reader-preview" ref={viewportRef} interactive={interactive}>
    <div {...props} ref={surfaceRef} data-slot="pointer-preview" data-hover-surface="true"
      className={cn(HOVER_SURFACE_CLASS, 'absolute min-w-0 text-sm leading-5',
        interactive ? 'overflow-y-auto overscroll-contain' : 'overflow-hidden', className)}>{children}</div>
  </ViewportOverlay>, document.body);
}

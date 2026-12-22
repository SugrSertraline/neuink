import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

type Point = { x: number; y: number };
type Size = { width: number; height: number };
// Both panes use the same zoom frame, with hit targets confined to the painted pixels.
export function fitImageFrame(frame: Size, ratio: number | undefined): Size {
  if (!ratio || !Number.isFinite(ratio)) return frame;
  return { width: Math.min(frame.width, frame.height * ratio), height: Math.min(frame.height, frame.width / ratio) };
}

type View = { zoom: number | null; offset: Point };
type Drag = { id: number; start: Point; origin: Point; element: HTMLImageElement; moved: boolean };
const centered = (): View => ({ zoom: null, offset: { x: 0, y: 0 } });

function boundedOffset(offset: Point, scale: number, natural: Size, available: Size): Point {
  // Even a fitted image can be moved. Leave a grabbable portion on screen.
  const limit = (image: number, viewport: number) =>
    (image + viewport) / 2 - Math.min(96, image / 2, viewport / 2);
  const x = limit(natural.width * scale, available.width);
  const y = limit(natural.height * scale, available.height);
  return { x: Math.max(-x, Math.min(x, offset.x)), y: Math.max(-y, Math.min(y, offset.y)) };
}

/** Coordinates stay in canvas CSS pixels, including when the app uses CSS zoom. */
function localPoint(element: HTMLElement, clientX: number, clientY: number): Point {
  const rect = element.getBoundingClientRect();
  return { x: (clientX - rect.left) * element.clientWidth / (rect.width || 1),
    y: (clientY - rect.top) * element.clientHeight / (rect.height || 1) };
}

export function useImageViewport(natural: Size, columns: 1 | 2 = 1) {
  const [viewport, setViewportElement] = useState<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const setViewport = useCallback((element: HTMLDivElement | null) => {
    viewportRef.current = element;
    setViewportElement(element);
  }, []);
  const [available, setAvailable] = useState({ width: 0, height: 0, fitWidth: 0, fitHeight: 0 });
  const [view, setView] = useState<View>(centered);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<Drag | null>(null);
  const ready = natural.width > 0 && natural.height > 0 && available.width > 0 && available.height > 0;
  const fitted = ready ? Math.min(1.25, available.fitWidth / natural.width, available.fitHeight / natural.height) : 1;
  const minScale = Math.min(0.1, fitted);
  const scale = view.zoom ?? fitted;
  const offset = boundedOffset(view.offset, scale, natural, available);

  const endDrag = useCallback((cancel: boolean, update = true) => {
    const active = drag.current;
    if (!active) return false;
    drag.current = null;
    if (update) {
      setDragging(false);
      if (cancel) setView(value => ({ ...value, offset: active.origin }));
    }
    if (active.element.hasPointerCapture?.(active.id)) active.element.releasePointerCapture(active.id);
    return true;
  }, []);

  useEffect(() => {
    if (!viewport) return;
    const measure = () => {
      endDrag(true);
      const width = viewport.clientWidth / columns, height = viewport.clientHeight;
      const style = getComputedStyle(viewport);
      const fitWidth = Math.max(1, width - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
      const fitHeight = Math.max(1, height - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0));
      setAvailable({ width, height, fitWidth, fitHeight });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [viewport, endDrag, columns]);

  useEffect(() => {
    const cancel = () => { endDrag(true); };
    window.addEventListener('blur', cancel);
    return () => { window.removeEventListener('blur', cancel); endDrag(false, false); };
  }, [endDrag]);

  const fit = () => { endDrag(false); setView(centered()); };
  const original = () => { endDrag(false); setView({ zoom: 1, offset: { x: 0, y: 0 } }); };
  const zoomBy = useCallback((factor: number) => {
    if (!ready) return;
    endDrag(false);
    setView(previous => {
      const before = previous.zoom ?? fitted;
      const next = Math.max(minScale, Math.min(4, before * factor));
      const position = boundedOffset(previous.offset, before, natural, available);
      // The canvas center remains anchored even after explicitly panning to a detail.
      const ratio = next / before;
      return { zoom: next, offset: boundedOffset({ x: position.x * ratio, y: position.y * ratio }, next, natural, available) };
    });
  }, [ready, fitted, minScale, natural, available, endDrag]);

  useEffect(() => {
    if (!viewport) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? available.height : 1);
      if (delta) zoomBy(Math.exp(-Math.max(-240, Math.min(240, delta)) * 0.002));
    };
    // React's delegated wheel listener can be passive; the canvas must not scroll the reader.
    viewport.addEventListener('wheel', wheel, { passive: false });
    return () => viewport.removeEventListener('wheel', wheel);
  }, [viewport, available.height, zoomBy]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.isPrimary === false || !ready || drag.current || !(event.target instanceof HTMLImageElement)) return;
    event.preventDefault();
    // Capture on the image itself: releasing over the backdrop must not dismiss it.
    event.currentTarget.focus({ preventScroll: true });
    event.target.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, start: localPoint(event.currentTarget, event.clientX, event.clientY),
      origin: offset, element: event.target, moved: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (!active || event.pointerId !== active.id) return;
    const point = localPoint(event.currentTarget, event.clientX, event.clientY);
    const dx = point.x - active.start.x;
    const dy = point.y - active.start.y;
    if (!active.moved && Math.hypot(dx, dy) < 4) return;
    active.moved = true;
    setDragging(true);
    setView(previous => ({ ...previous, offset: boundedOffset({ x: active.origin.x + dx, y: active.origin.y + dy }, scale, natural, available) }));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '+' || event.key === '=') zoomBy(1.25);
    else if (event.key === '-' || event.key === '_') zoomBy(1 / 1.25);
    else if (event.key === '0' || event.key === 'Home') fit();
    else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      endDrag(false);
      const step = event.shiftKey ? 120 : 40;
      setView(previous => ({ ...previous, offset: boundedOffset({
        x: offset.x + (event.key === 'ArrowLeft' ? step : event.key === 'ArrowRight' ? -step : 0),
        y: offset.y + (event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0)
      }, scale, natural, available) }));
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return { setViewport, focus: () => viewportRef.current?.focus({ preventScroll: true }), scale, minScale, offset, dragging, fit, original, zoomBy, endDrag,
    frame: { width: available.fitWidth * scale / fitted, height: available.fitHeight * scale / fitted },
    handlers: { onPointerDown, onPointerMove, onKeyDown,
      onPointerUp: (event: PointerEvent) => { if (drag.current?.id === event.pointerId) endDrag(false); },
      onPointerCancel: (event: PointerEvent) => { if (drag.current?.id === event.pointerId) endDrag(true); },
      onLostPointerCapture: (event: PointerEvent) => { if (drag.current?.id === event.pointerId) endDrag(true); }
    } };
}

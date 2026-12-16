import { trackCard, recordSource } from './recordStack';
import { FloatingBlockNoteConnector } from './FloatingBlockNoteConnector';
import { GripVertical, RotateCcw, X } from "lucide-react";
import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { RECORD_EDGE_GAP as EDGE_GAP } from './readerConstants';
import { recordGuides, visibleRecordRects, type RecordGuides, type RecordRect as Frame } from './recordAlignment';

const PANEL_LAYOUT_VERSION = 2;
const DEFAULT_FRAME = { width: 640, height: 680 };
const MAX_FRAME = { width: 960, height: 900 };
const MIN_FRAME = { width: 260, height: 220 };

type Bounds = { width: number; height: number };
type StoredFrame = {
  height: number;
  leftRatio: number;
  topRatio: number;
  version: number;
  width: number;
};

function moveOrigin(stage: HTMLElement, frame: Frame, floating: boolean, stackTop: number | null) {
  const rect = stage.getBoundingClientRect();
  const sx = rect.width ? stage.clientWidth / rect.width : 1;
  const sy = rect.height ? stage.clientHeight / rect.height : 1;

  return { rect, sx, sy, origin: { ...frame, top: floating ? frame.top : stackTop ?? frame.top } };
}

export function FloatingSegmentPanel({
  children,
  closing = false,
  previewOrigin,
  onClose,
  open,
  storageKey,
  sourceSegmentUid,
  resetVersion = 0, compact = false, compactWidth = 280, preferredSide, onSideChange, onResetSide, layoutVersion,
  label = "片段笔记与批注面板",
}: {
  closing?: boolean;
  previewOrigin?: { x: number; y: number };
  children: ReactNode;
  onClose: () => void;
  open: boolean;
  storageKey: string;
  sourceSegmentUid?: string;
  resetVersion?: number;
  compact?: boolean;
  compactWidth?: number;
  preferredSide?: 'left' | 'right';
  onSideChange?: (side: 'left' | 'right') => void;
  onResetSide?: () => void;
  layoutVersion?: number;
  label?: string;
}) {
  const [stackTop, setStackTop] = useState<number | null>(null);
  const [floating, setFloating] = useState(false);
  const [guides, setGuides] = useState<RecordGuides | null>(null);
  const interactionCleanupRef = useRef<(() => void) | null>(null);
  const previousReset = useRef(resetVersion);
  useLayoutEffect(() => {
    if (closing || !open || previousReset.current !== resetVersion) interactionCleanupRef.current?.();
    if (previousReset.current === resetVersion) return;
    previousReset.current = resetVersion;
    anchor.current = null;
    setFloating(false);
    panelRef.current?.removeAttribute('data-record-front');
  }, [resetVersion, closing, open]);
  const [target, setTarget] = useState<{ top: number; center: number } | null>(null);
  const followSource = useCallback((top: number, center: number) => {
    setTarget(last => last && Math.abs(last.top - top) < 0.25 && Math.abs(last.center - center) < 0.25
      ? last : { top, center });
  }, []);
  const anchor = useRef<{ uid: string; top: number } | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  // A staged card can cover its own source in a narrow pane. Keep the second click on the PDF.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!previewOrigin || !panel || !open) return;
    panel.inert = true;
    const enable = () => {
      panel.inert = false;
      window.removeEventListener('pointermove', onMove, true);
    };
    const onMove = (event: PointerEvent) => {
      if (Math.hypot(event.clientX - previewOrigin.x, event.clientY - previewOrigin.y) > 8) enable();
    };
    window.addEventListener('pointermove', onMove, true);
    return enable;
  }, [previewOrigin, open, Boolean(frame)]);
  const frameRef = useRef<Frame | null>(null);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  // A card may overlap text freely. Share the side only after it clears the center,
  // keeping pixel coordinates local to this view's paper width and scale.
  const rememberSide = useCallback((next: Frame) => {
    if (!compact || !bounds || !onSideChange) return;
    if (next.left >= bounds.width / 2 && preferredSide !== 'right') onSideChange('right');
    if (next.left + next.width <= bounds.width / 2 && preferredSide !== 'left') onSideChange('left');
  }, [bounds, compact, preferredSide, onSideChange]);

  const updateFrame = useCallback((next: Frame) => {
    frameRef.current = next;
    setFrame(next);
  }, []);

  const persistFrame = useCallback(
    (next: Frame) => {
      if (!bounds || typeof window === "undefined") {
        return;
      }

      const maxLeft = Math.max(0, bounds.width - next.width - EDGE_GAP * 2);
      const maxTop = Math.max(0, bounds.height - next.height - EDGE_GAP * 2);
      const stored: StoredFrame = {
        height: next.height,
        leftRatio: maxLeft === 0 ? 0 : (next.left - EDGE_GAP) / maxLeft,
        topRatio: maxTop === 0 ? 0 : (next.top - EDGE_GAP) / maxTop,
        version: PANEL_LAYOUT_VERSION,
        width: next.width,
      };
      window.localStorage.setItem(storageKey, JSON.stringify(stored));
    },
    [bounds, storageKey],
  );

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const container = panel?.parentElement;
    if (!container) {
      return;
    }

    const syncBounds = () => {
      if (!container.clientWidth || !container.clientHeight) return;
      const nextBounds = {
        height: container.clientHeight,
        width: container.clientWidth,
      };
      setBounds(nextBounds);
      const current = frameRef.current;
      const width = compactWidth;
      const nextFrame = current
        ? clampFrame(compact ? { ...current, width } : current, nextBounds, compact ? panel.offsetHeight : undefined)
        : compact ? clampFrame({ left: preferredSide === 'left' ? EDGE_GAP : nextBounds.width - width - EDGE_GAP, top: 8, width, height: 460 }, nextBounds, 0) : frameFromStorage(storageKey, nextBounds);
      updateFrame(nextFrame);
    };

    syncBounds();
    const observer = new ResizeObserver(syncBounds);
    observer.observe(container);
    return () => observer.disconnect();
  }, [storageKey, compact, compactWidth, preferredSide, updateFrame]);

  // Book mode keeps free movement after choosing the starting edge.
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const host = panelRef.current?.parentElement;
    if (compact || !frame || !host || !preferredSide) return;
    const left = preferredSide === 'left' ? EDGE_GAP : Math.max(EDGE_GAP, host.clientWidth - frame.width - EDGE_GAP);
    updateFrame({ ...frame, left });
  }, [compact, preferredSide, sourceSegmentUid, updateFrame]);

  useLayoutEffect(
    () => () => {
      interactionCleanupRef.current?.();
      interactionCleanupRef.current = null;
    },
    [],
  );


  useLayoutEffect(() => {
    const element = panelRef.current;
    const host = element?.parentElement;
    if (floating || !element || !host || !frame || !sourceSegmentUid || !open) return;
    return trackCard(host, { element, side: preferredSide ?? 'right', top: target?.top ?? frame.top,
      center: target?.center, place: setStackTop });
  }, [floating, frame?.top, preferredSide, sourceSegmentUid, open, target, bounds?.height]);

  // The panel lives in document coordinates, so scrolling moves paper and note together.
  useLayoutEffect(() => {
    if (floating || !compact || !sourceSegmentUid || !open) return;
    const host = panelRef.current?.parentElement;
    if (!host) return;
    let placed = false;
    const place = () => {
      if (placed) return;
      const source = recordSource(host, sourceSegmentUid);
      if (!source || !frameRef.current) return;
      const origin = host.getBoundingClientRect(), rect = source.getBoundingClientRect();
      if (!rect.width || !rect.height || !origin.width || !origin.height) return;
      const top = (rect.top - origin.top) * host.clientHeight / origin.height;
      let left = preferredSide === 'left' ? EDGE_GAP : host.clientWidth - compactWidth - EDGE_GAP;
      if (preferredSide) {
        // Capture final paper coordinates before PdfLayoutAnchor starts its transform.
        followSource(top, top + rect.height * host.clientHeight / origin.height / 2);
      } else {
        const page = source.closest('[data-pdf-page-index]')?.getBoundingClientRect();
        if (page) {
          const sx = host.clientWidth / origin.width;
          left = rect.left + rect.right < page.left + page.right
            ? (page.left - origin.left) * sx - compactWidth - 12 : (page.right - origin.left) * sx + 12;
        }
      }
      placed = true;
      anchor.current = { uid: sourceSegmentUid, top };
      updateFrame(clampFrame({ ...frameRef.current, width: compactWidth, left, top },
        { width: host.clientWidth, height: host.clientHeight }, panelRef.current?.offsetHeight));
    };
    place();
    // The shared connector observer handles late mounting and resize for docked cards.
    if (preferredSide) return;
    const observer = placed ? null : new MutationObserver(place);
    observer?.observe(host, { childList: true, subtree: true });
    const settle = () => {
      placed = false;
      place();
    };
    host.addEventListener('record-layout-end', settle);
    return () => { observer?.disconnect(); host.removeEventListener('record-layout-end', settle); };
  }, [floating, compact, compactWidth, sourceSegmentUid, open, updateFrame, preferredSide, layoutVersion, resetVersion, followSource]);

  const resetFrame = useCallback(() => {
    if (!bounds) {
      return;
    }
    setFloating(false);
    onResetSide?.();
    const next = compact ? clampFrame({ width: compactWidth, height: 460, left: preferredSide === 'left' ? EDGE_GAP : bounds.width - compactWidth - EDGE_GAP, top: anchor.current?.top ?? frameRef.current?.top ?? 8 }, bounds, panelRef.current?.offsetHeight ?? 0) : defaultFrame(bounds);
    if (floating) anchor.current = null;
    if (!compact && preferredSide === 'left') next.left = EDGE_GAP;
    updateFrame(next);
    if (!compact) persistFrame(next);
  }, [bounds, compact, compactWidth, preferredSide, persistFrame, updateFrame, onResetSide, floating]);

  const startMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const panel = panelRef.current;
      const host = panel?.parentElement;
      if (event.button !== 0 || !bounds || !frameRef.current || !panel || !host || closing || !open) {
        return;
      }

      event.preventDefault();
      interactionCleanupRef.current?.();
      const initial = frameRef.current;
      const { rect, sx, sy, origin } = moveOrigin(host, initial, floating, stackTop);
      const peers = Array.from(host.querySelectorAll<HTMLElement>(':scope > .app-floating-segment-panel'))
        .filter(other => other !== panel);
      const viewport = host.closest('[data-reader-scroll]') ?? host;
      let targets: Frame[] | null = null;
      const invalidate = () => { targets = null; };
      const sizes = new ResizeObserver(invalidate);
      let alignment: RecordGuides = {};
      const startX = event.clientX;
      const startY = event.clientY;
      const pointerId = event.pointerId;
      const handle = event.currentTarget;
      const previousCursor = document.body.style.cursor;
      const previousUserSelect = document.body.style.userSelect;
      let active = false;
      let frameId: number | null = null;
      let pending: PointerEvent | null = null;
      const handleMove = (pointerEvent: PointerEvent) => {
        if (pointerEvent.pointerId !== pointerId) {
          return;
        }
        if (!active) {
          if (Math.hypot(pointerEvent.clientX - startX, pointerEvent.clientY - startY) < 4) {
            return;
          }
          active = true;
          if (!floating) {
            updateFrame(origin);
            setFloating(true);
          }
          peers.forEach(peer => sizes.observe(peer));
          viewport.addEventListener('scroll', invalidate, true);
          host.addEventListener('animationend', invalidate);
          document.body.classList.add("is-segment-panel-interacting");
          document.body.style.cursor = "move";
          document.body.style.userSelect = "none";
        }
        pointerEvent.preventDefault();
        pending = pointerEvent;
        if (frameId === null) frameId = requestAnimationFrame(flushMove);
      };
      const flushMove = () => {
        frameId = null;
        const pointerEvent = pending;
        pending = null;
        if (!pointerEvent) return;
        const stage = host.getBoundingClientRect();
        const height = panel.getBoundingClientRect().height * sy || panel.offsetHeight || origin.height;
        const next = clampFrame({
          ...origin,
          left: origin.left + (pointerEvent.clientX - startX + rect.left - stage.left) * sx,
          top: origin.top + (pointerEvent.clientY - startY + rect.top - stage.top) * sy,
        }, bounds, height);
        targets ??= visibleRecordRects(peers, stage, viewport === host ? stage : viewport.getBoundingClientRect(), sx, sy);
        alignment = recordGuides({ ...next, height }, targets, bounds, sx, sy);
        setGuides(alignment);
        updateFrame(next);
      };
      const cleanup = () => {
        sizes.disconnect();
        viewport.removeEventListener('scroll', invalidate, true);
        host.removeEventListener('animationend', invalidate);
        if (frameId !== null) cancelAnimationFrame(frameId);
        frameId = null;
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", handlePointerUp);
        window.removeEventListener("pointercancel", handlePointerCancel);
        window.removeEventListener("keydown", handleKeyDown);
        window.removeEventListener("blur", handleWindowBlur);
        document.body.classList.remove("is-segment-panel-interacting");
        document.body.style.cursor = previousCursor;
        document.body.style.userSelect = previousUserSelect;
        try {
          if (handle.hasPointerCapture(pointerId)) {
            handle.releasePointerCapture(pointerId);
          }
        } catch {
          // Capture may already be gone when the panel closes.
        }
      };
      const finish = (commit: boolean, finishedPointerId?: number) => {
        if (finishedPointerId !== undefined && finishedPointerId !== pointerId) {
          return;
        }
        interactionCleanupRef.current = null;
        cleanup();
        if (!active) return;
        if (!commit) {
          setGuides(null);
          setFloating(floating);
          updateFrame(initial);
          return;
        }
        // Pointer-up can precede the next paint. Keep the final sample on commit only.
        if (pending) flushMove();
        const current = frameRef.current ?? origin;
        const next = { ...current, left: alignment.x?.offset ?? current.left, top: alignment.y?.offset ?? current.top };
        setGuides(null);
        updateFrame(next);
        rememberSide(next);
        if (!compact) persistFrame(next);
      };
      const handlePointerUp = (pointerEvent: PointerEvent) => finish(true, pointerEvent.pointerId);
      const handlePointerCancel = (pointerEvent: PointerEvent) => finish(false, pointerEvent.pointerId);
      const handleKeyDown = (keyboardEvent: KeyboardEvent) => {
        if (keyboardEvent.key === "Escape") {
          keyboardEvent.preventDefault();
          finish(false);
        }
      };
      const handleWindowBlur = () => finish(false);

      capturePointer(handle, pointerId);
      window.addEventListener("pointermove", handleMove);
      window.addEventListener("pointerup", handlePointerUp);
      window.addEventListener("pointercancel", handlePointerCancel);
      window.addEventListener("keydown", handleKeyDown);
      window.addEventListener("blur", handleWindowBlur);
      interactionCleanupRef.current = () => finish(false);
    },
    [bounds, persistFrame, updateFrame, compact, floating, stackTop, closing, open, rememberSide],
  );

  const startResize = useCallback(
    (
      event: ReactPointerEvent<HTMLElement>,
      corner: "bottom-left" | "bottom-right",
    ) => {
      if (event.button !== 0 || !bounds || !frameRef.current) {
        return;
      }

      event.preventDefault();
      interactionCleanupRef.current?.();
      const origin = frameRef.current;
      const startX = event.clientX;
      const startY = event.clientY;
      const pointerId = event.pointerId;
      const handle = event.currentTarget;
      const anchorX = corner === "bottom-left" ? origin.left + origin.width : origin.left;
      const anchorTop = origin.top;
      const previousCursor = document.body.style.cursor;
      const previousUserSelect = document.body.style.userSelect;
      let active = false;
      const handleMove = (pointerEvent: PointerEvent) => {
        if (pointerEvent.pointerId !== pointerId) {
          return;
        }
        if (!active) {
          if (Math.hypot(pointerEvent.clientX - startX, pointerEvent.clientY - startY) < 4) {
            return;
          }
          active = true;
          document.body.classList.add("is-segment-panel-interacting");
          document.body.style.cursor = corner === "bottom-left" ? "nesw-resize" : "nwse-resize";
          document.body.style.userSelect = "none";
        }
        pointerEvent.preventDefault();
        updateFrame(
          corner === "bottom-left"
            ? resizeFrameFromBottomLeft(
                origin,
                bounds,
                anchorX,
                anchorTop,
                pointerEvent.clientX - startX,
                pointerEvent.clientY - startY,
              )
            : resizeFrameFromBottomRight(
                origin,
                bounds,
                anchorX,
                anchorTop,
                pointerEvent.clientX - startX,
                pointerEvent.clientY - startY,
              ),
        );
      };
      const cleanup = () => {
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", handlePointerUp);
        window.removeEventListener("pointercancel", handlePointerCancel);
        window.removeEventListener("keydown", handleKeyDown);
        window.removeEventListener("blur", handleWindowBlur);
        document.body.classList.remove("is-segment-panel-interacting");
        document.body.style.cursor = previousCursor;
        document.body.style.userSelect = previousUserSelect;
        try {
          if (handle.hasPointerCapture(pointerId)) {
            handle.releasePointerCapture(pointerId);
          }
        } catch {
          // Capture may already be gone when the panel closes.
        }
      };
      const finish = (commit: boolean, finishedPointerId?: number) => {
        if (finishedPointerId !== undefined && finishedPointerId !== pointerId) {
          return;
        }
        interactionCleanupRef.current = null;
        cleanup();
        if (!active || !commit) {
          updateFrame(origin);
          return;
        }
        const next = clampFrame(frameRef.current ?? origin, bounds);
        updateFrame(next);
        persistFrame(next);
      };
      const handlePointerUp = (pointerEvent: PointerEvent) => finish(true, pointerEvent.pointerId);
      const handlePointerCancel = (pointerEvent: PointerEvent) => finish(false, pointerEvent.pointerId);
      const handleKeyDown = (keyboardEvent: KeyboardEvent) => {
        if (keyboardEvent.key === "Escape") {
          keyboardEvent.preventDefault();
          finish(false);
        }
      };
      const handleWindowBlur = () => finish(false);

      capturePointer(handle, pointerId);
      window.addEventListener("pointermove", handleMove);
      window.addEventListener("pointerup", handlePointerUp);
      window.addEventListener("pointercancel", handlePointerCancel);
      window.addEventListener("keydown", handleKeyDown);
      window.addEventListener("blur", handleWindowBlur);
      interactionCleanupRef.current = () => {
        cleanup();
        updateFrame(origin);
      };
    },
    [bounds, persistFrame, updateFrame],
  );

  if (!frame) {
    return <div aria-hidden="true" className="app-floating-segment-panel is-initializing" ref={panelRef} />;
  }

  // Let the browser dock against the live edge. ResizeObserver's previous width
  // can place a right card over its source for one frame during a wheel zoom.
  const docked = !floating && onSideChange && bounds;
  const horizontal = docked ? { [preferredSide ?? 'left']: EDGE_GAP } : { left: frame.left };
  return (
    <>
    <div
      aria-hidden={!open || closing}
      onPointerDownCapture={event => {
        const card = event.currentTarget;
        const host = card.parentElement;
        if (!compact || !host) return;
        host.querySelector('[data-record-front]')?.removeAttribute('data-record-front');
        card.dataset.recordFront = '';
      }}
      data-record-side={preferredSide ?? 'right'}
      data-record-floating={floating || undefined}
      data-record-moving={guides ? '' : undefined}
      onPointerDown={event => {
        const target = event.target;
        if (!(target instanceof Element) || !target.closest('[data-record-drag]') || target.closest('button, a, input, textarea, [contenteditable]')) return;
        startMove(event);
      }}
      data-record-closing={closing || undefined}
      data-block-note-compact={compact || undefined}
      data-record-actions-below={(floating ? frame.top : stackTop ?? frame.top) < (frame.width < 215 ? 58 : 34) || undefined}
      aria-label={label}
      className={cn("app-floating-segment-panel", !open && "is-hidden")}
      ref={panelRef}
      role="dialog"
      onKeyDown={event => {
        if (!compact || event.key !== 'Escape' || event.defaultPrevented || interactionCleanupRef.current) return;
        event.stopPropagation();
        onClose();
      }}
      style={{
        height: frame.height,
        maxHeight: frame.height,
        ...horizontal,
        top: floating ? frame.top : stackTop ?? frame.top,
        width: frame.width,
      }}
    >
      <div className="app-floating-segment-panel-controls" onPointerDown={startMove}
        tabIndex={0} aria-label="移动笔记面板，方向键调整位置"
        onKeyDown={event => {
          if (event.target !== event.currentTarget || !bounds || !frameRef.current || interactionCleanupRef.current) return;
          const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
          if (!delta) return;
          event.preventDefault(); event.stopPropagation();
          const panel = panelRef.current;
          const stage = panel?.parentElement;
          if (!panel || !stage) return;

          const step = event.shiftKey ? 20 : 4;
          const { origin: start } = moveOrigin(stage, frameRef.current, floating, stackTop);
          const next = clampFrame({ ...start, left: start.left + delta[0] * step, top: start.top + delta[1] * step },
            bounds, panel.offsetHeight);
          setFloating(true);
          rememberSide(next);
          if (!compact) persistFrame(next);
          updateFrame(next);
        }}>
        <GripVertical aria-hidden="true" size={14} className="record-grip text-muted-foreground" />
        <Button
          className="app-floating-segment-panel-reset"
          size="icon-xs"
          title="重置位置和大小"
          type="button"
          variant="ghost"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={resetFrame}
        >
          <RotateCcw size={13} aria-hidden="true" />
        </Button>
        <span className="app-floating-segment-panel-drag-hint" aria-hidden="true">
          {label} · 拖动移动
        </span>
        <Button
          className="app-floating-segment-panel-close"
          size="icon-xs"
          title="关闭面板"
          type="button"
          variant="ghost"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClose}
        >
          <X size={14} aria-hidden="true" />
        </Button>
      </div>
      <div className="app-floating-segment-panel-content">{children}</div>
      {!onSideChange && <>
      <span
        aria-label="调整面板大小"
        className="app-floating-segment-panel-resize-handle app-floating-segment-panel-resize-handle-left"
        title="拖动左下角调整面板大小"
        onPointerDown={(event) => startResize(event, "bottom-left")}
      >
        <span aria-hidden="true" />
      </span>
      <span
        aria-label="调整面板大小"
        className="app-floating-segment-panel-resize-handle app-floating-segment-panel-resize-handle-right"
        title="拖动右下角调整面板大小"
        onPointerDown={(event) => startResize(event, "bottom-right")}
      >
        <span aria-hidden="true" />
      </span>
      </>}
    </div>
    {guides?.x && <span aria-hidden="true" data-record-guide="x"
      style={{ left: guides.x.position, top: guides.x.start, height: guides.x.length }} />}
    {guides?.y && <span aria-hidden="true" data-record-guide="y"
      style={{ left: guides.y.start, top: guides.y.position, width: guides.y.length }} />}
    {/* The connector measures the preceding card ref in its first layout effect. */}
    <FloatingBlockNoteConnector onAnchor={compact && preferredSide && !floating ? followSource : undefined} panelRef={panelRef} segmentUid={sourceSegmentUid} open={open} closing={closing} layoutKey={`${layoutVersion}:${resetVersion}:${stackTop}:${preferredSide}:${bounds?.width}:${frame.left}:${frame.top}:${frame.width}:${frame.height}`} />
    </>
  );
}

function resizeFrameFromBottomRight(
  origin: Frame,
  bounds: Bounds,
  anchorLeft: number,
  anchorTop: number,
  deltaX: number,
  deltaY: number,
): Frame {
  const maxWidth = Math.max(1, Math.min(MAX_FRAME.width, bounds.width - anchorLeft - EDGE_GAP));
  const minWidth = Math.min(MIN_FRAME.width, maxWidth);
  const width = clamp(origin.width + deltaX, minWidth, maxWidth);
  const maxHeight = Math.max(1, Math.min(MAX_FRAME.height, bounds.height - anchorTop - EDGE_GAP));
  const minHeight = Math.min(MIN_FRAME.height, maxHeight);
  const height = clamp(origin.height + deltaY, minHeight, maxHeight);

  return {
    height,
    left: anchorLeft,
    top: anchorTop,
    width,
  };
}

function clampFrame(frame: Frame, bounds: Bounds, renderedHeight?: number): Frame {
  const maxWidth = Math.max(1, Math.min(MAX_FRAME.width, bounds.width - EDGE_GAP * 2));
  const maxHeight = Math.max(1, Math.min(MAX_FRAME.height, bounds.height - EDGE_GAP * 2));
  // Compact cards take their width from the reader.
  const width = clamp(frame.width, renderedHeight === undefined ? Math.min(MIN_FRAME.width, maxWidth) : 1, maxWidth);
  const height = clamp(frame.height, Math.min(MIN_FRAME.height, maxHeight), maxHeight);
  return {
    height,
    left: clamp(frame.left, EDGE_GAP, Math.max(EDGE_GAP, bounds.width - width - EDGE_GAP)),
    top: clamp(frame.top, EDGE_GAP, Math.max(EDGE_GAP, bounds.height - (renderedHeight || height) - EDGE_GAP)),
    width,
  };
}

function resizeFrameFromBottomLeft(
  origin: Frame,
  bounds: Bounds,
  anchorRight: number,
  anchorTop: number,
  deltaX: number,
  deltaY: number,
): Frame {
  const maxWidth = Math.max(1, Math.min(MAX_FRAME.width, anchorRight - EDGE_GAP));
  const minWidth = Math.min(MIN_FRAME.width, maxWidth);
  const width = clamp(origin.width - deltaX, minWidth, maxWidth);
  const maxHeight = Math.max(1, Math.min(MAX_FRAME.height, bounds.height - anchorTop - EDGE_GAP));
  const minHeight = Math.min(MIN_FRAME.height, maxHeight);
  const height = clamp(origin.height + deltaY, minHeight, maxHeight);

  return {
    height,
    left: anchorRight - width,
    top: anchorTop,
    width,
  };
}

function defaultFrame(bounds: Bounds): Frame {
  const base = clampFrame({ ...DEFAULT_FRAME, left: EDGE_GAP, top: EDGE_GAP }, bounds);
  return {
    ...base,
    left: Math.max(EDGE_GAP, bounds.width - base.width - EDGE_GAP),
    top: Math.max(EDGE_GAP, bounds.height - base.height - EDGE_GAP),
  };
}

function frameFromStorage(storageKey: string, bounds: Bounds): Frame {
  if (typeof window === "undefined") {
    return defaultFrame(bounds);
  }

  try {
    const value = window.localStorage.getItem(storageKey);
    if (!value) {
      return defaultFrame(bounds);
    }
    const stored = JSON.parse(value) as Partial<StoredFrame>;
    if (
      !Number.isFinite(stored.width) ||
      !Number.isFinite(stored.height) ||
      !Number.isFinite(stored.leftRatio) ||
      !Number.isFinite(stored.topRatio) ||
      stored.version !== PANEL_LAYOUT_VERSION
    ) {
      return defaultFrame(bounds);
    }
    const base = clampFrame(
      { height: stored.height!, left: EDGE_GAP, top: EDGE_GAP, width: stored.width! },
      bounds,
    );
    return clampFrame(
      {
        ...base,
        left:
          EDGE_GAP +
          clamp(stored.leftRatio!, 0, 1) * Math.max(0, bounds.width - base.width - EDGE_GAP * 2),
        top:
          EDGE_GAP +
          clamp(stored.topRatio!, 0, 1) * Math.max(0, bounds.height - base.height - EDGE_GAP * 2),
      },
      bounds,
    );
  } catch {
    return defaultFrame(bounds);
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function capturePointer(element: HTMLElement, pointerId: number) {
  try {
    element.setPointerCapture?.(pointerId);
  } catch {
    // Window listeners remain the fallback when pointer capture is unavailable.
  }
}

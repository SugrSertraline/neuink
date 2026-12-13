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
const SNAP_DISTANCE = 20;
const PANEL_LAYOUT_VERSION = 2;
const DEFAULT_FRAME = { width: 640, height: 680 };
const MAX_FRAME = { width: 960, height: 900 };
const MIN_FRAME = { width: 260, height: 220 };

type Bounds = { width: number; height: number };
type Frame = { left: number; top: number; width: number; height: number };
type StoredFrame = {
  height: number;
  leftRatio: number;
  topRatio: number;
  version: number;
  width: number;
};

export function FloatingSegmentPanel({
  children,
  onClose,
  open,
  storageKey,
  sourceSegmentUid,
  compact = false, compactWidth = 280, preferredSide, onSideChange, onResetSide, layoutVersion,
  label = "片段笔记与批注面板",
}: {
  children: ReactNode;
  onClose: () => void;
  open: boolean;
  storageKey: string;
  sourceSegmentUid?: string;
  compact?: boolean;
  compactWidth?: number;
  preferredSide?: 'left' | 'right';
  onSideChange?: (side: 'left' | 'right') => void;
  onResetSide?: () => void;
  layoutVersion?: number;
  label?: string;
}) {
  const anchor = useRef<{ uid: string; top: number } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<Frame | null>(null);
  const interactionCleanupRef = useRef<(() => void) | null>(null);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);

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
    const container = panelRef.current?.parentElement;
    if (!container) {
      return;
    }

    const syncBounds = () => {
      const nextBounds = {
        height: container.clientHeight,
        width: container.clientWidth,
      };
      setBounds(nextBounds);
      const current = frameRef.current;
      const nextFrame = current
        ? clampFrame(current, nextBounds)
        : compact ? clampFrame({ left: preferredSide === 'left' ? EDGE_GAP : nextBounds.width - compactWidth - 12, top: 8, width: compactWidth, height: 460 }, nextBounds) : frameFromStorage(storageKey, nextBounds);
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


  // The panel lives in document coordinates, so scrolling moves paper and note together.
  useLayoutEffect(() => {
    if (!compact || !sourceSegmentUid || !open) return;
    const host = panelRef.current?.parentElement;
    if (!host) return;
    let placed = false;
    const place = () => {
      if (placed) return;
      const source = Array.from(host.querySelectorAll<HTMLElement>('[data-segment-uid], [data-source-segment-uid]'))
        .find(el => el.dataset.segmentUid === sourceSegmentUid || el.dataset.sourceSegmentUid === sourceSegmentUid);
      if (!source || !frameRef.current) return;
      const paper = source.closest('[data-pdf-page-index]');
      const origin = host.getBoundingClientRect(), rect = source.getBoundingClientRect();
      const page = paper?.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      placed = true;
      const previous = anchor.current;
      const offset = onSideChange && previous?.uid === sourceSegmentUid ? frameRef.current.top - previous.top : 0;
      anchor.current = { uid: sourceSegmentUid, top: rect.top - origin.top };
      updateFrame(clampFrame({ ...frameRef.current, width: compactWidth,
        left: preferredSide === 'left' ? EDGE_GAP : page ? ((!preferredSide && (rect.left + rect.right) / 2 < (page.left + page.right) / 2)
          ? page.left - origin.left - compactWidth - 12 : page.right - origin.left + 12) : host.clientWidth - compactWidth - 12,
        top: rect.top - origin.top + offset }, { width: host.clientWidth, height: host.clientHeight }));
    };
    place();
    if (placed) return;
    const observer = new MutationObserver(place);
    observer.observe(host, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [compact, compactWidth, sourceSegmentUid, open, updateFrame, preferredSide, layoutVersion, onSideChange]);

  const resetFrame = useCallback(() => {
    if (!bounds) {
      return;
    }
    onResetSide?.();
    const next = compact ? clampFrame({ width: compactWidth, height: 460, left: preferredSide === 'left' ? EDGE_GAP : bounds.width - compactWidth - 12, top: anchor.current?.top ?? frameRef.current?.top ?? 8 }, bounds) : defaultFrame(bounds);
    if (!compact && preferredSide === 'left') next.left = EDGE_GAP;
    updateFrame(next);
    persistFrame(next);
  }, [bounds, compact, compactWidth, preferredSide, persistFrame, updateFrame, onResetSide]);

  const startMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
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
      const host = panelRef.current?.parentElement;
      const midpoint = (host?.getBoundingClientRect().left ?? 0) + bounds.width / 2;
      let side = preferredSide;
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
          document.body.style.cursor = "move";
          document.body.style.userSelect = "none";
        }
        pointerEvent.preventDefault();
        if (onSideChange) {
          const nextSide = pointerEvent.clientX < midpoint ? 'left' : 'right';
          if (nextSide !== side) {
            side = nextSide;
            onSideChange(side);
          }
        }
        updateFrame(
          clampFrame(
            {
              ...origin,
              left: onSideChange ? (side === 'left' ? EDGE_GAP : bounds.width - origin.width - EDGE_GAP)
                : origin.left + pointerEvent.clientX - startX,
              top: origin.top + pointerEvent.clientY - startY,
            },
            bounds,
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
          if (onSideChange && preferredSide) onSideChange(preferredSide);
          updateFrame(origin);
          return;
        }
        const next = onSideChange ? frameRef.current ?? origin : snapFrame(frameRef.current ?? origin, bounds);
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
    [bounds, persistFrame, updateFrame, onSideChange, preferredSide],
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

  return (
    <>
    <div
      aria-hidden={!open}
      data-block-note-compact={compact || undefined}
      data-record-actions-below={frame.top < 34 || undefined}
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
        left: onSideChange && bounds
          ? (preferredSide === 'right' ? bounds.width - frame.width - EDGE_GAP : EDGE_GAP)
          : frame.left,
        top: frame.top,
        width: frame.width,
      }}
    >
      <div className="app-floating-segment-panel-controls" onPointerDown={startMove}
        tabIndex={0} aria-label="移动笔记面板，方向键调整位置"
        onKeyDown={event => {
          if (event.target !== event.currentTarget || !bounds || !frameRef.current) return;
          const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
          if (!delta) return;
          event.preventDefault(); event.stopPropagation();
          if (onSideChange && delta[0]) {
            onSideChange(delta[0] < 0 ? 'left' : 'right');
            return;
          }
          const step = event.shiftKey ? 20 : 4;
          const next = clampFrame({ ...frameRef.current, left: frameRef.current.left + delta[0] * step,
            top: frameRef.current.top + delta[1] * step }, bounds);
          updateFrame(next); persistFrame(next);
        }}>
        {onSideChange && <GripVertical aria-hidden="true" size={14} className="record-grip text-muted-foreground" />}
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
    {/* The connector measures the preceding card ref in its first layout effect. */}
    <FloatingBlockNoteConnector panelRef={panelRef} segmentUid={sourceSegmentUid} open={open} layoutKey={`${preferredSide}:${bounds?.width}:${frame.left}:${frame.top}:${frame.width}:${frame.height}`} />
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

function clampFrame(frame: Frame, bounds: Bounds): Frame {
  const maxWidth = Math.max(1, Math.min(MAX_FRAME.width, bounds.width - EDGE_GAP * 2));
  const maxHeight = Math.max(1, Math.min(MAX_FRAME.height, bounds.height - EDGE_GAP * 2));
  const width = clamp(frame.width, Math.min(MIN_FRAME.width, maxWidth), maxWidth);
  const height = clamp(frame.height, Math.min(MIN_FRAME.height, maxHeight), maxHeight);
  return {
    height,
    left: clamp(frame.left, EDGE_GAP, Math.max(EDGE_GAP, bounds.width - width - EDGE_GAP)),
    top: clamp(frame.top, EDGE_GAP, Math.max(EDGE_GAP, bounds.height - height - EDGE_GAP)),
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

function snapFrame(frame: Frame, bounds: Bounds): Frame {
  const next = clampFrame(frame, bounds);
  const right = bounds.width - next.width - EDGE_GAP;
  const bottom = bounds.height - next.height - EDGE_GAP;
  return {
    ...next,
    left: Math.abs(next.left - EDGE_GAP) <= SNAP_DISTANCE ? EDGE_GAP : Math.abs(next.left - right) <= SNAP_DISTANCE ? right : next.left,
    top: Math.abs(next.top - EDGE_GAP) <= SNAP_DISTANCE ? EDGE_GAP : Math.abs(next.top - bottom) <= SNAP_DISTANCE ? bottom : next.top,
  };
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

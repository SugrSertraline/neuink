import type { Editor } from '@tiptap/core';
import type { PreviewAnchor } from '@/components/ui/pointer-preview';
import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';

import {
  findBlockByVerticalPosition,
  findDirectChildBlock,
  getBlockVisualRect,
  reorderTopLevelBlocks,
  resolveDropTargetFromLayout
} from './markdownNoteEditorSupport';

const DRAG_HANDLE_SIZE = 24;
const DRAG_HOVER_GUTTER = 44;
const DRAG_ACTIVATION_DISTANCE = 5;
const DRAG_AUTO_SCROLL_EDGE = 48;
const DRAG_AUTO_SCROLL_MAX_SPEED = 18;

export type MarkdownBlockDragHandle = {
  height: number;
  highlightTop: number;
  index: number;
  left: number;
  top: number;
  width: number;
};

export type MarkdownBlockDragState = {
  anchor: PreviewAnchor;
  image: string | null;
  label: string;
  dropAllowed: boolean;
  lineTop: number;
  sourceIndex: number;
  targetIndex: number;
};

type DragGesture = {
  active: boolean;
  handle: HTMLElement;
  layout: Array<{ bottom: number; top: number }>;
  pointerId: number;
  sourceIndex: number;
  startX: number;
  startY: number;
};

function layoutScale(scroll: HTMLElement, rect: DOMRect) {
  return scroll.offsetWidth ? rect.width / scroll.offsetWidth || 1 : 1;
}

export function useMarkdownBlockDrag({
  canEdit,
  editor,
  loadFailed,
  scrollRef
}: {
  canEdit: boolean;
  editor: Editor | null;
  loadFailed: boolean;
  scrollRef: { current: HTMLDivElement | null };
}) {
  const [dragHandle, setDragHandle] = useState<MarkdownBlockDragHandle | null>(null);
  const [dragState, setDragState] = useState<MarkdownBlockDragState | null>(null);
  const previewMove = useRef<((anchor: PreviewAnchor) => void) | null>(null);
  const onPreviewReady = useCallback((move: (anchor: PreviewAnchor) => void) => { previewMove.current = move; }, []);
  const dragRootRef = useRef<HTMLElement | null>(null);
  const dragStateRef = useRef<MarkdownBlockDragState | null>(null);
  const dragGestureRef = useRef<DragGesture | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const dragAutoScrollFrameRef = useRef<number | null>(null);
  const lastDragPointerXRef = useRef<number | null>(null);
  const lastDragPointerYRef = useRef<number | null>(null);

  const updateDragHandleFromPointer = (
    clientX: number,
    clientY: number,
    target?: EventTarget | null
  ) => {
    if (!canEdit || loadFailed) {
      setDragHandle(null);
      return;
    }
    const scrollElement = scrollRef.current;
    const root = scrollElement?.querySelector('.tiptap');
    if (!(scrollElement instanceof HTMLDivElement) || !(root instanceof HTMLElement)) {
      setDragHandle(null);
      return;
    }
    if (target instanceof HTMLElement && target.closest('[data-block-drag-handle="true"]')) {
      return;
    }
    const rootRect = root.getBoundingClientRect();
    const withinHorizontalBand =
      clientX >= rootRect.left - DRAG_HOVER_GUTTER && clientX <= rootRect.right;
    if (!withinHorizontalBand) {
      setDragHandle(null);
      return;
    }
    const block = findDirectChildBlock(target ?? null, root) ?? findBlockByVerticalPosition(root, clientY);
    if (!block) {
      setDragHandle(null);
      return;
    }
    const scrollRect = scrollElement.getBoundingClientRect();
    const blockRect = block.element.getBoundingClientRect();
    const visualRect = getBlockVisualRect(block.element);
    const scale = layoutScale(scrollElement, scrollRect);
    const next = {
      height: visualRect.height / scale,
      highlightTop: (visualRect.top - scrollRect.top) / scale + scrollElement.scrollTop,
      index: block.index,
      left: (visualRect.left - scrollRect.left) / scale,
      top: (blockRect.top - scrollRect.top + blockRect.height / 2) / scale + scrollElement.scrollTop - DRAG_HANDLE_SIZE / 2,
      width: visualRect.width / scale
    };
    setDragHandle(previous => previous && previous.index === next.index && previous.top === next.top &&
      previous.left === next.left && previous.width === next.width && previous.height === next.height &&
      previous.highlightTop === next.highlightTop ? previous : next);
  };

  const handleEditorMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    if (!dragState) {
      updateDragHandleFromPointer(event.clientX, event.clientY, event.target);
    }
  };

  const handleEditorMouseLeave = () => {
    if (!dragState) {
      setDragHandle(null);
    }
  };

  const handleEditorScroll = () => {
    if (!dragState) {
      setDragHandle(null);
    }
  };

  const stopDragAutoScroll = () => {
    if (dragAutoScrollFrameRef.current !== null) {
      window.cancelAnimationFrame(dragAutoScrollFrameRef.current);
      dragAutoScrollFrameRef.current = null;
    }
  };

  const resetBlockDrag = () => {
    stopDragAutoScroll();
    dragStateRef.current = null;
    dragGestureRef.current = null;
    lastDragPointerXRef.current = null;
    lastDragPointerYRef.current = null;
    setDragState(null);
    setDragHandle(null);
    dragRootRef.current = null;
  };

  const updateDragStateFromPointer = (clientX: number, clientY: number) => {
    const scrollElement = scrollRef.current;
    const root = dragRootRef.current;
    const gesture = dragGestureRef.current;
    if (
      !(scrollElement instanceof HTMLDivElement) ||
      !(root instanceof HTMLElement) ||
      !gesture?.active
    ) {
      return;
    }
    const scrollRect = scrollElement.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    const pointerY = (clientY - scrollRect.top) / layoutScale(scrollElement, scrollRect) + scrollElement.scrollTop;
    const dropAllowed =
      clientX >= rootRect.left - DRAG_HOVER_GUTTER &&
      clientX <= rootRect.right &&
      clientY >= scrollRect.top &&
      clientY <= scrollRect.bottom;
    const dropTarget = dropAllowed
      ? resolveDropTargetFromLayout(gesture.layout, pointerY)
      : null;
    const current = dragStateRef.current;
    if (!current) return;
    const anchor = { x: clientX, top: clientY, bottom: clientY };
    previewMove.current?.(anchor);
    if (current.dropAllowed === dropAllowed && (!dropTarget || current.targetIndex === dropTarget.targetIndex)) return;
    const nextState = dropTarget
      ? { ...current, anchor, dropAllowed, lineTop: dropTarget.top, targetIndex: dropTarget.targetIndex }
      : { ...current, anchor, dropAllowed };
    dragStateRef.current = nextState;
    setDragState(nextState);
  };

  const scheduleDragAutoScroll = () => {
    if (dragAutoScrollFrameRef.current !== null) {
      return;
    }
    const tick = () => {
      dragAutoScrollFrameRef.current = null;
      const scrollElement = scrollRef.current;
      const gesture = dragGestureRef.current;
      const pointerX = lastDragPointerXRef.current;
      const pointerY = lastDragPointerYRef.current;
      if (
        !(scrollElement instanceof HTMLDivElement) ||
        !gesture?.active ||
        pointerX === null ||
        pointerY === null ||
        !dragStateRef.current?.dropAllowed
      ) {
        return;
      }
      const rect = scrollElement.getBoundingClientRect();
      const distanceFromTop = pointerY - rect.top;
      const distanceFromBottom = rect.bottom - pointerY;
      let speed = 0;
      if (distanceFromTop < DRAG_AUTO_SCROLL_EDGE) {
        speed =
          -DRAG_AUTO_SCROLL_MAX_SPEED *
          (1 - Math.max(0, distanceFromTop) / DRAG_AUTO_SCROLL_EDGE);
      } else if (distanceFromBottom < DRAG_AUTO_SCROLL_EDGE) {
        speed =
          DRAG_AUTO_SCROLL_MAX_SPEED *
          (1 - Math.max(0, distanceFromBottom) / DRAG_AUTO_SCROLL_EDGE);
      }
      if (speed === 0) {
        return;
      }
      const previousScrollTop = scrollElement.scrollTop;
      scrollElement.scrollTop += speed;
      if (scrollElement.scrollTop !== previousScrollTop) {
        updateDragStateFromPointer(pointerX, pointerY);
        dragAutoScrollFrameRef.current = window.requestAnimationFrame(tick);
      }
    };
    dragAutoScrollFrameRef.current = window.requestAnimationFrame(tick);
  };

  const startDrag = (event: PointerEvent<HTMLElement>, index: number, fromImage: boolean) => {
    const scrollElement = scrollRef.current;
    const root = scrollElement?.querySelector('.tiptap');
    if (
      event.button !== 0 || event.isPrimary === false ||
      !canEdit ||
      loadFailed ||
      !editor?.isEditable ||
      editor.isDestroyed ||
      !(scrollElement instanceof HTMLDivElement) ||
      !(root instanceof HTMLElement)
    ) {
      return;
    }

    const original = editor.state.doc;
    const blockElement = root.children[index];
    if (!(blockElement instanceof HTMLElement) || !original.maybeChild(index)) return;
    if (fromImage && original.child(index).type.name !== 'image') return;
    event.preventDefault();
    event.stopPropagation();
    dragCleanupRef.current?.();
    dragRootRef.current = root;
    const gesture: DragGesture = {
      active: false,
      handle: event.currentTarget,
      layout: [],
      pointerId: event.pointerId,
      sourceIndex: index,
      startX: event.clientX,
      startY: event.clientY
    };
    dragGestureRef.current = gesture;
    lastDragPointerXRef.current = event.clientX;
    lastDragPointerYRef.current = event.clientY;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Window listeners remain the fallback when capture is unavailable.
    }
    const previousUserSelect = document.body.style.userSelect;
    const previousCursor = document.body.style.cursor;

    const handlePointerMove = (moveEvent: globalThis.PointerEvent) => {
      const currentGesture = dragGestureRef.current;
      if (!currentGesture || moveEvent.pointerId !== currentGesture.pointerId) {
        return;
      }
      lastDragPointerXRef.current = moveEvent.clientX;
      lastDragPointerYRef.current = moveEvent.clientY;
      if (!currentGesture.active) {
        const distance = Math.hypot(
          moveEvent.clientX - currentGesture.startX,
          moveEvent.clientY - currentGesture.startY
        );
        if (distance < DRAG_ACTIVATION_DISTANCE) {
          return;
        }
        currentGesture.active = true;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';
        // Avoid scanning every paragraph on a simple click. Never mutate the
        // editor DOM to preview a move, as it is watched by ProseMirror.
        const scrollRect = scrollElement.getBoundingClientRect();
        const scale = layoutScale(scrollElement, scrollRect);
        const localY = (value: number) => (value - scrollRect.top) / scale + scrollElement.scrollTop;
        currentGesture.layout = Array.from(root.children, child => {
          const rect = child.getBoundingClientRect();
          return { bottom: localY(rect.bottom), top: localY(rect.top) };
        });
        const image = original.child(index).type.name === 'image' ? blockElement.querySelector('img') : null;
        const nextState: MarkdownBlockDragState = {
          anchor: { x: moveEvent.clientX, top: moveEvent.clientY, bottom: moveEvent.clientY },
          image: image?.currentSrc || image?.src || null,
          label: image?.alt || blockElement.textContent?.trim().slice(0, 60) || '移动内容块',
          dropAllowed: true,
          lineTop: currentGesture.layout[index]?.top ?? 0,
          sourceIndex: index,
          targetIndex: index
        };
        dragStateRef.current = nextState;
        setDragState(nextState);
      }
      moveEvent.preventDefault();
      updateDragStateFromPointer(moveEvent.clientX, moveEvent.clientY);
      scheduleDragAutoScroll();
    };

    const cleanupListeners = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', handleWindowBlur);
      document.body.style.userSelect = previousUserSelect;
      document.body.style.cursor = previousCursor;
      try {
        if (gesture.handle.hasPointerCapture(gesture.pointerId)) {
          gesture.handle.releasePointerCapture(gesture.pointerId);
        }
      } catch {
        // The handle may already have lost capture during unmount.
      }
    };
    const finishDrag = (commit: boolean, pointerId?: number) => {
      const currentGesture = dragGestureRef.current;
      if (!currentGesture || (pointerId !== undefined && pointerId !== currentGesture.pointerId)) {
        return;
      }
      const currentDrag = dragStateRef.current;
      dragCleanupRef.current = null;
      cleanupListeners();
      if (commit && !editor.isDestroyed && editor.isEditable && editor.state.doc === original) {
        if (currentGesture.active && currentDrag?.dropAllowed) {
          reorderTopLevelBlocks(editor, currentDrag.sourceIndex, currentDrag.targetIndex);
        } else if (fromImage && !currentGesture.active) {
          editor.commands.setNodeSelection(original.resolve(0).posAtIndex(index));
          editor.view.focus();
        }
      }
      resetBlockDrag();
    };
    const handlePointerUp = (upEvent: globalThis.PointerEvent) => {
      if (upEvent.pointerId !== gesture.pointerId) return;
      if (gesture.active) updateDragStateFromPointer(upEvent.clientX, upEvent.clientY);
      finishDrag(true, upEvent.pointerId);
    };
    const handlePointerCancel = (cancelEvent: globalThis.PointerEvent) =>
      finishDrag(false, cancelEvent.pointerId);
    const handleKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') {
        keyEvent.preventDefault();
        finishDrag(false);
      }
    };
    const handleWindowBlur = () => finishDrag(false);

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('blur', handleWindowBlur);
    dragCleanupRef.current = () => {
      cleanupListeners();
      resetBlockDrag();
    };
  };

  const handleBlockPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (dragHandle) startDrag(event, dragHandle.index, false);
  };

  const handleImagePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.closest('[data-note-image]') ||
        event.pointerType === 'touch' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    const root = image.closest<HTMLElement>('.tiptap');
    const block = root && findDirectChildBlock(image, root);
    if (block) startDrag(event, block.index, true);
  };

  useEffect(
    () => () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    },
    [editor, canEdit, loadFailed]
  );

  return {
    dragHandle,
    dragState,
    handleBlockPointerDown,
    handleImagePointerDown,
    onPreviewReady,
    handleEditorMouseLeave,
    handleEditorMouseMove,
    handleEditorScroll
  };
}

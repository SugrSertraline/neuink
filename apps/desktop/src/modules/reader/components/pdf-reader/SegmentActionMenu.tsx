import { useExperimentPanel } from '../experiment/ExperimentPanel';
import { experimentMetrics } from '../experiment/experimentData';
import { useAnnotationDelete } from '@/modules/annotations/components/QuickAnnotationDelete';
import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { SegmentBookmarkButton } from '../SegmentBookmarks';
import { hasSegmentText } from '../../translation/translationEligibility';
import { SegmentMenuButton as MenuButton } from '../SegmentMenuButton';
import {
  TextSelect,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  ClipboardCopy,
  EyeOff,
  ImagePlus,
  Languages,
  Link2,
  MessageSquarePlus,
  PanelRightOpen,
  Pencil,
  Pin,
  StickyNote,
  Trash2,
  ZoomIn,
} from "lucide-react";

import type { SourceSegment } from "@/shared/types/domain";

import type { SourceBacklink } from "../../types";
import { segmentTypeLabel } from "./readerUtils";
import { ViewportOverlay } from '@/components/ui/viewport-overlay';
import { listItemAddress, listItemSegments } from '@/shared/lib/listItemSegments';
import { useReaderPins } from '../pins/ReaderPinsContext';
import { isVisualSegment } from './usePdfVisualDetail';

export function SegmentActionMenu({
  canAddSourceLink,
  canCopyContent,
  canCopySourceLink,
  canInsertSegmentImage = false,
  position,
  segment: initialSegment,
  annotationAtPoint,
  wholeListSegment: initialWholeListSegment,
  onAddAssistantContext,
  onAddSourceLink,
  onCopyContent,
  onCopySourceLink,
  onInsertSegmentImage,
  onTranslateSegment,
  translationActions,
  displayActions,
  onOpenSegmentAnnotation,
  onOpenSegmentNote,
  onOpenSegmentWorkspace,
  onOpenVisualDetail,
  onOpenVisualText,
  onHideSegment,
  sourceBacklinks,
  onOpenSourceBacklink,
  onClose,
}: {
  canAddSourceLink: boolean;
  canCopyContent: boolean;
  canCopySourceLink: boolean;
  canInsertSegmentImage?: boolean;
  position: { x: number; y: number };
  segment: SourceSegment;
  annotationAtPoint?: { annotation_id: string; content: string };
  wholeListSegment?: SourceSegment;
  sourceBacklinks: SourceBacklink[];
  onAddAssistantContext?: (segment: SourceSegment) => void;
  onAddSourceLink?: (segment: SourceSegment) => void;
  onCopyContent?: (segment: SourceSegment) => void;
  onCopySourceLink?: (segment: SourceSegment) => void;
  onInsertSegmentImage?: (segment: SourceSegment) => void;
  onTranslateSegment?: (segment: SourceSegment) => void;
  translationActions?: ReactNode;
  displayActions?: ReactNode;
  onOpenSegmentAnnotation: (segment: SourceSegment) => void;
  onOpenSegmentNote: (segment: SourceSegment) => void;
  onOpenSegmentWorkspace?: (segment: SourceSegment) => void;
  onOpenVisualText?: (segment: SourceSegment) => void;
  onOpenVisualDetail?: (segment: SourceSegment) => void;
  onHideSegment?: (segment: SourceSegment) => void;
  onOpenSourceBacklink: (backlink: SourceBacklink) => void;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const pins = useReaderPins();
  const remove = useAnnotationDelete();
  const [choice, setChoice] = useState<SourceSegment | null>(null);
  const [section, setSection] = useState<'actions' | 'display' | 'links'>('actions');
  const returnTo = useRef<'display' | 'links' | null>(null);
  const segment = choice ?? initialSegment;
  const openPanel = useExperimentPanel();
  const metrics = useMemo(() => openPanel ? experimentMetrics(segment) : [], [openPanel, segment]);
  const candidates = listItemSegments(initialSegment);
  const chooseItem = !choice && candidates.length > 1;
  const wholeListSegment = initialWholeListSegment ?? (choice && choice.uid !== initialSegment.uid ? initialSegment : undefined);
  const isListItem = Boolean(listItemAddress(segment.uid));
  const scopeLabel = isListItem ? '列表项' : segmentTypeLabel(segment.segment_type);
  const run = (action: (target: SourceSegment) => void, target = segment) => () => {
    onClose();
    action(target);
  };
  const showSection = (next: 'display' | 'links') => {
    returnTo.current = next;
    setSection(next);
  };
  const viewportRef = useRef<HTMLDivElement | null>(null);
  // Capture the reader trigger once. Opening a submenu replaces its focused row.
  useLayoutEffect(() => {
    const trigger = document.activeElement;
    const menu = menuRef.current;
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected && menu?.contains(document.activeElement)) {
        trigger.focus({ preventScroll: true });
      }
    };
  }, []);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const viewport = viewportRef.current;
    if (!menu || !viewport) return;
    const place = () => {
      const bounds = viewport.getBoundingClientRect();
      const scale = bounds.width / viewport.clientWidth || 1;
      menu.style.maxHeight = `${Math.max(0, viewport.clientHeight - 16)}px`;
      menu.style.maxWidth = `${Math.max(0, viewport.clientWidth - 16)}px`;
      menu.style.left = `${Math.max(8, Math.min((position.x - bounds.left) / scale, viewport.clientWidth - menu.offsetWidth - 8))}px`;
      menu.style.top = `${Math.max(8, Math.min((position.y - bounds.top) / scale, viewport.clientHeight - menu.offsetHeight - 8))}px`;
    };
    place();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    observer?.observe(menu);
    observer?.observe(viewport);
    menu.scrollTop = 0;
    const previousAction = section === 'actions' ? returnTo.current : null;
    const target = previousAction ? menu.querySelector<HTMLButtonElement>(`[data-section="${previousAction}"]`) : null;
    (target ?? menu.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: 'nearest' });
    if (section === 'actions') returnTo.current = null;
    return () => observer?.disconnect();
  }, [position.x, position.y, segment.uid, chooseItem, section]);
  useEffect(() => {
    setChoice(null);
    setSection('actions');
  }, [initialSegment.uid, position.x, position.y]);

  useEffect(() => {
    const closeOnOutsidePointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) {
        return;
      }
      onClose();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const close = (event: Event) => {
      if (event.type === 'scroll' && event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      onClose();
    };
    document.addEventListener("pointerdown", closeOnOutsidePointerDown);
    window.addEventListener("blur", close);
    window.addEventListener("keydown", closeOnEscape);
    window.addEventListener("scroll", close, true);

    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointerDown);
      window.removeEventListener("blur", close);
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("scroll", close, true);
    };
  }, [onClose]);

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <ViewportOverlay enabled ref={viewportRef}>
    <div
      ref={menuRef}
      role="menu"
      aria-label={`${scopeLabel}操作`}
      className="absolute z-[var(--z-menu)] w-60 overflow-y-auto overscroll-contain rounded-md border border-border bg-popover p-1 text-sm text-popover-foreground shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:duration-100"
      data-allow-context-menu="true"
      style={{
        left: `clamp(0.5rem, ${position.x}px, calc(100vw - 15rem))`,
        top: `clamp(0.5rem, ${position.y}px, calc(100vh - 16rem))`,
      }}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'ArrowRight' && event.target instanceof HTMLButtonElement && event.target.dataset.section) {
          event.preventDefault();
          event.target.click();
          return;
        }
        if ((event.key === 'Escape' || event.key === 'ArrowLeft') && (section !== 'actions' || choice)) {
          event.preventDefault();
          if (section !== 'actions') setSection('actions');
          else setChoice(null);
          return;
        }
        if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); onClose(); return; }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
        const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }}
    >
      {section !== 'actions' ? <>
        <MenuButton icon={<ChevronLeft />} label="返回片段操作" onClick={() => setSection('actions')} />
        {section === 'display' ? displayActions : (
          <div role="group" aria-label="笔记引用" className="mt-1 border-t border-border pt-1">
            {sourceBacklinks.map(link => <MenuButton key={link.linkId} icon={<Link2 />}
              label={link.noteTitle} description={link.noteEntryTitle} showDescription
              onClick={() => { onClose(); onOpenSourceBacklink(link); }} />)}
          </div>
        )}
      </> : <>
        <div className="mb-1 flex items-center justify-between gap-2 border-b border-border px-2 py-1.5 text-xs text-muted-foreground">
          <span>{chooseItem ? '请选择要操作的列表项' : isListItem ? '仅针对当前列表项' : scopeLabel}</span>
          <span className="shrink-0 tabular-nums">第 {segment.page_idx + 1} 页</span>
        </div>
        {annotationAtPoint && remove && <MenuButton icon={<Trash2 />}
          label={annotationAtPoint.content.trim() ? '删除此批注' : '删除此高亮'}
          onClick={() => { onClose(); remove(annotationAtPoint.annotation_id); }} />}
        {chooseItem ? <>
          {candidates.map((item, index) => <MenuButton key={item.uid} icon={null}
            label={`第 ${index + 1} 项`} description={item.text} showDescription
            onClick={() => setChoice(item)} />)}
          <div role="separator" className="my-1 border-t border-border" />
          <MenuButton icon={<ChevronRight />} label="操作整个列表" onClick={() => setChoice(initialSegment)} />
          {onAddAssistantContext && <MenuButton icon={<MessageSquarePlus />} label="添加整个列表到助手"
            onClick={run(onAddAssistantContext, initialSegment)} />}
        </> : <>
          {choice && <MenuButton icon={<ChevronLeft />} label="重新选择列表项" onClick={() => setChoice(null)} />}
          <div role="group" aria-label="片段记录">
            <MenuButton icon={<StickyNote />} label="打开片段记录" onClick={run(onOpenSegmentNote)} />
            <SegmentBookmarkButton segment={segment} menu onDone={onClose} />
            <MenuButton icon={<Pencil />} label="添加批注" onClick={run(onOpenSegmentAnnotation)} />
            {onOpenSegmentWorkspace && <MenuButton icon={<PanelRightOpen />} label="在另一分栏查看片段记录"
              onClick={run(onOpenSegmentWorkspace)} />}
            {pins && <MenuButton icon={<Pin />} label={pins.has(segment.uid) ? '查看固钉' : '固定'}
              description="固定在阅读区，滚动时继续对照" onClick={run(target => pins.pin(target))} />}
            {sourceBacklinks.length > 0 && !(choice && isListItem) && <MenuButton icon={<Link2 />}
              label={`${sourceBacklinks.length} 个笔记引用`} data-section="links" trailing={<ChevronRight />}
              onClick={() => showSection('links')} />}
          </div>
          <div role="group" aria-label="阅读工具" className="mt-1 border-t border-border pt-1 empty:hidden">
            {openPanel && metrics.length > 0 && <MenuButton icon={<ChartNoAxesCombined />} label="数据可视化"
              description="也可向右拖动表格" onClick={run(target => openPanel({ metrics, page: target.page_idx + 1 }))} />}
            {onOpenVisualDetail && isVisualSegment(segment) && <MenuButton icon={<ZoomIn />}
              label="放大查看" description="也可双击打开" onClick={run(onOpenVisualDetail)} />}
            {onAddAssistantContext && <MenuButton icon={<MessageSquarePlus />} label="附到助手对话"
              description="附带原文引用，发送前可移除" onClick={run(onAddAssistantContext)} />}
            {wholeListSegment && onAddAssistantContext && <MenuButton icon={<MessageSquarePlus />}
              label="添加整个列表到助手" onClick={run(onAddAssistantContext, wholeListSegment)} />}
            {hasSegmentText(segment) && (translationActions ?? (onTranslateSegment && <MenuButton icon={<Languages />}
              label="翻译此处内容" onClick={run(onTranslateSegment)} />))}
          </div>
          <div role="group" aria-label="复制与插入" className="mt-1 border-t border-border pt-1 empty:hidden">
            {onOpenVisualText && isVisualSegment(segment) && <MenuButton icon={<TextSelect />}
              label="图中文字" description="选取文字或复制全部" onClick={run(onOpenVisualText)} />}
            {onCopyContent && <MenuButton disabled={!canCopyContent} icon={<ClipboardCopy />}
              label="复制原文内容" description="仅复制文字" onClick={run(onCopyContent)} />}
            {onCopySourceLink && <MenuButton disabled={!canCopySourceLink} icon={<Link2 />}
              label="复制原文引用" description="包含摘录、论文名与页码" onClick={run(onCopySourceLink)} />}
            {onInsertSegmentImage && (segment.asset_path || isVisualSegment(segment)) && <MenuButton
              disabled={!canInsertSegmentImage} icon={<ImagePlus />} label="将此处图片插入笔记"
              description={canInsertSegmentImage ? undefined : '请先打开可编辑的笔记'} onClick={run(onInsertSegmentImage)} />}
            {canAddSourceLink && onAddSourceLink && <MenuButton icon={<Link2 />} label="将此处引用插入笔记"
              onClick={run(onAddSourceLink)} />}
          </div>
          {!isListItem && (displayActions || onHideSegment) && <div role="group" aria-label="重排显示" className="mt-1 border-t border-border pt-1">
            {displayActions && <MenuButton icon={<SlidersHorizontal />} label="此片段显示" data-section="display"
              trailing={<ChevronRight />} onClick={() => showSection('display')} />}
            {onHideSegment && <MenuButton icon={<EyeOff />} label="在重排视图中隐藏此内容"
              description="仅隐藏重排内容，保留原始 PDF" onClick={run(onHideSegment)} />}
          </div>}
        </>}
      </>}
    </div>
    </ViewportOverlay>,
    document.body,
  );
}

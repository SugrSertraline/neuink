import { QuickAnnotationDelete } from '@/modules/annotations/components/QuickAnnotationDelete';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import type { SourceSegment, SegmentBlockNote, Annotation } from '@/shared/types/domain';

import {
  buildSegmentOutline,
  outlineAncestorUids,
  resolveActiveHeadingUid,
  type SegmentOutlineNode
} from './segmentOutline';

export function SegmentOutlinePanel({
  initialView = 'outline', onViewChange,
  notesBySegmentUid, annotationsBySegmentUid, onOpenNote, onOpenAnnotation,
  activeSegmentUid,
  focusSegmentUid,
  open,
  segments,
  onClose,
  onJumpToSegment
}: {
  initialView?: 'outline' | 'notes' | 'annotations';
  onViewChange?: (view: 'outline' | 'notes' | 'annotations') => void;
  notesBySegmentUid?: Map<string, SegmentBlockNote>;
  annotationsBySegmentUid?: Map<string, Annotation[]>;
  onOpenNote?: (segment: SourceSegment) => void;
  onOpenAnnotation?: (segment: SourceSegment, id: string) => void;
  activeSegmentUid: string | null;
  focusSegmentUid: string | null;
  open: boolean;
  segments: SourceSegment[];
  onClose: () => void;
  onJumpToSegment: (segmentUid: string) => void;
}) {
  const [view, setView] = useState<'outline' | 'notes' | 'annotations'>(initialView);
  useEffect(() => { if (open) setView(initialView); }, [initialView, open]);
  const records = useMemo(() => {
    const seenNotes = new Set<string>(), seenAnnotations = new Set<string>();
    const notes: { segment: SourceSegment; note: SegmentBlockNote }[] = [];
    const annotations: { segment: SourceSegment; annotation: Annotation }[] = [];
    for (const segment of segments) {
      const key = segment.continuation_group_id || segment.uid;
      const note = notesBySegmentUid?.get(segment.uid) ?? notesBySegmentUid?.get(key);
      if (note?.text.trim() && !seenNotes.has(note.segment_uid)) { seenNotes.add(note.segment_uid); notes.push({ segment, note }); }
      for (const annotation of annotationsBySegmentUid?.get(segment.uid) ?? annotationsBySegmentUid?.get(key) ?? []) {
        if (!seenAnnotations.has(annotation.annotation_id)) { seenAnnotations.add(annotation.annotation_id); annotations.push({ segment, annotation }); }
      }
    }
    return { notes, annotations };
  }, [segments, notesBySegmentUid, annotationsBySegmentUid]);
  const outline = useMemo(() => buildSegmentOutline(segments), [segments]);
  const activeHeadingUid = useMemo(
    () => resolveActiveHeadingUid(segments, activeSegmentUid),
    [activeSegmentUid, segments]
  );
  const [collapsedUids, setCollapsedUids] = useState<Set<string>>(() => new Set());
  const panelRef = useRef<HTMLDivElement | null>(null);
  const allParentUids = useMemo(() => collectParentUids(outline), [outline]);

  useEffect(() => {
    if (!activeHeadingUid) return;
    const ancestors = outlineAncestorUids(outline, activeHeadingUid);
    setCollapsedUids((current) => {
      const next = new Set(current);
      let changed = false;
      for (const uid of ancestors) {
        changed = next.delete(uid) || changed;
      }
      return changed ? next : current;
    });
  }, [activeHeadingUid, outline]);

  useEffect(() => {
    if (!open) return;
    const targetUid = focusSegmentUid ?? activeHeadingUid;
    if (!targetUid) return;
    const frame = window.requestAnimationFrame(() => {
      const target = Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>('[data-outline-uid]') ?? []
      ).find((element) => element.dataset.outlineUid === targetUid);
      if (typeof target?.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'nearest' });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeHeadingUid, focusSegmentUid, open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <section
      ref={panelRef}
      aria-label="详细目录"
      className="absolute inset-y-0 left-full z-30 flex w-72 flex-col border-r bg-card shadow-2xl"
      data-segment-outline-panel="true"
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{view === 'notes' ? '块笔记' : view === 'annotations' ? '批注列表' : '详细目录'}</h2>
          <p className="text-[11px] text-muted-foreground">{view === 'notes' ? `${records.notes.length} 条笔记` : view === 'annotations' ? `${records.annotations.length} 条批注` : `${countNodes(outline)} 个标题`}</p>
        </div>
        {view === 'outline' && <><Button
          aria-label="全部展开"
          size="icon-sm"
          title="全部展开"
          variant="ghost"
          onClick={() => setCollapsedUids(new Set())}
        >
          <ChevronsUpDown size={15} />
        </Button>
        <Button
          aria-label="全部收起"
          size="icon-sm"
          title="全部收起"
          variant="ghost"
          onClick={() => setCollapsedUids(new Set(allParentUids))}
        >
          <ChevronsDownUp size={15} />
        </Button></>}
        <Button
          aria-label="关闭详细目录"
          size="icon-sm"
          title="关闭目录"
          variant="ghost"
          onClick={onClose}
        >
          <X size={15} />
        </Button>
      </header>

      {onOpenNote && <div className="flex shrink-0 gap-1 border-b p-2" aria-label="阅读导航分类">
        {(['outline', 'notes', 'annotations'] as const).map(key => <Button key={key} size="sm"
          variant={view === key ? 'default' : 'ghost'} aria-pressed={view === key}
          className={cn('flex-1', view === key && 'font-semibold shadow-sm')}
          onClick={() => { setView(key); onViewChange?.(key); }}>{key === 'outline' ? '目录' : key === 'notes' ? `笔记 ${records.notes.length}` : `批注 ${records.annotations.length}`}</Button>)}
      </div>}
      {view !== 'outline' && onOpenNote ? <ScrollArea className="min-h-0 flex-1">
        <div className="p-2">
          <p className="mb-2 text-xs text-muted-foreground">{view === 'notes' ? '点击笔记，定位原文并显示页边内容' : '点击批注，定位原文并打开批注'}</p>
          {view === 'notes' ? records.notes.map(({ segment, note }) => <button type="button" key={note.segment_uid}
            className="mb-1 block w-full rounded p-2 text-left text-sm hover:bg-muted focus-visible:outline focus-visible:outline-primary"
            onClick={() => onOpenNote(segment)}><span className="text-xs text-muted-foreground">第 {segment.page_idx + 1} 页 · 块笔记</span><span className="mt-1 line-clamp-3 whitespace-pre-wrap">{note.text}</span></button>)
            : records.annotations.map(({ segment, annotation }) => <div className="flex items-start gap-1" key={annotation.annotation_id}>
              <button type="button"
              className="mb-1 block w-full rounded p-2 text-left text-sm hover:bg-muted focus-visible:outline focus-visible:outline-primary"
              onClick={() => onOpenAnnotation?.(segment, annotation.annotation_id)}><span className="text-xs text-muted-foreground">第 {segment.page_idx + 1} 页 · 批注</span><span className="mt-1 line-clamp-3 whitespace-pre-wrap">{annotation.content || annotation.text_selection?.text || '文字标记'}</span></button>
              <QuickAnnotationDelete annotation={annotation} />
            </div>)}
          {(view === 'notes' ? !records.notes.length : !records.annotations.length) && <p role="status" className="py-6 text-sm text-muted-foreground">{view === 'notes' ? '暂无块笔记。悬停正文块，点击纸张外侧的添加笔记。' : '暂无批注。选择文字后可添加批注。'}</p>}
        </div>
      </ScrollArea> : outline.length > 0 ? (
        <ScrollArea className="min-h-0 flex-1">
          <nav aria-label="PDF 标题目录" className="py-2 pr-2">
            <OutlineItems
              activeHeadingUid={activeHeadingUid}
              collapsedUids={collapsedUids}
              nodes={outline}
              onJumpToSegment={onJumpToSegment}
              onToggle={(uid) => {
                setCollapsedUids((current) => {
                  const next = new Set(current);
                  if (next.has(uid)) next.delete(uid);
                  else next.add(uid);
                  return next;
                });
              }}
            />
          </nav>
        </ScrollArea>
      ) : (
        <div className="grid flex-1 place-items-center px-6 text-center">
          <div>
            <p className="text-sm font-medium">未识别到文档目录</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              当前 PDF 没有可用的标题层级，仍可使用左侧轨道浏览全文位置。
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

function OutlineItems({
  activeHeadingUid,
  collapsedUids,
  depth = 0,
  nodes,
  onJumpToSegment,
  onToggle
}: {
  activeHeadingUid: string | null;
  collapsedUids: ReadonlySet<string>;
  depth?: number;
  nodes: SegmentOutlineNode[];
  onJumpToSegment: (segmentUid: string) => void;
  onToggle: (uid: string) => void;
}) {
  return nodes.map((node) => {
    const hasChildren = node.children.length > 0;
    const collapsed = collapsedUids.has(node.segment.uid);
    const active = node.segment.uid === activeHeadingUid;
    return (
      <div key={node.segment.uid}>
        <div
          className={cn(
            'group flex min-h-8 items-center rounded-r-md pr-2 text-xs transition-colors',
            active
              ? 'bg-primary/10 text-primary'
              : 'text-foreground/78 hover:bg-muted/70 hover:text-foreground'
          )}
          style={{ paddingLeft: 6 + depth * 14 }}
        >
          {hasChildren ? (
            <Button
              aria-expanded={!collapsed}
              aria-label={collapsed ? `展开 ${node.title}` : `收起 ${node.title}`}
              className="text-muted-foreground"
              size="icon-xs"
              type="button"
              variant="ghost"
              onClick={() => onToggle(node.segment.uid)}
            >
              {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            </Button>
          ) : (
            <span className="w-6 shrink-0" />
          )}
          <button
            aria-current={active ? 'location' : undefined}
            className={cn(
              'min-w-0 flex-1 py-2 text-left leading-4',
              node.level <= 1 && 'font-semibold',
              active && 'font-semibold'
            )}
            data-outline-uid={node.segment.uid}
            title={node.title}
            type="button"
            onClick={() => onJumpToSegment(node.segment.uid)}
          >
            <span className="line-clamp-2">{node.title}</span>
          </button>
          <span className="ml-2 shrink-0 text-[10px] tabular-nums text-muted-foreground">
            {node.segment.page_idx + 1}
          </span>
        </div>
        {hasChildren && !collapsed ? (
          <OutlineItems
            activeHeadingUid={activeHeadingUid}
            collapsedUids={collapsedUids}
            depth={depth + 1}
            nodes={node.children}
            onJumpToSegment={onJumpToSegment}
            onToggle={onToggle}
          />
        ) : null}
      </div>
    );
  });
}

function collectParentUids(nodes: SegmentOutlineNode[]): string[] {
  return nodes.flatMap((node) => [
    ...(node.children.length > 0 ? [node.segment.uid] : []),
    ...collectParentUids(node.children)
  ]);
}

function countNodes(nodes: SegmentOutlineNode[]): number {
  return nodes.reduce((count, node) => count + 1 + countNodes(node.children), 0);
}

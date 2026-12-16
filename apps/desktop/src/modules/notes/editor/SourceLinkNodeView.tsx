import type { Editor } from '@tiptap/core';
import { NodeViewWrapper } from '@tiptap/react';
import { ArrowUpRight, CircleAlert } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useNoteSourceStatus } from '../NoteSourcesContext';
import type { SourceLinkAttrs, SourceLinkOpenTarget, SourceLinkSnapshotAssetContext } from './SourceLinkNode';
import { SourceLinkPreviewPanel, type SourceLinkPreviewMode } from './SourceLinkPreviewPanel';

// Scope coordination to the mounted editor, never to an anchor ID shared by
// another note or workspace. Viewing a citation must not mutate the document.
const PREVIEW_EVENT = 'neuink:source-preview';
type PreviewEvent = CustomEvent<{ id?: string; collapseAll?: boolean }>;

export function SourceLinkNodeView({ deleteNode, node, editor, getPdfDocument, snapshotAssetContext, onOpenSourceLink }: {
  deleteNode?: () => void;
  node: { attrs: Partial<SourceLinkAttrs> };
  editor?: Editor;
  getPdfDocument?: (() => PDFDocumentProxy | null) | null;
  updateAttributes?: (attrs: Partial<SourceLinkAttrs>) => void;
  snapshotAssetContext?: SourceLinkSnapshotAssetContext | null;
  onOpenSourceLink?: ((target: SourceLinkOpenTarget) => void) | null;
}) {
  const id = useId();
  const wrapperRef = useRef<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [inline, setInline] = useState(false);
  const [editable, setEditable] = useState(editor?.isEditable ?? false);
  const [previewWidth, setPreviewWidth] = useState(420);
  const attrs: SourceLinkAttrs = { ...node.attrs, anchorId: node.attrs.anchorId ?? '' };
  const sourceStatus = useNoteSourceStatus(attrs.anchorId);
  const [selectedMode, setMode] = useState<SourceLinkPreviewMode | null>(null);
  // Source metadata is hydrated after the inline node mounts.
  const mode = sourceStatus && !sourceStatus.can_locate ? 'parsed' : selectedMode ?? defaultMode(attrs);
  const marker = attrs.page && attrs.page > 0 ? 'p.' + attrs.page : '来源';
  const label = attrs.displayText?.trim() || marker;
  const description = label === marker ? marker : label + ' · ' + marker;
  const warning = sourceStatus && sourceStatus.status !== 'available' ? sourceStatus.message : '';
  const canOpenSource = (!sourceStatus || sourceStatus.can_locate) && Boolean(onOpenSourceLink && attrs.sourceEntryId && (attrs.segmentUid || (attrs.page && attrs.page > 0)));
  const scope = () => editor?.view.dom ?? wrapperRef.current?.closest('.tiptap') ?? wrapperRef.current?.parentElement;
  const coordinate = (collapseAll = false) => scope()?.dispatchEvent(new CustomEvent(PREVIEW_EVENT, { detail: { id, collapseAll } }));
  const changeOpen = (value: boolean) => {
    if (value) coordinate();
    setOpen(value);
  };
  const close = () => {
    setOpen(false); setInline(false);
    triggerRef.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const owner = scope();
    const handlePreview = (event: Event) => {
      const detail = (event as PreviewEvent).detail;
      if (detail.collapseAll) { setOpen(false); setInline(false); }
      else if (detail.id !== id) setOpen(false);
    };
    const handleDrag = () => setOpen(false);
    owner?.addEventListener(PREVIEW_EVENT, handlePreview);
    window.addEventListener('dragstart', handleDrag, true);
    return () => {
      owner?.removeEventListener(PREVIEW_EVENT, handlePreview);
      window.removeEventListener('dragstart', handleDrag, true);
    };
  }, [editor, id]);
  useEffect(() => {
    if (!editor) return;
    const syncEditable = () => setEditable(editor.isEditable);
    syncEditable();
    editor.on('update', syncEditable);
    editor.on('transaction', syncEditable);
    return () => { editor.off('update', syncEditable); editor.off('transaction', syncEditable); };
  }, [editor]);
  useEffect(() => {
    if (!open) return;
    const container = wrapperRef.current?.closest('.markdown-note-scroll, .tiptap') as HTMLElement | null;
    if (!container) return;
    const measure = () => setPreviewWidth(Math.max(280, Math.min(560, container.clientWidth - 16)));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [open]);
  const openSource = () => {
    if (!canOpenSource) return;
    setOpen(false);
    const pane = wrapperRef.current?.closest('[data-workspace-drop-pane]')?.getAttribute('data-workspace-drop-pane');
    onOpenSourceLink?.({
      ...(pane === 'left' || pane === 'right' ? { originPane: pane } : {}),
      page: attrs.page ?? null, segmentUid: attrs.segmentUid ?? null, sourceEntryId: attrs.sourceEntryId ?? null
    });
  };
  const panel = () => <SourceLinkPreviewPanel
    attrs={attrs} mode={mode} inline={inline} canOpenSource={canOpenSource} canDelete={editable && Boolean(deleteNode)}
    pdfDocument={getPdfDocument?.() ?? null} snapshotAssetContext={snapshotAssetContext ?? null}
    onModeChange={setMode} onClose={close} onOpenSource={openSource}
    onInline={() => { setOpen(false); setInline(true); }}
    onCollapseAll={() => coordinate(true)}
    onDelete={() => { if (editor?.isEditable && deleteNode) { setOpen(false); setInline(false); deleteNode(); } }}
  />;
  return <NodeViewWrapper as="span" ref={wrapperRef} contentEditable={false} data-source-link="true"
    data-source-link-anchor-id={attrs.anchorId}
    className={cn('source-link-node max-w-full', inline ? 'my-1 block w-full min-w-0' : 'mx-px inline-flex align-middle')}>
    <Popover open={open && !inline} onOpenChange={changeOpen}>
      <span className="source-link-chip inline-flex items-center rounded-sm bg-primary/10 text-primary">
        <PopoverTrigger asChild>
          <Button type="button" size="xs" variant="ghost" ref={triggerRef}
            className="h-5 gap-0.5 rounded-sm rounded-r-none px-1 text-[11px] leading-none text-primary tabular-nums"
            aria-label={inline ? '收起来源预览' : '预览来源：' + label}
            aria-expanded={open || inline}
            title={[open || inline ? '收起来源预览' : '预览来源', description, warning].filter(Boolean).join(' · ')}
            onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
            onClick={(event) => { if (inline) { event.preventDefault(); close(); } }}>
            {warning && <CircleAlert className="size-3 text-muted-foreground" aria-hidden="true" />}
            {marker}
          </Button>
        </PopoverTrigger>
        <Button type="button" size="icon-xs" variant="ghost" disabled={!canOpenSource}
          className="size-5 rounded-sm rounded-l-none border-l-primary/20 text-primary"
          aria-label={'打开来源：' + label} title={canOpenSource ? '打开来源 · ' + description : warning || '无法定位原文，可查看来源预览'}
          onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
          onClick={openSource}>
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </Button>
      </span>
      <PopoverContent viewportAligned align="start" sideOffset={6}
        className="source-link-popover min-h-0 min-w-0 gap-0 rounded-md p-0 shadow-md"
        style={{ width: previewWidth, maxWidth: 'calc(var(--radix-popover-content-available-width, 100vw) - 16px)', maxHeight: 'var(--radix-popover-content-available-height)' }}
        aria-label="来源预览"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={() => triggerRef.current?.focus({ preventScroll: true })}>
        {panel()}
      </PopoverContent>
    </Popover>
    {inline && panel()}
  </NodeViewWrapper>;
}

function defaultMode(attrs: Partial<SourceLinkAttrs>): SourceLinkPreviewMode {
  if (attrs.previewMode === 'original' || attrs.previewMode === 'parsed') return attrs.previewMode;
  return ['image', 'figure', 'table', 'math', 'equation', 'formula'].includes(attrs.segmentType ?? '') && (attrs.sourceBbox || attrs.snapshotAssetPath) ? 'original' : 'parsed';
}

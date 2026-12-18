import { QuickAnnotationDelete } from '@/modules/annotations/components/QuickAnnotationDelete';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { SourceSnapshotPreview } from '@/shared/components/SourceSnapshotPreview';
import type { Annotation } from '@/shared/types/domain';
import { annotationImportanceLabel, annotationKindLabel } from '@/modules/annotations/annotationRegistry';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ChevronUp, Pencil, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SegmentBookmarkButton } from '../SegmentBookmarks';
import { getSegmentNoteValidation, getSegmentNoteVisibleText, MAX_SEGMENT_NOTE_CHARACTERS } from './segmentNoteLimits';
import { SegmentNoteEditor, type SegmentNoteProps } from './SegmentNoteEditor';
import { RecordEditorDialog } from './RecordEditorDialog';
import { RecordTranslation } from './RecordTranslation';
import type { RecordView } from '../useRecordMemory';
import { hasNoteText, logicalSegmentUid } from './readerUtils';

type Props = SegmentNoteProps & {
  translatedText?: string | null;
  onSave: () => Promise<boolean> | boolean;
  onActivate?: () => boolean;
  initialView?: RecordView;
  onViewChange?: (view: RecordView) => void;
  textScale?: number;
  annotations?: Annotation[];
  onDiscardNote?: () => void;
  onOpenAnnotation?: (annotationId?: string) => void;
  /** Reflow embeds the record under its source. PDF owns its own floating controls. */
  onCollapse?: () => void;
  recordsOnly?: boolean;
};

export function BlockNotePanel(props: Props) {
  return <BlockNoteContent key={JSON.stringify([props.sourceEntryId, props.segment.uid])} {...props} />;
}

function BlockNoteContent(props: Props) {
  const [original, setOriginal] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [localView, setView] = useState<RecordView>(props.initialView ?? 'all');
  const view = props.onViewChange && props.initialView ? props.initialView : localView;
  const originalText = props.segment.markdown || props.segment.text;
  const translation = props.translatedText?.trim();
  const views: { id: RecordView; label: string }[] = [
    { id: 'all', label: '全部' },
    { id: 'note', label: '笔记' },
    { id: 'annotations', label: '批注' },
    ...(!props.recordsOnly && originalText ? [{ id: 'original' as const, label: '原文' }] : []),
    ...(!props.recordsOnly && translation ? [{ id: 'translation' as const, label: '译文' }] : []),
  ];
  const active = views.some(item => item.id === view) ? view : 'all';
  const sourceText = active === 'original' ? originalText : active === 'translation' ? translation : null;
  const preview = original ?? props.noteText;
  const hasNote = hasNoteText(preview);
  const annotations = props.annotations ?? [];
  const overLimit = original !== null && getSegmentNoteValidation(getSegmentNoteVisibleText(props.noteText)).overLimit;
  const edit = () => { if (props.onActivate?.() !== false) setOriginal(props.noteText); };
  const save = async () => {
    if (saving || props.busy || overLimit) return false;
    setSaving(true);
    try {
      const saved = await props.onSave() === true;
      if (saved) setOriginal(null);
      return saved;
    } finally { setSaving(false); }
  };
  const snapshot = (markdown: string) => <SourceSnapshotPreview markdown={markdown} allowScroll={false} compact
    sourceEntryId={props.sourceEntryId} workspaceRoot={props.workspaceRoot} />;

  const inline = Boolean(props.onCollapse);
  const noteVisible = active === 'all' || active === 'note';
  const annotationsVisible = active === 'all' || active === 'annotations';
  const actionClass = cn("text-xs text-muted-foreground hover:text-foreground", !inline && "-mr-1");
  const editNote = <Button size="xs" variant="ghost" className={actionClass}
    disabled={props.busy} onClick={edit} title={hasNote ? '编辑片段笔记' : '写笔记'}>
    <Pencil aria-hidden="true" className="size-3" />{hasNote ? '编辑笔记' : '写笔记'}
  </Button>;
  const addAnnotation = props.onOpenAnnotation && <Button size="xs" variant="ghost" className={actionClass}
    disabled={props.dirty || props.busy} onClick={() => props.onOpenAnnotation?.()}>
    <Plus aria-hidden="true" className="size-3" />加批注
  </Button>;
  const collapse = (target: HTMLElement) => {
    target.closest('[data-reflow-virtual-item]')?.querySelector<HTMLElement>('.reflow-segment')?.focus({ preventScroll: true });
    props.onCollapse?.();
  };
  return <aside className={cn("relative flex min-h-0 min-w-0 flex-col text-card-foreground", !inline && "h-full")}
    data-block-note-mode={inline ? 'inline' : 'preview'} aria-label={inline ? '片段记录' : undefined}
    onKeyDown={inline ? event => {
      if (event.key !== 'Escape' || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      collapse(event.currentTarget);
    } : undefined}>
    <Tabs value={active} onValueChange={value => {
      const next = views.find(item => item.id === value);
      if (!next) return;
      setView(next.id);
      props.onViewChange?.(next.id);
    }} className="min-h-0 flex-1 gap-0 rounded-[inherit]">
      <div className={inline ? 'flex min-w-0 flex-wrap items-center gap-1 rounded-[inherit] bg-muted/50 p-1' : 'block-note-actions flex items-center py-0.5'}>
        <TabsList aria-label="切换片段内容" className={cn("gap-0 bg-transparent p-0 data-[orientation=horizontal]:h-6",
          inline ? "min-w-0 max-w-72 flex-1 basis-44" : "w-full")}>
          {views.map(item => <TabsTrigger key={item.id} value={item.id}
            className="min-w-0 px-0 text-xs data-[state=active]:border-transparent data-[state=active]:bg-primary/10 data-[state=active]:shadow-none">
            {item.label}
          </TabsTrigger>)}
        </TabsList>
        {inline && <div className="ml-auto flex flex-wrap items-center justify-end gap-0.5">
          {noteVisible && editNote}
          {annotationsVisible && addAnnotation}
          <Button size="icon-xs" variant="ghost" aria-label="收起片段记录" title="收起片段记录"
            onClick={event => collapse(event.currentTarget)}><ChevronUp aria-hidden="true" /></Button>
        </div>}
      </div>
      <TabsContent value={active} key={active}
        className={cn("block-note-body min-h-0 min-w-0 divide-y divide-border/70 px-3 [overflow-wrap:anywhere] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
          inline ? "empty:hidden" : "overflow-auto overscroll-contain")}
        style={{ fontSize: Math.max(12, Math.min(18, 14 * (props.textScale ?? 1))), lineHeight: 1.7 }}>
      {sourceText && <section className="py-3">
        <h3 data-record-drag={inline ? undefined : ''} className="mb-1.5 text-xs font-medium text-muted-foreground">
          {active === 'original' ? '片段原文' : '片段译文'}
        </h3>
        <div className="min-w-0">
          {active === 'translation' && originalText && props.segment.segment_type === 'paragraph'
            ? <RecordTranslation source={originalText} translation={sourceText} uid={logicalSegmentUid(props.segment)}
                entryId={props.sourceEntryId} workspaceRoot={props.workspaceRoot} />
            : snapshot(sourceText)}
        </div>
      </section>}
      {noteVisible && (!inline || hasNote) && <section className={hasNote ? 'pb-3' : active === 'note' ? 'py-1.5' : ''}>
        <div data-record-drag={inline ? undefined : ''} className={cn("flex min-h-9 items-center justify-between bg-card", !inline && "sticky top-0 z-[1]")}>
          <h3 className="mr-auto text-xs font-semibold text-foreground">笔记</h3>
          {!inline && editNote}
        </div>
        {hasNote && snapshot(preview)}
      </section>}
      {annotationsVisible && (!inline || annotations.length > 0) && <section className={annotations.length ? 'pb-3' : active === 'annotations' ? 'py-1.5' : ''}>
        <div data-record-drag={inline ? undefined : ''} className={cn("flex min-h-9 items-center justify-between bg-card", !inline && "sticky top-0 z-[1]")}>
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            批注 {annotations.length > 0 && <span className="font-normal tabular-nums text-muted-foreground">{annotations.length}</span>}
          </h3>
          {!inline && addAnnotation}
        </div>
        <ul className="divide-y divide-border/70">
          {annotations.map(item => <li key={item.annotation_id} className="group/item py-2.5 first:pt-0 last:pb-0">
            <div className="flex min-h-6 items-center gap-2 text-xs">
              <span className="truncate font-medium">{annotationKindLabel(item.kind)}</span>
              {item.importance !== 'normal' && <span className="text-primary">{annotationImportanceLabel(item.importance)}</span>}
              <Button size="xs" variant="ghost" title="编辑批注"
                className="ml-auto opacity-0 group-hover/item:opacity-100 group-focus-within/item:opacity-100 pointer-coarse:opacity-100"
                disabled={props.dirty || props.busy} onClick={() => props.onOpenAnnotation?.(item.annotation_id)}>编辑</Button>
              <QuickAnnotationDelete annotation={item} disabled={props.dirty || props.busy} />
            </div>
            {item.text_selection && <blockquote className="my-1.5 text-xs leading-5 text-muted-foreground">
              {item.text_selection.text}
            </blockquote>}
            <p className="mt-1 whitespace-pre-wrap">{item.content}</p>
          </li>)}
        </ul>
      </section>}
      </TabsContent>
    </Tabs>
    {original !== null && <RecordEditorDialog title="编辑片段笔记" busy={props.busy || saving} dirty={props.dirty}
      saveDisabledReason={overLimit ? `片段笔记超出字数限制，请精简到 ${MAX_SEGMENT_NOTE_CHARACTERS} 字以内再保存。` : undefined}
      onClose={() => setOriginal(null)} onDiscard={() => {
        if (props.onDiscardNote) props.onDiscardNote();
        else props.onNoteTextChange(original);
        setOriginal(null);
      }} onSave={save}>
      <div className="flex h-full min-h-0 flex-col gap-2 p-3">
        <div className="flex min-h-6 items-center gap-3 pr-10">
          <span className="text-sm font-semibold">编辑片段笔记</span>
          <span className="mr-auto text-xs text-muted-foreground">第 {props.segment.page_idx + 1} 页</span>
          <SegmentBookmarkButton segment={props.segment} disabled={props.busy || saving || overLimit}
            beforeRemember={props.dirty ? save : undefined} />
        </div>
        <SegmentNoteEditor {...props} busy={props.busy || saving} />
      </div>
    </RecordEditorDialog>}
  </aside>;
}

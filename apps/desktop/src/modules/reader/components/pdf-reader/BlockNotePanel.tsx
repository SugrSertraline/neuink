import { useState, type ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { SourceSnapshotPreview } from '@/shared/components/SourceSnapshotPreview';
import type { Annotation } from '@/shared/types/domain';
import { annotationImportanceLabel, annotationKindLabel } from '@/modules/annotations/annotationRegistry';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Pencil, Plus } from 'lucide-react';
import { SegmentNoteEditor } from './SegmentNoteEditor';
import { RecordEditorDialog } from './RecordEditorDialog';
import { hasNoteText } from './readerUtils';

type Props = ComponentProps<typeof SegmentNoteEditor> & {
  textScale?: number;
  annotations?: Annotation[];
  onDiscardNote?: () => void;
  onOpenAnnotation?: (annotationId?: string) => void;
};

export function BlockNotePanel(props: Props) {
  return <BlockNoteContent key={JSON.stringify([props.sourceEntryId, props.segment?.uid])} {...props} />;
}

function BlockNoteContent(props: Props) {
  const [original, setOriginal] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState('all');
  const originalText = props.segment?.markdown || props.segment?.text;
  const translation = props.translatedText?.trim();
  const views = [
    { id: 'all', label: '全部' },
    { id: 'note', label: '笔记' },
    { id: 'annotations', label: '批注' },
    ...(originalText ? [{ id: 'original', label: '原文' }] : []),
    ...(translation ? [{ id: 'translation', label: '译文' }] : []),
  ];
  const active = views.some(item => item.id === view) ? view : 'all';
  const sourceText = active === 'original' ? originalText : active === 'translation' ? translation : null;
  const preview = original ?? props.noteText;
  const hasNote = hasNoteText(preview);
  const annotations = props.annotations ?? [];
  const edit = () => setOriginal(props.noteText);
  const save = async () => {
    if (saving || props.busy) return false;
    setSaving(true);
    try {
      const saved = await props.onSave() === true;
      if (saved) setOriginal(null);
      return saved;
    } finally { setSaving(false); }
  };
  const snapshot = (markdown: string) => <SourceSnapshotPreview markdown={markdown} allowScroll={false} compact
    sourceEntryId={props.sourceEntryId} workspaceRoot={props.workspaceRoot} />;

  return <aside className="relative flex h-full min-h-0 flex-col bg-card text-card-foreground" data-block-note-mode="preview">
    <Tabs value={active} onValueChange={setView} className="min-h-0 flex-1 gap-0 rounded-[inherit]">
      <div className="block-note-actions flex items-center py-0.5">
        <TabsList aria-label="切换片段内容" className="w-full gap-0 bg-transparent p-0 data-[orientation=horizontal]:h-6">
          {views.map(item => <TabsTrigger key={item.id} value={item.id}
            className="min-w-0 px-0 text-xs data-[state=active]:border-transparent data-[state=active]:bg-primary/10 data-[state=active]:shadow-none">
            {item.label}
          </TabsTrigger>)}
        </TabsList>
      </div>
      <TabsContent value={active} key={active}
        className="block-note-body min-h-0 divide-y divide-border overflow-auto overscroll-contain px-3 [overflow-wrap:anywhere] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
        style={{ fontSize: Math.max(12, Math.min(18, 14 * (props.textScale ?? 1))), lineHeight: 1.7 }}>
      {sourceText && <section className="py-3">
        <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{active === 'original' ? '片段原文' : '片段译文'}</h3>
        <div className="border-l-2 border-primary/40 pl-2">{snapshot(sourceText)}</div>
      </section>}
      {(active === 'all' || active === 'note') && <section className={hasNote ? 'pb-3' : ''}>
        <div className="sticky top-0 z-[1] flex min-h-9 items-center justify-between bg-card">
          <h3 className="text-xs font-semibold text-foreground">笔记</h3>
          <Button size="xs" variant="ghost" className="-mr-1 text-xs text-muted-foreground hover:text-foreground"
            disabled={!props.segment || props.busy} onClick={edit} title={hasNote ? '编辑片段笔记' : '写笔记'}>
            <Pencil aria-hidden="true" className="size-3" />{hasNote ? '编辑笔记' : '写笔记'}
          </Button>
        </div>
        {hasNote && snapshot(preview)}
      </section>}
      {(active === 'all' || active === 'annotations') && <section className={annotations.length ? 'pb-3' : ''}>
        <div className="sticky top-0 z-[1] flex min-h-9 items-center justify-between bg-card">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            批注 {annotations.length > 0 && <span className="font-normal tabular-nums text-muted-foreground">{annotations.length}</span>}
          </h3>
          {props.onOpenAnnotation && <Button size="xs" variant="ghost" className="-mr-1 text-xs text-muted-foreground hover:text-foreground"
            disabled={props.dirty || props.busy} onClick={() => props.onOpenAnnotation?.()}>
            <Plus aria-hidden="true" className="size-3" />加批注
          </Button>}
        </div>
        <ul className="divide-y divide-border/70">
          {annotations.map(item => <li key={item.annotation_id} className="group/item py-2.5 first:pt-0 last:pb-0">
            <div className="flex min-h-6 items-center gap-2 text-xs">
              <span className="truncate font-medium">{annotationKindLabel(item.kind)}</span>
              {item.importance !== 'normal' && <span className="text-primary">{annotationImportanceLabel(item.importance)}</span>}
              <Button size="xs" variant="ghost" title="编辑或删除批注"
                className="ml-auto opacity-0 group-hover/item:opacity-100 group-focus-within/item:opacity-100 pointer-coarse:opacity-100"
                disabled={props.dirty || props.busy} onClick={() => props.onOpenAnnotation?.(item.annotation_id)}>编辑</Button>
            </div>
            {item.text_selection && <blockquote className="my-1.5 border-l-2 border-primary/40 pl-2 text-xs leading-5 text-muted-foreground">
              {item.text_selection.text}
            </blockquote>}
            <p className="mt-1 whitespace-pre-wrap">{item.content}</p>
          </li>)}
        </ul>
      </section>}
      </TabsContent>
    </Tabs>
    {original !== null && <RecordEditorDialog title="编辑片段笔记" busy={props.busy || saving} dirty={props.dirty}
      onClose={() => setOriginal(null)} onDiscard={() => {
        if (props.onDiscardNote) props.onDiscardNote();
        else props.onNoteTextChange(original);
        setOriginal(null);
      }} onSave={save}>
      <SegmentNoteEditor {...props} className="border-l-0" dialogMode showCloseButton={false} showModeSwitch={false}
        showSourceContext={false} busy={props.busy || saving} onSave={save} />
    </RecordEditorDialog>}
  </aside>;
}

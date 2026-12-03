import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Extension, markInputRule } from '@tiptap/core';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import Placeholder from '@tiptap/extension-placeholder';
import UnderlineExtension from '@tiptap/extension-underline';
import { Markdown } from '@tiptap/markdown';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { ChevronDown, ChevronRight, FileText, Languages, Loader2, MousePointer2, Save, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SegmentBookmarkButton } from '../SegmentBookmarks';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { MarkdownTextStyle } from '@/modules/notes/editor/MarkdownTextStyle';
import { sanitizePastedNoteHtml } from '@/modules/notes/editor/pasteSanitizer';
import { SourceSnapshotPreview } from '@/shared/components/SourceSnapshotPreview';
import type { AnnotationTextSelection, SourceSegment } from '@/shared/types/domain';

import { ReaderEmptyState, ReaderModeSwitch } from '../ReaderSurfacePrimitives';
import { SegmentSourceContextPreview } from './SegmentSourceContextPreview';
import { TipTapToolbar } from './TipTapToolbar';
import { hasNoteText, segmentTypeLabel } from './readerUtils';
import {
  getSegmentNoteValidation,
  getSegmentNoteVisibleText
} from './segmentNoteLimits';
import { useStoredCollapseState } from './useStoredCollapseState';
import { ReadingExportButton } from '../../export/ReadingExportButton';
import { logicalSegmentUid } from './readerUtils';
import { applyRemoteMarkdown } from '@/modules/notes/editor/applyRemoteMarkdown';
import { useEditRecovery } from '@/shared/hooks/useEditRecovery';
import { recoveryDraftKey } from '@/shared/lib/editRecovery';
import { EditRecoveryNotice } from '@/shared/components/EditRecoveryNotice';

const SegmentMarkdownShortcuts = Extension.create({
  name: 'segmentMarkdownShortcuts',
  addInputRules() {
    return [
      markInputRule({
        find: /(?:^|\s)((?:\*\*)\s?([^*]+?)\s?(?:\*\*))$/,
        type: this.editor.schema.marks.bold
      }),
      markInputRule({
        find: /(?:^|\s)((?:__)\s?([^_]+?)\s?(?:__))$/,
        type: this.editor.schema.marks.bold
      }),
      markInputRule({
        find: /(?:^|\s)((?:\*)\s?([^*]+?)\s?(?:\*))$/,
        type: this.editor.schema.marks.italic
      }),
      markInputRule({
        find: /(?:^|\s)((?:_)\s?([^_]+?)\s?(?:_))$/,
        type: this.editor.schema.marks.italic
      })
    ];
  }
});

export function SegmentNoteEditor({
  annotationCount,
  busy,
  dirty,
  highlightSelections,
  noteText,
  pdfDocument,
  sourceInitiallyExpanded = false,
  showCloseButton = true,
  showModeSwitch = true,
  segment,
  sourceEntryId,
  translatedText,
  workspaceRoot,
  className,
  onClose,
  onDelete,
  onModeChange,
  onNoteTextChange,
  onSave
}: {
  annotationCount: number;
  busy: boolean;
  dirty: boolean;
  highlightSelections?: AnnotationTextSelection[];
  noteText: string;
  pdfDocument?: PDFDocumentProxy | null;
  sourceInitiallyExpanded?: boolean;
  showCloseButton?: boolean;
  showModeSwitch?: boolean;
  segment: SourceSegment | null;
  sourceEntryId: string;
  translatedText?: string | null;
  workspaceRoot: string | null;
  className?: string;
  onClose: () => void;
  onDelete?: () => Promise<boolean> | boolean | void;
  onModeChange: (mode: 'segment' | 'annotation') => void;
  onNoteTextChange: (value: string) => void;
  onSave: () => Promise<boolean> | boolean | void;
}) {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [visibleNoteText, setVisibleNoteText] = useState(() =>
    getSegmentNoteVisibleText(noteText)
  );
  const syncedSegmentUidRef = useRef<string | null>(segment?.uid ?? null);
  const recovery = useEditRecovery({ root: workspaceRoot, dirty, ready: Boolean(segment),
    draft: segment ? { key: recoveryDraftKey('segment-note', sourceEntryId, logicalSegmentUid(segment)), kind: 'segment-note',
      label: `片段笔记 · 第 ${segment.page_idx + 1} 页`, ownerId: sourceEntryId, targetId: logicalSegmentUid(segment),
      scopeKey: `segment-records:${sourceEntryId}`, payload: { text: noteText } } : null,
    restore: draft => { if (typeof draft.payload.text !== 'string') throw new Error('Invalid draft'); onNoteTextChange(draft.payload.text); } });
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        underline: false,
        codeBlock: {
          HTMLAttributes: {
            class: 'rounded-md bg-muted px-3 py-2 font-mono text-xs'
          }
        }
      }),
      MarkdownTextStyle,
      Markdown,
      SegmentMarkdownShortcuts,
      Color.configure({ types: ['textStyle'] }),
      Highlight.configure({ multicolor: true }),
      UnderlineExtension,
      Placeholder.configure({
        placeholder: '为当前选中的片段编写笔记...'
      })
    ],
    content: noteText,
    contentType: 'markdown',
    editorProps: {
      attributes: {
        class:
          'segment-note-editor h-full min-h-0 overflow-x-hidden overflow-y-auto rounded-md border bg-white px-3 py-3 pb-8 text-sm leading-6 outline-none focus:border-ring focus:ring-2 focus:ring-ring/20 [&_blockquote]:border-l-4 [&_blockquote]:border-primary/40 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_h2]:mb-2 [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-semibold [&_hr]:my-3 [&_hr]:border-border [&_ol]:ml-5 [&_ol]:list-decimal [&_pre]:my-2 [&_ul]:ml-5 [&_ul]:list-disc'
      },
      transformPastedHTML: sanitizePastedNoteHtml
    },
    onUpdate: ({ editor: currentEditor }) => {
      setVisibleNoteText(currentEditor.getText());
      onNoteTextChange(currentEditor.getMarkdown());
    }
  });

  const noteValidation = getSegmentNoteValidation(visibleNoteText);
  useEffect(() => { editor?.setEditable(!recovery.loading && !recovery.pending, false); }, [editor, recovery.loading, recovery.pending]);

  useEffect(() => {
    if (!editor) {
      return;
    }

    const segmentUid = segment?.uid ?? null;
    const segmentChanged = syncedSegmentUidRef.current !== segmentUid;
    if (!segmentChanged && editor.getMarkdown() === noteText) {
      setVisibleNoteText(editor.getText());
      return;
    }

    if (segmentChanged) editor.chain().setMeta('addToHistory', false).setContent(noteText, {
      contentType: 'markdown', emitUpdate: false
    }).run();
    else applyRemoteMarkdown(editor, noteText);
    syncedSegmentUidRef.current = segmentUid;
    setVisibleNoteText(editor.getText());
  }, [editor, noteText, segment?.uid]);

  const translationPreviewText = translatedText?.trim() || null;
  const [contextExpanded, setContextExpanded] = useState(sourceInitiallyExpanded);
  const {
    collapsed: translationCollapsed,
    toggleCollapsed: toggleTranslationCollapsed
  } = useStoredCollapseState('translationCollapsed');

  return (
    <aside data-guide="segment-editor" className={cn('grid h-full min-h-0 min-w-0 max-w-full grid-rows-[auto_minmax(0,1fr)] overflow-hidden border-l bg-card', className)}>
      <div className="min-w-0 border-b bg-muted/40 px-3 py-2">
        <EditRecoveryNotice recovery={recovery} />
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">片段笔记</div>
            <div className="mt-0.5 truncate text-xs text-muted-foreground">
              {segment
                ? `${segmentTypeLabel(segment.segment_type)} · 第 ${segment.page_idx + 1} 页`
                : '请先选择一个片段'}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <ReadingExportButton entryId={sourceEntryId} workspaceRoot={workspaceRoot} compact
              scope={{ kinds: ['segment_note'], segment_uids: segment ? [segment.uid, logicalSegmentUid(segment)] : [] }}
              scopeLabel="导出当前片段笔记" disabled={!segment || busy || dirty || !hasNoteText(noteText)}
              disabledReason={dirty ? '请先保存片段笔记再导出' : busy ? '请等待保存完成' : '当前片段没有已保存笔记'} preselectScope />
            {busy ? <Badge variant="outline">保存中</Badge> : null}
            {!busy && dirty ? <Badge variant="secondary">未保存</Badge> : null}
            {!busy && segment && !hasNoteText(noteText) ? (
              <Badge variant="outline">空白</Badge>
            ) : null}

            <Button
              disabled={!segment || busy || !dirty || noteValidation.overLimit}
              size="sm"
              type="button"
              onClick={() => void onSave()}
            >
              {busy ? (
                <Loader2 className="animate-spin" size={14} aria-hidden="true" />
              ) : (
                <Save size={14} aria-hidden="true" />
              )}
              保存
            </Button>

            {onDelete ? (
              <Button
                className="text-muted-foreground hover:text-destructive"
                disabled={busy}
                size="icon-xs"
                title="删除片段笔记"
                type="button"
                variant="ghost"
                onClick={() => setDeleteDialogOpen(true)}
              >
                <Trash2 size={14} aria-hidden="true" />
              </Button>
            ) : null}

            {showCloseButton ? (
              <Button
                size="icon-xs"
                title="关闭笔记"
                type="button"
                variant="ghost"
                onClick={onClose}
              >
                <X size={14} aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </div>

        {showModeSwitch && <ReaderModeSwitch
          className="mt-2"
          items={[
            { label: '片段笔记', value: 'segment' },
            { badge: annotationCount > 0 ? annotationCount : null, label: '批注', value: 'annotation' }
          ]}
          value="segment"
          onValueChange={onModeChange}
        />}
      </div>

      <div className="flex min-h-0 min-w-0 flex-col overflow-hidden p-3">
        {segment ? (
          <div className="flex h-full min-h-0 min-w-0 flex-col gap-3">
            <section className="shrink-0 rounded-md border bg-muted/30 px-3 py-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <div className="min-w-[11rem] flex-1">
                  <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-foreground">
                    <FileText size={13} aria-hidden="true" />
                    <span>来源上下文</span>
                    <span className="font-normal text-muted-foreground">第 {segment.page_idx + 1} 页 · {segmentTypeLabel(segment.segment_type)}</span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-muted-foreground" title={segment.text.trim() || segment.markdown?.trim() || undefined}>
                    {segment.text.trim() || segment.markdown?.trim() || '暂无解析文本'}
                  </p>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-1">
                  <SegmentBookmarkButton segment={segment} disabled={busy || noteValidation.overLimit} beforeRemember={dirty ? onSave : undefined} />
                  {translationPreviewText ? (
                    <Button
                      size="sm"
                      type="button"
                      variant="ghost"
                      onClick={toggleTranslationCollapsed}
                    >
                      <Languages size={13} aria-hidden="true" />
                      {translationCollapsed ? '查看译文' : '收起译文'}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    type="button"
                    variant="ghost"
                    onClick={() => setContextExpanded((current) => !current)}
                  >
                    {contextExpanded ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
                    {contextExpanded ? '收起原文' : '查看原文'}
                  </Button>
                </div>
              </div>

              {contextExpanded ? (
                <div className="mt-2 min-w-0">
                  <SegmentSourceContextPreview
                    defaultExpanded
                    embeddedOriginal
                    highlightSelections={highlightSelections}
                    pdfDocument={pdfDocument}
                    segment={segment}
                    sourceEntryId={sourceEntryId}
                    workspaceRoot={workspaceRoot}
                  />
                </div>
              ) : null}

              {translationPreviewText && !translationCollapsed ? (
                <div className="mt-2 max-h-40 min-w-0 overflow-y-auto overscroll-contain rounded-md border bg-white px-2.5 py-2 text-xs leading-5 text-muted-foreground">
                  <div className="mb-1 flex items-center justify-between gap-2"><span>已保存译文</span>
                    <ReadingExportButton entryId={sourceEntryId} workspaceRoot={workspaceRoot} label="导出译文" scopeLabel="导出当前片段译文"
                      scope={{ kinds: ['translation'], segment_uids: [segment.uid, logicalSegmentUid(segment)] }} preselectScope />
                  </div>
                  <SourceSnapshotPreview
                    allowScroll={false}
                    compact
                    markdown={translationPreviewText}
                    segmentType={segment.segment_type}
                  />
                </div>
              ) : null}
            </section>

            <div className="grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden border-t border-border pt-3">
              <TipTapToolbar editor={editor} disabled={recovery.loading || Boolean(recovery.pending)} />
              <div className="relative min-h-0 min-w-0 overflow-hidden [&_.tiptap]:h-full">
                <EditorContent className="h-full min-h-0" editor={editor} />
                <div
                  aria-live="polite"
                  className={cn(
                    'pointer-events-none absolute bottom-2 right-2 rounded bg-white/90 px-1 text-[11px] leading-4 shadow-sm',
                    noteValidation.overLimit ? 'text-destructive' : 'text-muted-foreground'
                  )}
                >
                  {noteValidation.length} / {noteValidation.maxLength}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <ReaderEmptyState
            className="min-h-full"
            description="点击 PDF 或重排视图中的原文片段，即可编辑对应的片段笔记。"
            icon={MousePointer2}
            title="选择一个片段"
          />
        )}
      </div>

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>删除片段笔记？</DialogTitle>
            <DialogDescription>此操作会移除当前片段的笔记，无法撤销。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button disabled={busy} type="button" variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              取消
            </Button>
            <Button
              disabled={busy}
              type="button"
              variant="destructive"
              onClick={() => {
                void Promise.resolve(onDelete?.()).then((deleted) => {
                  if (deleted !== false) setDeleteDialogOpen(false);
                });
              }}
            >
              删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  );
}

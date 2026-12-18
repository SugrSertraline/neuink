import { Extension, markInputRule } from '@tiptap/core';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import Placeholder from '@tiptap/extension-placeholder';
import UnderlineExtension from '@tiptap/extension-underline';
import { NoteMarkdown } from '@/modules/notes/editor/NoteMarkdown';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';
import { MarkdownTextStyle } from '@/modules/notes/editor/MarkdownTextStyle';
import { sanitizePastedNoteHtml } from '@/modules/notes/editor/pasteSanitizer';
import type { SourceSegment } from '@/shared/types/domain';

import { TipTapToolbar } from './TipTapToolbar';
import {
  getSegmentNoteValidation,
  getSegmentNoteVisibleText
} from './segmentNoteLimits';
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

export type SegmentNoteProps = {
  segment: SourceSegment;
  sourceEntryId: string;
  workspaceRoot: string | null;
  busy: boolean;
  dirty: boolean;
  noteText: string;
  onNoteTextChange: (value: string) => void;
};

/** The record dialog and the full records workspace share one rich-text field. */
export function SegmentNoteEditor({ segment, sourceEntryId, workspaceRoot, busy, dirty, noteText, onNoteTextChange }: SegmentNoteProps) {
  const [visibleNoteText, setVisibleNoteText] = useState(() =>
    getSegmentNoteVisibleText(noteText)
  );
  const syncedSegmentUidRef = useRef<string | null>(segment.uid);
  const recovery = useEditRecovery({ root: workspaceRoot, dirty, ready: true,
    draft: { key: recoveryDraftKey('segment-note', sourceEntryId, logicalSegmentUid(segment)), kind: 'segment-note',
      label: `片段笔记 · 第 ${segment.page_idx + 1} 页`, ownerId: sourceEntryId, targetId: logicalSegmentUid(segment),
      scopeKey: `segment-records:${sourceEntryId}`, payload: { text: noteText } },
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
      NoteMarkdown,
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
          'segment-note-editor h-full min-h-0 overflow-x-hidden overflow-y-auto rounded-md border bg-background px-3 py-3 pb-8 text-sm leading-6 outline-none focus:border-ring focus:ring-2 focus:ring-ring/20 [&_blockquote]:border-l-4 [&_blockquote]:border-primary/40 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_h2]:mb-2 [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-semibold [&_hr]:my-3 [&_hr]:border-border [&_ol]:ml-5 [&_ol]:list-decimal [&_pre]:my-2 [&_ul]:ml-5 [&_ul]:list-disc'
      },
      transformPastedHTML: sanitizePastedNoteHtml
    },
    onUpdate: ({ editor: currentEditor }) => {
      setVisibleNoteText(currentEditor.getText());
      onNoteTextChange(currentEditor.getMarkdown());
    }
  });

  const noteValidation = getSegmentNoteValidation(visibleNoteText);
  useEffect(() => { editor?.setEditable(!busy && !recovery.loading && !recovery.pending, false); }, [editor, busy, recovery.loading, recovery.pending]);

  useEffect(() => {
    if (!editor) {
      return;
    }

    const segmentUid = segment.uid;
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

  return (
    <div data-guide="segment-editor" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <EditRecoveryNotice recovery={recovery} />
      <TipTapToolbar editor={editor} disabled={busy || recovery.loading || Boolean(recovery.pending)} />
      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden [&_.tiptap]:h-full">
        <EditorContent className="h-full min-h-0" editor={editor} />
        <div aria-live="polite" className={cn(
          'pointer-events-none absolute bottom-2 right-2 rounded bg-card/90 px-1 text-[11px] leading-4 shadow-sm',
          noteValidation.overLimit ? 'text-destructive' : 'text-muted-foreground'
        )}>
          {noteValidation.length} / {noteValidation.maxLength}
        </div>
      </div>
    </div>
  );
}

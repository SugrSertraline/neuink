import Link from '@tiptap/extension-link';
import { Table } from '@tiptap/extension-table';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TableRow from '@tiptap/extension-table-row';
import TaskItem from '@tiptap/extension-task-item';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import type { Editor } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { NoteMarkdown, NoteTaskList } from '../editor/NoteMarkdown';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import Placeholder from '@tiptap/extension-placeholder';
import UnderlineExtension from '@tiptap/extension-underline';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { GripVertical } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { cn } from '@/lib/utils';
import { PointerPreview } from '@/components/ui/pointer-preview';
import { noteOwnerKey } from '@/shared/lib/noteOwner';
import { useToast } from '@/shared/hooks/useToast';
import { EditRecoveryNotice } from '@/shared/components/EditRecoveryNotice';
import { getZoteroNoteOrigin, type ZoteroNoteOrigin } from '@/shared/ipc/zoteroApi';
import { NoteReviewBanner } from '@/modules/assistant/review/NoteReviewBanner';
import { ReadingExportDialog } from '@/modules/reader/export/ReadingExportDialog';
import type { NoteDocument, NoteOwner, SourceLink } from '@/shared/types/domain';

import { CalloutBlock } from '../editor/CalloutBlock';
import { DataTableNode } from '../editor/DataTableNode';
import { MathMarkdownInputRules } from '../editor/MathMarkdownInputRules';
import { MermaidDiagram } from '../editor/MermaidDiagram';
import { EditableBlockMath, EditableInlineMath } from '../editor/EditableMathNodes';
import { MarkdownTextStyle } from '../editor/MarkdownTextStyle';
import { copyNoteImage } from '../editor/noteImageClipboard';
import { NoteImage } from '../editor/NoteImage';
import {
  SourceLinkNode,
  type SourceLinkOpenTarget
} from '../editor/SourceLinkNode';
import { TableDeletionShortcuts } from '../editor/TableDeletionShortcuts';
import { sanitizePastedNoteHtml } from '../editor/pasteSanitizer';
import { insertStructuredMarkdownPaste } from '../editor/structuredMarkdownPaste';
import { canTriggerSlashMenu, MarkdownInsertMenu } from './MarkdownInsertMenu';
import { MarkdownNoteConflictPanel } from './MarkdownNoteConflictPanel';
import { MarkdownNoteHeader } from './MarkdownNoteHeader';
import { MarkdownNoteToolbar } from './MarkdownNoteToolbar';
import { NoteOutlineSidebar } from './NoteOutlineSidebar';
import { SourceLinksPanel } from './SourceLinksPanel';
import { NoteSourcesProvider } from '../NoteSourcesContext';
import { useNoteImageDrop } from './useNoteImageDrop';
import { useMarkdownBlockDrag } from './useMarkdownBlockDrag';
import {
  imagesFromTransfer,
  insertNoteImageIntoEditor,
  useMarkdownNoteImages
} from './useMarkdownNoteImages';
import { useMarkdownNoteFileActions } from './useMarkdownNoteFileActions';
import { useMarkdownNoteSession } from './useMarkdownNoteSession';
import { ZoteroNoteSaveDialog } from './ZoteroNoteSaveDialog';
import { useMarkdownSourceLinks } from './useMarkdownSourceLinks';
import {
  TableContextMenu,
  useMarkdownTableContextMenu
} from './useMarkdownTableContextMenu';

type InsertMenuState = {
  from: number;
  left: number;
  mode: 'slash' | 'toolbar';
  quickActions?: string[];
  top: number;
};

type MarkdownNoteEditorProps = {
  entryId: string;
  noteOwner?: NoteOwner;
  editorScopeKey?: string;
  onWritableChange?: (writable: boolean) => void;
  entryTitle?: string;
  fallbackTitle: string;
  noteId: string;
  refreshKey?: number;
  onLoadNote: () => Promise<NoteDocument>;
  onSaveNote: (
    title: string,
    markdown: string,
    links: SourceLink[],
    expectedRevision?: string | null
  ) => Promise<NoteDocument>;
  compact?: boolean;
  sourceLinkToInsert?: SourceLink | null;
  noteImageToInsert?: {
    alt?: string | null;
    id: string;
    markdownPath: string;
  } | null;
  pdfDocument?: PDFDocumentProxy | null;
  workspaceRoot?: string | null;
  onCreateSourceLinkFromPaste?: (sourceEntryId: string, segmentUid: string) => Promise<SourceLink>;
  onNoteImageInserted?: (imageId: string) => void;
  onSourceLinkInserted?: (link: SourceLink) => void;
  onOpenSourceLink?: (target: SourceLinkOpenTarget) => void;
};


export function MarkdownNoteEditor({
  entryId,
  noteOwner,
  editorScopeKey,
  onWritableChange,
  entryTitle,
  fallbackTitle,
  noteId,
  refreshKey = 0,
  onLoadNote,
  onSaveNote,
  compact = false,
  sourceLinkToInsert = null,
  noteImageToInsert = null,
  pdfDocument = null,
  workspaceRoot = null,
  onCreateSourceLinkFromPaste,
  onNoteImageInserted,
  onSourceLinkInserted,
  onOpenSourceLink
}: MarkdownNoteEditorProps) {
  const { notify } = useToast();
  const [exportOpen, setExportOpen] = useState(false);
  const [zoteroOrigin, setZoteroOrigin] = useState<ZoteroNoteOrigin | null>(null);
  const [zoteroSaveOpen, setZoteroSaveOpen] = useState(false);
  const [noteLinks, setNoteLinks] = useState<SourceLink[]>([]);
  const [insertMenu, setInsertMenu] = useState<InsertMenuState | null>(null);
  const suppressEditorUpdateRef = useRef(false);
  const handledNoteImageId = useRef<string | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const noteLinksRef = useRef<SourceLink[]>([]);
  const markEditorDirtyRef = useRef<() => void>(() => undefined);
  const onNoteImageInsertedRef = useRef(onNoteImageInserted);
  const onOpenSourceLinkRef = useRef(onOpenSourceLink);
  const pdfDocumentRef = useRef<PDFDocumentProxy | null>(pdfDocument);
  const pasteSourceLinkBusyRef = useRef(false);
  const pasteSourceLinkHandlerRef = useRef<(editor: Editor, text: string) => boolean>(
    () => false
  );
  const editorScrollRef = useRef<HTMLDivElement | null>(null);
  const editorBusyRef = useRef(false);
  const {
    imageImporting,
    insertImages,
    selectAndInsertImage
  } = useMarkdownNoteImages({ entryId, noteOwner, noteId, notify, workspaceRoot });
  // Recreating Tiptap for equivalent owner objects or new toast callbacks
  // loses the selection and may detach a view while a PDF crop is arriving.
  const imageActions = useRef({ insertImages, notify });
  imageActions.current = { insertImages, notify };
  const ownerKey = noteOwner ? noteOwnerKey(noteOwner) : entryId;

  useEffect(() => {
    onOpenSourceLinkRef.current = onOpenSourceLink;
  }, [onOpenSourceLink]);

  useEffect(() => {
    pdfDocumentRef.current = pdfDocument;
  }, [pdfDocument]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: false,
        underline: false,
        codeBlock: {
          HTMLAttributes: {
            class: 'rounded-md bg-muted px-3 py-2 font-mono text-xs'
          }
        }
      }),
      Link.configure({
        autolink: true,
        openOnClick: false
      }),
      NoteTaskList.configure({
        HTMLAttributes: {
          class: 'not-prose ml-0 list-none space-y-1 pl-0'
        }
      }),
      TaskItem.configure({
        nested: true,
        HTMLAttributes: {
          class: 'flex gap-2'
        }
      }),
      Table.configure({
        allowTableNodeSelection: true,
        resizable: false,
        HTMLAttributes: {
          class:
            'my-4 w-full overflow-hidden rounded-xl border border-border bg-card text-sm shadow-sm'
        }
      }),
      TableRow,
      TableHeader.configure({
        HTMLAttributes: {
          class:
            'border border-border bg-muted px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-foreground'
        }
      }),
      TableCell.configure({
        HTMLAttributes: {
          class: 'border border-border px-3 py-2 align-top'
        }
      }),
      TableDeletionShortcuts,
      CalloutBlock,
      DataTableNode,
      NoteImage.configure({
        entryId,
        noteOwner,
        noteId,
        workspaceRoot
      }),
      EditableBlockMath.configure({
        katexOptions: {
          strict: false,
          throwOnError: false
        }
      }),
      EditableInlineMath.configure({
        katexOptions: {
          strict: false,
          throwOnError: false
        }
      }),
      MathMarkdownInputRules,
      MermaidDiagram,
      NoteMarkdown,
      MarkdownTextStyle,
      Color.configure({ types: ['textStyle'] }),
      Highlight.configure({ multicolor: true }),
      SourceLinkNode.configure({
        getPdfDocument: () => pdfDocumentRef.current,
        onOpenSourceLink: onOpenSourceLink ? (target: SourceLinkOpenTarget) => {
          onOpenSourceLinkRef.current?.(target);
        } : null,
        snapshotAssetContext: {
          entryId,
          entryTitle,
          noteOwner,
          noteId,
          workspaceRoot
        }
      }),
      UnderlineExtension,
      Placeholder.configure({
        placeholder: '写下 Markdown 笔记、总结、问题，或带来源的判断...'
      })
    ],
    content: '',
    contentType: 'markdown',
    editorProps: {
      attributes: {
        class:
          'min-h-[520px] w-full min-w-0 max-w-none break-words [overflow-wrap:anywhere] rounded-md border bg-card py-3 pr-4 pl-10 text-sm leading-6 outline-none focus:border-ring focus:ring-2 focus:ring-ring/20 [&_.tableWrapper]:max-w-full [&_.tableWrapper]:overflow-x-auto [&_blockquote]:border-l-4 [&_blockquote]:border-primary/40 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_h1]:mb-3 [&_h1]:mt-1 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mb-2 [&_h3]:mt-3 [&_h3]:text-sm [&_h3]:font-semibold [&_hr]:my-4 [&_hr]:border-0 [&_hr]:border-t [&_hr]:border-dashed [&_hr]:border-border [&_img]:mx-auto [&_img]:h-auto [&_img]:max-w-full [&_ol]:ml-5 [&_ol]:list-decimal [&_pre]:my-2 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_table]:my-4 [&_tbody_tr:nth-child(even)]:bg-muted [&_td]:min-w-28 [&_th]:min-w-28 [&_ul:not([data-type=taskList])]:ml-5 [&_ul:not([data-type=taskList])]:list-disc [&_ul[data-type=taskList]_li]:items-start [&_ul[data-type=taskList]_li>label]:pt-0.5 [&_ul[data-type=taskList]_li>div]:min-w-0 [&_ul[data-type=taskList]_p]:m-0'
      },
      handleDOMEvents: {
        mouseup: (view, event) => {
          // Paste or typing can arrive before selectionchange. Trust a real
          // text caret on mouseup, leaving native ranges and widgets alone.
          if (event.button !== 0 || event.shiftKey || view.composing ||
              (event.target instanceof Element && event.target.closest('[contenteditable="false"]'))) return false;
          const { selection } = view.state;
          const caret = view.dom.ownerDocument.getSelection();
          if (!caret?.isCollapsed || !caret.focusNode || !view.dom.contains(caret.focusNode)) return false;
          const pos = view.posAtDOM(caret.focusNode, caret.focusOffset);
          if (selection.empty && selection.from === pos) return false;
          if (pos >= 0 && pos <= view.state.doc.content.size && view.state.doc.resolve(pos).parent.inlineContent) {
            view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
          }
          return false;
        },
        copy: (view, event) => {
          const { selection } = view.state;
          if (!(selection instanceof NodeSelection) || selection.node.type.name !== 'image') return false;
          const container = view.nodeDOM(selection.from);
          const image = container instanceof HTMLElement && container.querySelector('img');
          if (!image || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false;
          event.preventDefault();
          void copyNoteImage(image, imageActions.current.notify);
          return true;
        }
      },
      handleKeyDown: (view, event) => {
        if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey ||
            event.isComposing || view.composing || editorBusyRef.current || !canTriggerSlashMenu(view.state)) return false;
        const { from } = view.state.selection;
        window.requestAnimationFrame(() => {
          if (view.isDestroyed || editorBusyRef.current || !view.hasFocus()) return;
          const { selection, doc } = view.state;
          if (!selection.empty || selection.from !== from + 1 || doc.textBetween(from, from + 1) !== '/') return;
          const coords = view.coordsAtPos(selection.from);
          setInsertMenu({ from, left: coords.left, mode: 'slash', top: coords.bottom + 6 });
        });
        return false;
      },
      handlePaste: (_view, event) => {
        if (editorBusyRef.current || pasteSourceLinkBusyRef.current) {
          return false;
        }

        const targetEditor = editorRef.current;
        const images = imagesFromTransfer(event.clipboardData);
        if (images.length && workspaceRoot && targetEditor) {
          event.preventDefault();
          void imageActions.current.insertImages(targetEditor, images);
          return true;
        }

        const pastedText = event.clipboardData?.getData('text/plain') ?? '';
        if (targetEditor && pasteSourceLinkHandlerRef.current(targetEditor, pastedText)) {
          event.preventDefault();
          return true;
        }

        if (
          targetEditor &&
          insertStructuredMarkdownPaste(
            targetEditor,
            pastedText,
            event.clipboardData?.getData('text/html') || null
          )
        ) {
          event.preventDefault();
          return true;
        }

        return false;
      },
      transformPastedHTML: sanitizePastedNoteHtml
    }
  }, [entryId, noteId, ownerKey, workspaceRoot]);

  const {
    acceptRemoteConflict,
    recovery,
    runInsertionOnce,
    canEdit,
    cancelTitleEdit,
    changeVersion,
    conflict,
    conflictReadFailed,
    dirty,
    draftTitle,
    error,
    loadFailed,
    loading,
    markEditorDirty,
    overwriteRemoteConflict,
    reload,
    save,
    saveTitle,
    saving,
    startTitleEditing,
    takeOverEditing,
    title,
    titleEditing,
    updateDraftTitle
  } = useMarkdownNoteSession({
    editor,
    editorScopeKey,
    editorRef,
    entryId,
    fallbackTitle,
    noteId,
    noteLinksRef,
    onLoadNote,
    onSaveNote,
    refreshKey,
    setNoteLinks,
    suppressEditorUpdateRef,
    workspaceRoot
  });
  markEditorDirtyRef.current = markEditorDirty;
  useEffect(() => {
    setZoteroOrigin(null);
    setZoteroSaveOpen(false);
  }, [workspaceRoot, entryId, noteId]);
  useEffect(() => {
    if (!workspaceRoot) { setZoteroOrigin(null); return; }
    if (saving || loading) return;
    let cancelled = false;
    void getZoteroNoteOrigin(workspaceRoot, entryId, noteId)
      .then(origin => { if (!cancelled) setZoteroOrigin(origin); })
      .catch(() => { if (!cancelled) setZoteroOrigin(null); });
    return () => { cancelled = true; };
  }, [workspaceRoot, entryId, noteId, saving, loading, refreshKey, zoteroSaveOpen]);
  useEffect(() => {
    onWritableChange?.(canEdit && !loading && !loadFailed);
    return () => onWritableChange?.(false);
  }, [canEdit, loading, loadFailed, onWritableChange]);

  useNoteImageDrop(editorScrollRef, editor, loading || loadFailed || !canEdit || !workspaceRoot, insertImages, notify);

  const {
    dragHandle,
    dragState,
    handleBlockPointerDown,
    handleImagePointerDown,
    onPreviewReady,
    handleEditorMouseLeave,
    handleEditorMouseMove,
    handleEditorScroll: handleBlockDragScroll
  } = useMarkdownBlockDrag({ canEdit, editor, loadFailed, scrollRef: editorScrollRef });

  const {
    activeSourceLinks,
    locateSourceLink,
    setSourcePanelFilter,
    setSourcePanelOpen,
    sourcePanelFilter,
    sourcePanelFilters,
    sourcePanelOpen,
    visibleSourceLinks
  } = useMarkdownSourceLinks({
    runInsertionOnce,
    canEdit,
    changeVersion,
    editor,
    editorScrollRef,
    entryId,
    loadFailed,
    loading,
    markEditorDirtyRef,
    noteId,
    noteLinks,
    noteLinksRef,
    notify,
    onCreateSourceLinkFromPaste,
    onSourceLinkInserted,
    pasteSourceLinkBusyRef,
    pasteSourceLinkHandlerRef,
    setNoteLinks,
    sourceLinkToInsert,
    workspaceRoot
  });

  const {
    handleEditorContextMenu,
    handleEditorMouseDownCapture,
    runTableCommand,
    tableContextMenu,
    tableContextMenuRef
  } = useMarkdownTableContextMenu({ canEdit, editor, loadFailed });

  useEffect(() => {
    onNoteImageInsertedRef.current = onNoteImageInserted;
  }, [onNoteImageInserted]);

  useEffect(() => {
    editorBusyRef.current = loading || loadFailed || !canEdit;
  }, [canEdit, loadFailed, loading]);

  const closeInsertMenu = (restoreFocus = true) => {
    setInsertMenu(null);
    if (restoreFocus) editor?.commands.focus();
  };

  const openInsertMenuFromButton = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!editor || loading || loadFailed || !canEdit) {
      return;
    }

    if (insertMenu) return closeInsertMenu();
    const buttonRect = event.currentTarget.getBoundingClientRect();
    // The menu is portalled outside the toolbar's container queries. Read its visible
    // shortcuts only when opening, including when image tools replace text tools.
    const buttons = event.currentTarget.closest('[data-note-editor-toolbar]')?.querySelectorAll<HTMLElement>('[data-note-quick]');
    setInsertMenu({
      from: editor.state.selection.from,
      left: buttonRect.right,
      mode: 'toolbar',
      quickActions: Array.from(buttons ?? []).filter(button => button.getClientRects().length).map(button => button.dataset.noteQuick!),
      top: buttonRect.bottom + 6
    });
  };

  useEffect(() => {
    if (!editor || loading || loadFailed || !canEdit || !noteImageToInsert) {
      return;
    }
    if (handledNoteImageId.current === noteImageToInsert.id) {
      return;
    }

    // Mounting a React image node view during a React effect would force
    // a nested flush. Deliver once the current render has committed.
    let canceled = false;
    queueMicrotask(() => {
      if (canceled || editor.isDestroyed || !editor.isEditable || editorRef.current !== editor) return;
      const { id, markdownPath, alt } = noteImageToInsert;
      const inserted = runInsertionOnce(`image:${id}`, () => insertNoteImageIntoEditor(editor, markdownPath, alt));
      handledNoteImageId.current = id;
      if (!inserted) return;
      notify({ tone: 'success', title: '片段图片已插入', description: markdownPath });
      onNoteImageInsertedRef.current?.(id);
    });
    return () => { canceled = true; };
  }, [canEdit, editor, loadFailed, loading, noteImageToInsert, notify, runInsertionOnce]);

  const hasSaveConflict = Boolean(conflict || conflictReadFailed);
  const manualSave = () => {
    if (hasSaveConflict) return;
    if (zoteroOrigin && workspaceRoot) {
      setZoteroSaveOpen(true);
    } else void save();
  };
  const saveFromFocusedEditor = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      event.stopPropagation();
      if (!loading && !loadFailed && canEdit && !saving) {
        manualSave();
      }
    }
  };

  const { fileAction, openMarkdownFile, revealMarkdownFile, saveMarkdownAs } =
    useMarkdownNoteFileActions({
      noteOwner,
      dirty,
      editor,
      entryId,
      fallbackTitle,
      noteId,
      noteLinks,
      notify,
      save,
      title,
      workspaceRoot
    });

  // A zero-minimum column is needed on every nested grid. min-w-0 on the
  // container alone still lets long headers push the scroll owner offscreen.
  return (
    <NoteSourcesProvider root={workspaceRoot} links={noteLinks}>
    <div
      data-guide-note-save-state={loading ? 'loading' : error ? 'error' : saving ? 'saving' : dirty ? 'dirty' : canEdit ? 'saved' : 'read-only'}
      className={cn(
        'markdown-note-editor relative isolate grid h-full w-full min-h-0 min-w-0 max-w-full grid-cols-[auto_minmax(0,1fr)] grid-rows-[minmax(0,1fr)]',
        editorScopeKey && 'markdown-note-editor-embedded'
      )}
      onKeyDownCapture={saveFromFocusedEditor}
    >
      <NoteOutlineSidebar editor={editor} scrollRef={editorScrollRef} disabled={loading || loadFailed} />
      <section
        data-note-image-owner=""
        className={cn(
          'markdown-note-main grid min-h-0 min-w-0 grid-cols-1 gap-1.5',
          conflict
            ? 'grid-rows-[auto_auto_minmax(0,1fr)]'
            : 'grid-rows-[auto_minmax(0,1fr)]'
        )}
      >
        <div className="min-w-0">
        <EditRecoveryNotice recovery={recovery} />
        <NoteReviewBanner entryId={entryId} noteId={noteId} />
        <MarkdownNoteHeader
          canEdit={canEdit}
          canRedo={editor?.can().redo() ?? false}
          canUndo={editor?.can().undo() ?? false}
          compact={compact}
          dirty={dirty}
          draftTitle={draftTitle}
          entryTitle={entryTitle}
          error={error}
          hasSaveConflict={hasSaveConflict}
          conflictReadFailed={conflictReadFailed}
          fileAction={fileAction}
          loadFailed={loadFailed}
          loading={loading}
          saving={saving}
          zoteroSource={Boolean(zoteroOrigin)}
          title={title}
          titleEditing={titleEditing}
          workspaceAvailable={Boolean(workspaceRoot)}
          onCancelTitle={cancelTitleEdit}
          onCommitTitle={saveTitle}
          onDraftTitleChange={updateDraftTitle}
          onOpenFile={() => void openMarkdownFile()}
          onRedo={() => editor?.chain().focus().redo().run()}
          onReload={reload}
          onRevealFile={() => void revealMarkdownFile()}
          onSave={manualSave}
          onSaveAs={() => void saveMarkdownAs()}
          onExport={noteOwner?.kind === 'daily' ? undefined : () => setExportOpen(true)}
          onStartTitleEdit={startTitleEditing}
          onTakeOver={takeOverEditing}
          onUndo={() => editor?.chain().focus().undo().run()}
        />
        {zoteroOrigin ? <p role="status" className="border-b border-border px-3 py-1 text-xs text-muted-foreground">Zotero 来源笔记 · {dirty || zoteroOrigin.local_modified ? '本地改稿，尚未写回 Zotero；保存到本地不会触发来源更新提醒。' : '本地副本；Zotero 来源发生变化时才会提示更新。'} 通过保存菜单可比较并确认写回。</p> : null}
        </div>
        <ReadingExportDialog entryId={entryId} tagId={noteOwner?.kind === 'tag_reading' ? noteOwner.tag_id : undefined} entryTitle={entryTitle ?? fallbackTitle} workspaceRoot={workspaceRoot} noteId={noteId} open={exportOpen} onOpenChange={setExportOpen} />
        {zoteroOrigin && workspaceRoot && <ZoteroNoteSaveDialog key={`${workspaceRoot}:${entryId}:${noteId}`} open={zoteroSaveOpen} onOpenChange={setZoteroSaveOpen}
          root={workspaceRoot} entryId={entryId} noteId={noteId} origin={zoteroOrigin} getHtml={() => editor?.getHTML() ?? null} onSaveLocal={() => save({ quiet: true })} />}
        {conflict ? (
          <MarkdownNoteConflictPanel
            conflict={conflict}
            saving={saving}
            onAcceptRemote={acceptRemoteConflict}
            onOverwriteRemote={() => void overwriteRemoteConflict()}
            onSaveAs={() => void saveMarkdownAs()}
          />
        ) : null}
        <div
          className={cn(
            'grid min-h-0 min-w-0 grid-cols-1',
            sourcePanelOpen && activeSourceLinks.length > 0
              ? 'grid-rows-[auto_auto_minmax(0,1fr)]'
              : 'grid-rows-[auto_minmax(0,1fr)]'
          )}
        >
          <MarkdownNoteToolbar
            activeSourceCount={activeSourceLinks.length}
            disabled={loading || loadFailed || !canEdit}
            editor={editor}
            imageBusy={imageImporting}
            imageDisabled={!workspaceRoot}
            insertMenuOpen={Boolean(insertMenu)}
            sourcePanelOpen={sourcePanelOpen}
            onInsertImage={() => void selectAndInsertImage(editor)}
            onOpenInsertMenu={openInsertMenuFromButton}
            onToggleSourcePanel={() => setSourcePanelOpen((open) => !open)}
          />
          {sourcePanelOpen && activeSourceLinks.length > 0 ? (
            <SourceLinksPanel
              filters={sourcePanelFilters}
              links={visibleSourceLinks}
              selectedFilter={sourcePanelFilter}
              totalCount={activeSourceLinks.length}
              onFilterChange={setSourcePanelFilter}
              onLocate={locateSourceLink}
              onOpenSourceLink={onOpenSourceLink}
            />
          ) : null}
          <div
            ref={editorScrollRef}
            className="markdown-note-scroll relative w-full min-h-0 min-w-0 max-w-full overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
            onContextMenu={handleEditorContextMenu}
            onPointerDownCapture={handleImagePointerDown}
            onMouseDownCapture={handleEditorMouseDownCapture}
            onMouseLeave={handleEditorMouseLeave}
            onMouseMove={handleEditorMouseMove}
            onScroll={() => {
              handleBlockDragScroll();
              setInsertMenu(null);
            }}
          >
                {insertMenu && <MarkdownInsertMenu
                  anchor={insertMenu}
                  disabled={loading || loadFailed || !canEdit}
                  editor={editor}
                  imageDisabled={!workspaceRoot}
                  imageBusy={imageImporting}
                  insertAt={insertMenu.from}
                  shouldDeleteTrigger={insertMenu.mode === 'slash'}
                  onClose={closeInsertMenu}
                  onInsertImage={() => void selectAndInsertImage(editor)}
                />}
                {dragHandle && !dragState && !loading && canEdit && !loadFailed ? (
                  <div
                    className="pointer-events-none absolute z-10 border border-primary/10 bg-primary/[0.025] shadow-[0_1px_6px_rgba(15,23,42,0.04)] transition-[top] duration-100"
                    style={{
                      height: dragHandle.height,
                      left: dragHandle.left,
                      top: dragHandle.highlightTop,
                      width: dragHandle.width
                    }}
                  />
                ) : null}
                {dragState?.dropAllowed ? (
                  <>
                    <div
                      className="pointer-events-none absolute inset-x-1 z-20 h-0.5 rounded-full bg-primary"
                      style={{ top: dragState.lineTop }}
                    />
                    <PointerPreview anchor={dragState.anchor} width={156} onMoveReady={onPreviewReady}
                      inert aria-hidden="true" className="flex items-center gap-2 p-1.5 text-xs">
                      {dragState.image ? <img src={dragState.image} alt="" className="h-9 w-12 rounded object-contain" /> : <GripVertical className="size-3 shrink-0" />}
                      <span className="truncate">{dragState.label}</span>
                    </PointerPreview>
                  </>
                ) : null}
                {dragHandle && !loading && canEdit && !loadFailed ? (
                  <button
                    aria-label="拖动排序当前块"
                    className={cn(
                      'absolute left-2.5 z-20 flex size-6 cursor-grab select-none touch-none items-center justify-center rounded-md border border-transparent bg-background/80 text-muted-foreground/75 transition hover:border-border hover:bg-background hover:text-foreground',
                      dragState && 'cursor-grabbing scale-105 border-border bg-background text-foreground shadow-sm'
                    )}
                    data-block-drag-handle="true"
                    style={{ top: dragState ? dragState.lineTop - 12 : dragHandle.top }}
                    type="button"
                    onPointerDown={handleBlockPointerDown}
                  >
                    <GripVertical size={12} aria-hidden="true" />
                  </button>
                ) : null}
                <EditorContent
                  className={cn(
                    'w-full min-w-0 max-w-full',
                    compact &&
                      '[&_.tiptap]:min-h-[360px] [&_.tiptap]:py-3 [&_.tiptap]:pr-3 [&_.tiptap]:pl-8'
                  )}
                  editor={editor}
                />
          </div>
          {tableContextMenu
            ? createPortal(
                <TableContextMenu
                  ref={tableContextMenuRef}
                  left={tableContextMenu.left}
                  top={tableContextMenu.top}
                  onRun={runTableCommand}
                />,
                document.body
              )
            : null}
        </div>
      </section>
    </div>
    </NoteSourcesProvider>
  );
}

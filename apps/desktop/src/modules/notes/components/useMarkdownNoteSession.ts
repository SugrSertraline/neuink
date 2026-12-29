import type { Editor } from '@tiptap/core';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { onCloudLibraryChanged } from '@/shared/ipc/cloudAccountApi';
import { useToast } from '@/shared/hooks/useToast';
import type { NoteDocument, SourceLink } from '@/shared/types/domain';
import { registerSegmentEditorCloseHandler, setSegmentEditorDirty } from '@/modules/reader/components/segmentEditorDirtyRegistry';
import { registerMarkdownNoteSaveHandler, setMarkdownNoteDirty } from '../editor/noteDirtyRegistry';
import { getSharedNoteSession, retainSharedNoteSession, type NoteConflict, type NoteSaveOptions } from '../editor/sharedNoteSession';
import { useEditRecovery } from '@/shared/hooks/useEditRecovery';
import { checkpointEditRecovery, isRecoveryExit, recoveryDraftKey } from '@/shared/lib/editRecovery';

export type MarkdownNoteConflict = NoteConflict;
type SessionOptions = {
  editorScopeKey?: string;
  editor: Editor | null;
  editorRef: MutableRefObject<Editor | null>;
  entryId: string;
  fallbackTitle: string;
  noteId: string;
  noteLinksRef: MutableRefObject<SourceLink[]>;
  onLoadNote: () => Promise<NoteDocument>;
  onSaveNote: (title: string, markdown: string, links: SourceLink[], revision?: string | null) => Promise<NoteDocument>;
  refreshKey: number;
  setNoteLinks: Dispatch<SetStateAction<SourceLink[]>>;
  suppressEditorUpdateRef: MutableRefObject<boolean>;
  workspaceRoot: string | null;
};

export function useMarkdownNoteSession({ editorScopeKey, editor, editorRef, entryId, fallbackTitle, noteId,
  noteLinksRef, onLoadNote, onSaveNote, refreshKey, setNoteLinks, suppressEditorUpdateRef, workspaceRoot }: SessionOptions) {
  const { notify } = useToast();
  const key = JSON.stringify([workspaceRoot, entryId, noteId]);
  const session = useMemo(() => getSharedNoteSession(key, workspaceRoot, fallbackTitle), [key]);
  session.configure({ load: onLoadNote, save: onSaveNote });
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const [titleEditing, setTitleEditing] = useState(false);
  const originalTitle = useRef(fallbackTitle);
  const suppressTitleBlur = useRef(false);
  const owner = useRef('note-view-' + crypto.randomUUID()).current;
  // Recovery broadcasts rerender all views. Only a new note state should schedule
  // a checkpoint, otherwise two scopes can continually overwrite each other's draft.
  const draft = useMemo(() => {
    const payload = session.recoverySnapshot();
    return payload ? { key: recoveryDraftKey('note', entryId, noteId), kind: 'note' as const, label: state.title,
      ownerId: entryId, targetId: noteId, scopeKey: editorScopeKey ?? `note:${entryId}:${noteId}`, payload } : null;
  }, [session, state, entryId, noteId, editorScopeKey]);
  const recovery = useEditRecovery({ root: workspaceRoot, dirty: state.dirty, ready: !state.loading && !state.loadFailed, draft,
    restore: draft => session.restoreRecovery(draft.payload) });
  const recoveryRef = useRef(recovery); recoveryRef.current = recovery;

  useEffect(() => retainSharedNoteSession(key, session), [key, session]);
  useEffect(() => {
    editorRef.current = editor;
    if (!editor) return;
    const detach = session.attach({ editor, links: () => noteLinksRef.current, updateLinks: links => {
      noteLinksRef.current = links; setNoteLinks(links);
    } });
    return () => { detach(); if (editorRef.current === editor) editorRef.current = null; };
  }, [session, editor, editorRef, noteLinksRef, setNoteLinks]);
  useEffect(() => { void session.load(true); }, [session, refreshKey]);
  useEffect(() => {
    if (!workspaceRoot) return;
    return onCloudLibraryChanged(workspaceRoot, () => { void session.load(true); }, () => {
      notify({ tone: 'danger', title: '同步后的笔记刷新通知不可用，请重新打开笔记' });
    });
  }, [workspaceRoot, session, notify]);
  useEffect(() => { editor?.setEditable(!state.loading && !state.loadFailed && !recovery.loading && !recovery.pending, false); }, [editor, state.loading, state.loadFailed, recovery.loading, recovery.pending]);

  const save = async (options: NoteSaveOptions = {}) => {
    const success = await session.save(options);
    if (!options.quiet) {
      const current = session.getSnapshot();
      if (success) notify({ tone: 'success', title: '笔记已保存', description: current.title });
      else if (current.error) notify({ tone: 'danger', title: current.conflict || current.conflictReadFailed ? '版本冲突' : '保存失败', description: current.error });
    }
    return success;
  };
  const saveRef = useRef(save); saveRef.current = save;
  useEffect(() => registerMarkdownNoteSaveHandler(entryId, noteId, owner, () => saveRef.current({ quiet: true })), [entryId, noteId, owner]);
  useEffect(() => {
    const update = () => { const s = session.getSnapshot(); setMarkdownNoteDirty(entryId, noteId, owner, s.dirty || s.saving); };
    update(); const unsubscribe = session.subscribe(update);
    return () => { unsubscribe(); setMarkdownNoteDirty(entryId, noteId, owner, false); };
  }, [entryId, noteId, owner, session]);
  useEffect(() => {
    const scope = editorScopeKey ?? `note:${entryId}:${noteId}`;
    const unregister = registerSegmentEditorCloseHandler(scope, owner, {
      label: () => `文档笔记 · ${session.getSnapshot().title}`,
      reveal: () => editorRef.current?.commands.focus(), recovery: () => recoveryRef.current.reference,
      isBusy: () => session.getSnapshot().saving,
      checkpoint: () => {
        const reference = recoveryRef.current.reference, payload = session.recoverySnapshot();
        if (reference && payload && session.getSnapshot().dirty) checkpointEditRecovery(reference.root, {
          key: reference.key, kind: 'note', label: session.getSnapshot().title, ownerId: entryId, targetId: noteId, scopeKey: scope, payload });
      },
      save: () => saveRef.current({ quiet: true }), discard: () => { session.discard(); recoveryRef.current.discard(); setTitleEditing(false); },
      isDirty: () => { const s = session.getSnapshot(); return s.dirty || s.saving; }
    });
    return () => { unregister(); setSegmentEditorDirty(scope, owner, false); };
  }, [editorScopeKey, entryId, noteId, owner, session]);
  useEffect(() => {
    const scope = editorScopeKey ?? `note:${entryId}:${noteId}`;
    const update = () => { const s = session.getSnapshot(); setSegmentEditorDirty(scope, owner, s.dirty || s.saving); };
    update(); const unsubscribe = session.subscribe(update);
    return () => { unsubscribe(); setSegmentEditorDirty(scope, owner, false); };
  }, [editorScopeKey, entryId, noteId, owner, session]);
  useEffect(() => {
    if (!state.dirty || state.loading || state.loadFailed || state.saving || state.error || state.conflict || recovery.recovered || recovery.pending || recovery.loading) return;
    const timeout = window.setTimeout(() => void session.save({ quiet: true }), 1000);
    return () => window.clearTimeout(timeout);
  }, [session, state, recovery.recovered, recovery.pending, recovery.loading]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      const current = session.getSnapshot();
      if (!isRecoveryExit() && (current.dirty || current.saving)) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [session]);

  return {
    recovery,
    runInsertionOnce: session.runInsertionOnce,
    acceptRemoteConflict: () => { session.acceptRemote(); setTitleEditing(false); },
    canEdit: !state.loadFailed && !recovery.loading && !recovery.pending,
    cancelTitleEdit: () => { suppressTitleBlur.current = true; session.setTitle(originalTitle.current); setTitleEditing(false); },
    changeVersion: state.version,
    conflict: state.conflict,
    conflictReadFailed: state.conflictReadFailed,
    dirty: state.dirty,
    draftTitle: state.title,
    error: state.error,
    loadFailed: state.loadFailed,
    loading: state.loading,
    markEditorDirty: () => { if (!suppressEditorUpdateRef.current) session.changed(); },
    overwriteRemoteConflict: () => session.save({ expectedRevisionOverride: session.getSnapshot().conflict?.remote.revision }),
    reload: () => session.load(true),
    save,
    saveTitle: () => {
      if (suppressTitleBlur.current) { suppressTitleBlur.current = false; return; }
      session.setTitle(session.getSnapshot().title.trim() || '未命名笔记'); setTitleEditing(false);
    },
    saving: state.saving,
    startTitleEditing: () => { originalTitle.current = session.getSnapshot().title; setTitleEditing(true); },
    takeOverEditing: () => { /* All views edit the same session; no takeover is necessary. */ },
    title: state.title,
    titleEditing,
    updateDraftTitle: (value: string) => session.setTitle(value)
  };
}

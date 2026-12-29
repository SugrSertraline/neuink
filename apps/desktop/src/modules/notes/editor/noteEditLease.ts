export interface NoteEditDraft {
  markdown: string;
  title: string;
  revision: number;
}

const drafts = new Map<string, NoteEditDraft>();
const key = (entryId: string, noteId: string) => `${entryId}:${noteId}`;

export function publishNoteEditDraft(
  entryId: string,
  noteId: string,
  markdown: string,
  title: string
) {
  const noteKey = key(entryId, noteId);
  const current = drafts.get(noteKey);
  if (current?.markdown === markdown && current.title === title) return;
  drafts.set(noteKey, { markdown, title, revision: (current?.revision ?? 0) + 1 });
}
export function clearNoteEditDraft(entryId: string, noteId: string) {
  drafts.delete(key(entryId, noteId));
}
export const getNoteEditDraft = (entryId: string, noteId: string) => drafts.get(key(entryId, noteId)) ?? null;
export const getNoteEditDraftRevision = (entryId: string, noteId: string) => drafts.get(key(entryId, noteId))?.revision ?? 0;

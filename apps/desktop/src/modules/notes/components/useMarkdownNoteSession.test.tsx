// @vitest-environment jsdom
import { useRef, useState } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { afterEach, expect, it, vi } from 'vitest';
import type { SourceLink } from '@/shared/types/domain';
import { editRecoveryVersion, flushEditRecovery } from '@/shared/lib/editRecovery';
import { NoteMarkdown } from '../editor/NoteMarkdown';
import { useMarkdownNoteSession } from './useMarkdownNoteSession';

const write = vi.hoisted(() => vi.fn(async (_root: string, _draft: unknown) => {}));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }));
vi.mock('@/shared/ipc/editRecoveryApi', () => ({
  readEditRecovery: async () => ({ drafts: [], unreadable: 0 }),
  writeEditRecovery: write, removeEditRecovery: vi.fn(),
}));
vi.mock('@/shared/ipc/cloudAccountApi', () => ({ onCloudLibraryChanged: vi.fn() }));
vi.mock('@/shared/hooks/useToast', () => ({ useToast: () => ({ notify: vi.fn() }) }));

const root = 'test-note-recovery';
const note = { note_id: 'doc', title: 'Note', markdown: 'Base', links: [], revision: '1' };
const editors: Editor[] = [];
afterEach(() => { cleanup(); editors.splice(0).forEach(editor => editor.destroy()); });

it('does not bounce a shared recovery draft between the note and parallel-reading views on input', async () => {
  let renders = 0;
  function View({ scope, editor }: { scope: string; editor: Editor }) {
    if (++renders > 40) throw new Error('A single keystroke repeatedly re-rendered both note views');
    const [, setNoteLinks] = useState<SourceLink[]>([]);
    const { canEdit, loading } = useMarkdownNoteSession({
      editor, editorScopeKey: scope, editorRef: useRef(null), entryId: 'e', noteId: 'doc',
      noteLinksRef: useRef<SourceLink[]>([]), workspaceRoot: root, setNoteLinks,
      suppressEditorUpdateRef: useRef(false), refreshKey: 0, fallbackTitle: 'Note',
      onLoadNote: async () => note, onSaveNote: async () => note,
    });
    return <span>{!loading && canEdit ? 'ready' : 'loading'}</span>;
  }
  for (let i = 0; i < 2; i++) editors.push(new Editor({ extensions: [StarterKit, NoteMarkdown] }));
  const ui = render(<><View editor={editors[0]} scope="note:e:doc" />
    <View editor={editors[1]} scope="tag-reading:abc/note:e:doc" /></>);
  await waitFor(() => expect(ui.getAllByText('ready')).toHaveLength(2));
  const before = editRecoveryVersion();
  act(() => { editors[0].commands.insertContentAt(5, 'x'); });
  expect(editors[1].getText()).toBe('Basex');
  expect(editRecoveryVersion() - before).toBeLessThanOrEqual(2);
  for (let i = 0; i < 12; i++) {
    renders = 0;
    act(() => { editors[i % 2].commands.insertContentAt(6 + i, 'y'); });
  }
  expect(editors[0].getText()).toBe(editors[1].getText());
  await act(async () => { await flushEditRecovery(root); });
  expect(write).toHaveBeenCalledTimes(1);
  expect(write.mock.calls[0][1]).toMatchObject({ payload: { markdown: 'Basex' + 'y'.repeat(12) } });
});

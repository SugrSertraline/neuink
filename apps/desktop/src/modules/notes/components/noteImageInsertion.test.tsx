// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import StarterKit from '@tiptap/starter-kit';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { insertNoteImageIntoEditor, useMarkdownNoteImages } from './useMarkdownNoteImages';

const api = vi.hoisted(() => ({ pick: vi.fn(), importFile: vi.fn(), saveBytes: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: api.pick }));
vi.mock('@/shared/ipc/noteOwnerApi', () => ({ importOwnedNoteAsset: api.importFile, saveOwnedNoteAssetBytes: api.saveBytes }));

let editor: Editor;
afterEach(() => { cleanup(); editor.destroy(); vi.resetAllMocks(); });
function setup() {
  editor = new Editor({ extensions: [StarterKit, Image], content: '<p>First</p><p>Last</p>' });
  editor.commands.setTextSelection(6);
  const notify = vi.fn(() => 'notification');
  const hook = renderHook(() => useMarkdownNoteImages({ entryId: 'a', noteId: 'n', workspaceRoot: 'demo', notify }));
  return { ...hook, notify };
}

it('inserts every picked image at the original paragraph even after the user types elsewhere', async () => {
  const { result } = setup();
  api.pick.mockResolvedValue(['one.png', 'two.jpg']);
  api.importFile.mockImplementation(async (_root, _owner, _note, path) => ({ markdown_path: 'assets/' + path }));
  await act(async () => {
    const pending = result.current.selectAndInsertImage(editor);
    editor.commands.setTextSelection(12);
    editor.commands.insertContent('!');
    await pending;
  });
  expect(api.pick).toHaveBeenCalledWith(expect.objectContaining({ multiple: true }));
  expect(editor.state.doc.content.content.map(node => node.attrs.src ?? node.textContent)).toEqual([
    'First', 'assets/one.png', 'assets/two.jpg', 'Last!'
  ]);
  expect(editor.state.selection.$from.parent.textContent).toBe('Last!');
  editor.commands.undo();
  expect(editor.state.doc.textContent).toBe('FirstLast!');
  expect(editor.state.doc.childCount).toBe(2);
});

it('does not write a pending import into a closed or read-only editor', async () => {
  const { result } = setup();
  api.pick.mockResolvedValue('one.png');
  api.importFile.mockResolvedValue({ markdown_path: 'assets/one.png' });
  await act(async () => {
    const pending = result.current.selectAndInsertImage(editor);
    editor.setEditable(false);
    await pending;
  });
  expect(editor.state.doc.childCount).toBe(2);
});

it('preserves successful images when another item fails and reports the partial failure', async () => {
  const { result, notify } = setup();
  api.pick.mockResolvedValue(['broken.png', 'two.jpg']);
  api.importFile.mockRejectedValueOnce(new Error('invalid')).mockResolvedValueOnce({ markdown_path: 'assets/two.jpg' });
  await act(async () => { await result.current.selectAndInsertImage(editor); });
  expect(editor.getJSON().content?.[1].attrs?.src).toBe('assets/two.jpg');
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'danger' }));
});

it('appends after a selected image and preserves the order of consecutive pastes', async () => {
  const { result } = setup();
  editor.commands.setContent('<img src="existing.png" /><p>Last</p>');
  editor.commands.setNodeSelection(0);
  api.importFile.mockImplementation(async (_root, _owner, _note, path) => ({ markdown_path: path }));
  await act(async () => {
    await Promise.all([
      result.current.insertImages(editor, ['first.png']),
      result.current.insertImages(editor, ['second.png'])
    ]);
  });
  expect(editor.state.doc.content.content.map(node => node.attrs.src ?? node.textContent))
    .toEqual(['existing.png', 'first.png', 'second.png', 'Last']);
});

it('keeps the selected picture when inserting a PDF crop from the reader', () => {
  setup();
  editor.commands.setContent('<img src="first.png" /><p>Last</p>');
  editor.commands.setNodeSelection(0);
  insertNoteImageIntoEditor(editor, 'assets/crop.png', '图 2');
  expect(editor.state.doc.child(0).attrs.src).toBe('first.png');
  expect(editor.state.doc.child(1).attrs).toMatchObject({ src: 'assets/crop.png', alt: '图 2' });
  editor.commands.undo();
  expect(editor.state.doc.childCount).toBe(2);
});

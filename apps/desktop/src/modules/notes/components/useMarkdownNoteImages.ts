import { open as openDialog } from '@tauri-apps/plugin-dialog';
import type { Editor, EditorEvents } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection } from '@tiptap/pm/state';
import { useCallback, useRef, useState } from 'react';

import { NOTE_IMAGE_EXTENSIONS, isNoteImagePath } from '@/shared/lib/noteImageDrop';
import type { ToastContextValue } from '@/shared/hooks/useToast';
import { importOwnedNoteAsset, saveOwnedNoteAssetBytes } from '@/shared/ipc/noteOwnerApi';
import type { NoteOwner } from '@/shared/types/domain';

export function imagesFromTransfer(data: DataTransfer | null): File[] {
  if (!data) return [];
  const isImage = (file: File) => file.type.startsWith('image/') || (!file.type && isNoteImagePath(file.name));
  const files = Array.from(data.files ?? []).filter(isImage);
  if (files.length) return files;
  return Array.from(data.items ?? []).flatMap(item => {
    const file = item.kind === 'file' && item.getAsFile();
    return file && isImage(file) ? [file] : [];
  });
}

type ImageInput = File | string;
type ImageSource = ImageInput[] | (() => Promise<ImageInput[]>);

export async function fileToBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return window.btoa(binary);
}

type ImageAttributes = { src: string; alt: string };

function insertionRange(editor: Editor) {
  const selection = editor.state.selection;
  // Inserting while a block is selected must not remove that block.
  return { from: selection instanceof NodeSelection ? selection.to : selection.from, to: selection.to };
}

function insertImportedImages(
  editor: Editor,
  images: ImageAttributes[],
  range: { from: number; to: number },
  updateSelection: boolean
) {
  return editor.chain()
    .command(({ tr }) => { closeHistory(tr); return true; })
    .insertContentAt(range, images.map(attrs => ({ type: 'image', attrs })), { updateSelection })
    .run();
}

export function insertNoteImageIntoEditor(editor: Editor, markdownPath: string, alt?: string | null) {
  if (editor.isDestroyed || !editor.isEditable) return;
  if (insertImportedImages(editor, [{ src: markdownPath, alt: alt ?? '' }], insertionRange(editor), true)) {
    editor.commands.focus();
  }
}

export function imageAltFromPath(path: string) {
  const fileName = path.split(/[\\/]/).pop() || '图片';
  return fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || '图片';
}

export function useMarkdownNoteImages({
  entryId,
  noteOwner,
  noteId,
  notify,
  workspaceRoot
}: {
  entryId: string;
  noteOwner?: NoteOwner;
  noteId: string;
  notify: ToastContextValue['notify'];
  workspaceRoot?: string | null;
}) {
  const [imageImporting, setImageImporting] = useState(false);
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);

  const insertImages = useCallback((editor: Editor, source: ImageSource, dropPosition?: number) => {
    if (editor.isDestroyed || !editor.isEditable || !workspaceRoot) {
      notify({ tone: 'danger', title: '请在可编辑的资料库笔记中插入图片' });
      return Promise.resolve();
    }
    let { from, to } = dropPosition === undefined
      ? insertionRange(editor)
      : { from: dropPosition, to: dropPosition };
    let canceled = false;
    const track = ({ transaction }: EditorEvents['transaction']) => {
      if (!transaction.docChanged) return;
      const left = transaction.mapping.mapResult(from, 1);
      const right = from === to ? left : transaction.mapping.mapResult(to, -1);
      if (left.deletedAcross || right.deletedAcross || left.pos > right.pos) canceled = true;
      from = left.pos;
      to = right.pos;
    };
    editor.on('transaction', track);
    const writable = () => !canceled && !editor.isDestroyed && editor.isEditable;
    const owner = noteOwner ?? { kind: 'entry' as const, entry_id: entryId };
    pending.current++;
    setImageImporting(true);
    const run = async () => {
      try {
        if (!writable()) return;
        const inputs = typeof source === 'function' ? await source() : source;
        if (!inputs.length) return;
        const images: ImageAttributes[] = [];
        let failed = 0;
        for (const image of inputs) {
          if (!writable()) return;
          try {
            const name = typeof image === 'string' ? image : image.name;
            const imported = typeof image === 'string'
              ? await importOwnedNoteAsset(workspaceRoot, owner, noteId, image)
              : await saveOwnedNoteAssetBytes(workspaceRoot, owner, noteId,
                  image.type || 'image/' + name.split('.').pop()!.toLowerCase().replace(/^jpg$/, 'jpeg'),
                  await fileToBase64(image), name || null);
            images.push({ src: imported.markdown_path, alt: imageAltFromPath(name) });
          } catch { failed++; }
        }
        if (!writable()) return;
        if (images.length) {
          const current = editor.state.selection;
          const follow = dropPosition !== undefined || (current.from === from && current.to === to);
          const inserted = insertImportedImages(editor, images, { from, to }, follow);
          if (!inserted) throw new Error('无法在当前位置插入图片。');
          if (follow && (dropPosition !== undefined || editor.isFocused)) editor.commands.focus(undefined, { scrollIntoView: false });
        }
        if (failed) notify({ tone: 'danger', title: images.length ? '部分图片未能插入' : '图片插入失败',
          description: `已插入 ${images.length} 张，失败 ${failed} 张。请检查文件格式和大小。` });
      } catch (error) {
        if (!editor.isDestroyed) notify({ tone: 'danger', title: '图片插入失败',
          description: error instanceof Error ? error.message : String(error) });
      } finally {
        editor.off('transaction', track);
        pending.current--;
        if (!pending.current) setImageImporting(false);
      }
    };
    queue.current = queue.current.then(run, run);
    return queue.current;
  }, [entryId, noteId, noteOwner, notify, workspaceRoot]);

  const selectAndInsertImage = useCallback((editor: Editor | null) => {
    if (!editor || pending.current) return;
    return insertImages(editor, async () => {
      const chosen = await openDialog({ multiple: true, filters: [{ name: '图片', extensions: NOTE_IMAGE_EXTENSIONS }] });
      return chosen ? (Array.isArray(chosen) ? chosen : [chosen]) : [];
    });
  }, [insertImages]);

  return { imageImporting, insertImages, selectAndInsertImage };
}

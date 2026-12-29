import type { Editor } from '@tiptap/core';
import { useEffect, type RefObject } from 'react';

import type { ToastContextValue } from '@/shared/hooks/useToast';
import { registerNoteImageDrop } from '@/shared/lib/noteImageDrop';
import { resolveDropTarget } from './markdownNoteEditorSupport';
import { imagesFromTransfer, type useMarkdownNoteImages } from './useMarkdownNoteImages';

export function useNoteImageDrop(
  scrollRef: RefObject<HTMLDivElement | null>,
  editor: Editor | null,
  disabled: boolean,
  insertImages: ReturnType<typeof useMarkdownNoteImages>['insertImages'],
  notify: ToastContextValue['notify']
) {
  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll || !editor) return;
    const clear = () => { delete scroll.dataset.imageDrop; };
    const receive = (files: string[] | File[], clientY: number) => {
      clear();
      if (disabled || editor.isDestroyed || !editor.isEditable) {
        notify({ tone: 'info', title: '当前笔记暂时无法插入图片' });
        return;
      }
      const children = Array.from(editor.view.dom.children).filter((child): child is HTMLElement => child instanceof HTMLElement);
      const target = resolveDropTarget(children, clientY);
      const { doc } = editor.state;
      const index = Math.min(target?.targetIndex ?? doc.childCount, doc.childCount);
      void insertImages(editor, files, doc.resolve(0).posAtIndex(index));
    };
    const unregister = registerNoteImageDrop(scroll, receive);
    const over = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files') || editor.isDestroyed || editor.view.dragging) return;
      const items = Array.from(event.dataTransfer.items);
      if (items.length && !items.some(item => item.kind === 'file' && (!item.type || item.type.startsWith('image/')))) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
      if (!disabled) scroll.dataset.imageDrop = 'true';
    };
    const leave = (event: DragEvent) => {
      if (!(event.relatedTarget instanceof Node && scroll.contains(event.relatedTarget))) clear();
    };
    const drop = (event: DragEvent) => {
      clear();
      if (editor.isDestroyed || editor.view.dragging) return;
      const files = imagesFromTransfer(event.dataTransfer);
      if (!files.length || files.length < (event.dataTransfer?.files.length ?? 0)) return;
      event.preventDefault();
      event.stopPropagation();
      receive(files, event.clientY);
    };
    scroll.addEventListener('dragover', over, true);
    scroll.addEventListener('dragleave', leave, true);
    scroll.addEventListener('drop', drop, true);
    return () => {
      unregister();
      clear();
      scroll.removeEventListener('dragover', over, true);
      scroll.removeEventListener('dragleave', leave, true);
      scroll.removeEventListener('drop', drop, true);
    };
  }, [scrollRef, editor, disabled, insertImages, notify]);
}

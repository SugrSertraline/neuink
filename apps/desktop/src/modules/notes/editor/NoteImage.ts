import { convertFileSrc } from '@tauri-apps/api/core';
import Image from '@tiptap/extension-image';
import { ReactNodeViewRenderer } from '@tiptap/react';

import { NoteImageView } from './NoteImageView';
import type { NoteOwner } from '@/shared/types/domain';

export type NoteImageOptions = {
  entryId: string;
  noteOwner?: NoteOwner;
  noteId: string;
  workspaceRoot?: string | null;
};

type ImageAttrs = {
  alt?: string | null;
  src?: string | null;
  title?: string | null;
};

export const NoteImage = Image.extend<NoteImageOptions>({
  name: 'image',

  addOptions() {
    return {
      ...this.parent?.(),
      allowBase64: false,
      entryId: '',
      noteId: '',
      workspaceRoot: null,
      HTMLAttributes: {
        class:
          'my-3 max-h-[520px] max-w-full rounded-lg border bg-muted/20 object-contain shadow-sm'
      }
    };
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      alignment: {
        default: 'center',
        parseHTML: (element: HTMLElement) => element.getAttribute('data-note-image-align') ?? 'center',
        renderHTML: (attributes: { alignment?: string }) => ({ 'data-note-image-align': attributes.alignment ?? 'center' })
      },
      width: {
        default: 100,
        parseHTML: (element: HTMLElement) => noteImageWidth(element.getAttribute('data-note-image-width')),
        renderHTML: (attributes: { width?: number }) => ({ 'data-note-image-width': String(attributes.width ?? 100) })
      }
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(NoteImageView);
  },

  renderHTML({ HTMLAttributes }) {
    const attrs = HTMLAttributes as ImageAttrs;
    return [
      'img',
      {
        ...HTMLAttributes,
        src: resolveNoteImageSrc(attrs.src, this.options)
      }
    ];
  },

  renderMarkdown(node) {
    const attrs = node.attrs as ImageAttrs;
    const alt = escapeImageAttribute(attrs.alt || 'image');
    const title = attrs.title ? ` title="${escapeImageAttribute(attrs.title)}"` : '';
    const align = node.attrs?.alignment;
    const alignment = align === 'left' || align === 'right' ? align : 'center';
    const width = noteImageWidth(node.attrs?.width);
    return attrs.src
      ? `<img src="${escapeImageAttribute(attrs.src)}" alt="${alt}"${title} data-note-image-align="${alignment}" data-note-image-width="${width}" />`
      : '';
  }
});

export function resolveNoteImageSrc(src: string | null | undefined, options: NoteImageOptions) {
  if (!src || !options.workspaceRoot || !options.entryId) {
    return src || '';
  }
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(src) || src.startsWith('data:')) {
    return src;
  }

  const normalized = src.replace(/\\/g, '/').replace(/^\.\//, '');
  const absolutePath = [
    options.workspaceRoot,
    ...(options.noteOwner?.kind === 'daily' ? ['daily'] : options.noteOwner?.kind === 'tag_reading' ? ['tag-reading', options.noteOwner.tag_id] : ['entries', options.entryId]),
    'notes',
    ...normalized.split('/').filter(Boolean)
  ].join('\\');

  return convertFileSrc(absolutePath);
}

export function noteImageWidth(input: unknown) {
  const width = Number(input ?? 100);
  return Number.isFinite(width) ? Math.min(100, Math.max(10, width)) : 100;
}

function escapeImageAttribute(value: string) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

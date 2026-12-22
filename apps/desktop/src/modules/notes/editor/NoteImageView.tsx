import type { NodeViewProps } from '@tiptap/core';
import { NodeViewWrapper } from '@tiptap/react';
import { AlignCenter, AlignLeft, AlignRight, Copy } from 'lucide-react';
import { useCallback, useContext, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useNoteImageToolbar } from './useNoteImageToolbar';

import { ToastContext } from '@/shared/hooks/useToast';
import { copyNoteImage } from './noteImageClipboard';
import { noteImageWidth, resolveNoteImageSrc, type NoteImageOptions } from './NoteImage';

const alignments = [
  { value: 'left', label: '左对齐', Icon: AlignLeft },
  { value: 'center', label: '居中', Icon: AlignCenter },
  { value: 'right', label: '右对齐', Icon: AlignRight },
] as const;

export function NoteImageView({ editor, extension, node, getPos, updateAttributes }: NodeViewProps) {
  const options = extension.options as NoteImageOptions;
  const alignment = node.attrs.alignment === 'left' || node.attrs.alignment === 'right' ? node.attrs.alignment : 'center';
  const width = noteImageWidth(node.attrs.width);
  const [draftWidth, setDraftWidth] = useState<string | null>(null);
  const toast = useContext(ToastContext);
  const imageRef = useRef<HTMLImageElement>(null);
  const figureRef = useRef<HTMLElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const subscribe = useCallback((changed: () => void) => {
    editor.on('update', changed);
    editor.on('selectionUpdate', changed);
    return () => {
      editor.off('update', changed);
      editor.off('selectionUpdate', changed);
    };
  }, [editor]);
  // Undoing a move can remount a NodeView after Tiptap has emitted the
  // selection event. Read the current selection on mount as well.
  const mode = useSyncExternalStore(subscribe, () => {
    if (editor.isDestroyed || !editor.isEditable) return 'readonly';
    const { selection } = editor.state;
    return 'node' in selection && selection.from === getPos() ? 'selected' : 'editable';
  });
  const editable = mode !== 'readonly';
  const selected = mode === 'selected';
  const slot = selected
    ? editor.view.dom.closest('[data-note-image-owner]')?.querySelector<HTMLElement>('[data-note-image-tools]')
    : null;
  useNoteImageToolbar({ visible: Boolean(slot), editorRoot: editor.view.dom, figureRef, toolbarRef });
  const setWidth = (value: string) => {
    if (editor.isEditable) updateAttributes({ width: noteImageWidth(value) });
  };

  return (
    <NodeViewWrapper className="my-3" contentEditable={false} data-note-image="true">
      <figure ref={figureRef} className={alignment === 'left' ? 'mr-auto' : alignment === 'right' ? 'ml-auto' : 'mx-auto'} style={{ width: `${width}%` }} data-selected={selected}>
        <img
          ref={imageRef}
          draggable={false}
          title={editable ? '单击选择，拖动可调整位置' : undefined}
          alt={node.attrs.alt || 'image'}
          className="block h-auto w-full rounded-lg border bg-muted/20 object-contain shadow-sm"
          style={{ cursor: editable ? 'grab' : undefined }}
          src={resolveNoteImageSrc(node.attrs.src, options)}
        />
      </figure>
      {slot && createPortal(
        <div ref={toolbarRef} role="group" aria-label="图片设置" contentEditable={false}
          className="flex h-7 w-full min-w-0 max-w-[22.5rem] items-center gap-1 text-xs">
          <div className="flex shrink-0 items-center">
            <Button type="button" size="icon-xs" variant="ghost" title="复制图片 (Ctrl/Cmd+C)" aria-label="复制图片"
              onMouseDown={event => event.preventDefault()}
              onClick={() => imageRef.current && void copyNoteImage(imageRef.current, toast?.notify)}>
              <Copy aria-hidden="true" />
            </Button>
            <span className="mx-1 h-3 w-px bg-border" />
            {alignments.map(({ value, label, Icon }) => (
              <Button key={value} type="button" size="icon-xs" variant="ghost" aria-label={label} title={label}
                aria-pressed={alignment === value} className="aria-pressed:bg-accent aria-pressed:text-accent-foreground"
                onMouseDown={event => event.preventDefault()}
                onClick={() => editor.isEditable && updateAttributes({ alignment: value })}>
                <Icon aria-hidden="true" />
              </Button>
            ))}
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <input
              aria-label="图片缩放"
              className="w-0 min-w-0 flex-1 accent-primary"
              max="100"
              min="10"
              step="1"
              type="range"
              value={width}
              onChange={(event) => setWidth(event.target.value)}
            />
            <Input
              aria-label="图片宽度百分比"
              className="h-6 w-14 shrink-0 px-1 text-xs"
              max="100"
              min="10"
              step="1"
              type="number"
              value={draftWidth ?? width}
              onFocus={event => event.currentTarget.select()}
              onChange={event => setDraftWidth(event.target.value)}
              onBlur={event => {
                const value = event.currentTarget.value;
                if (value && noteImageWidth(value) !== width) setWidth(value);
                setDraftWidth(null);
              }}
              onKeyDown={event => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.currentTarget.value = String(width);
                  setDraftWidth(null);
                  event.currentTarget.blur();
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
            />
            <span>%</span>
          </div>
        </div>, slot
      )}
    </NodeViewWrapper>
  );
}

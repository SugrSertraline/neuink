import type { Editor } from '@tiptap/core';
import { ImagePlus, Link2, Loader2, PlusCircle } from 'lucide-react';
import type { MouseEvent } from 'react';

import { Button } from '@/components/ui/button';

import { MarkdownInlineToolbar } from './MarkdownInlineToolbar';

export function MarkdownNoteToolbar({
  activeSourceCount,
  disabled,
  editor,
  imageBusy,
  imageDisabled,
  insertMenuOpen,
  sourcePanelOpen,
  onInsertImage,
  onOpenInsertMenu,
  onToggleSourcePanel
}: {
  activeSourceCount: number;
  disabled: boolean;
  editor: Editor | null;
  imageBusy: boolean;
  imageDisabled: boolean;
  insertMenuOpen: boolean;
  sourcePanelOpen: boolean;
  onInsertImage: () => void;
  onOpenInsertMenu: (event: MouseEvent<HTMLButtonElement>) => void;
  onToggleSourcePanel: () => void;
}) {
  return (
    <div
      className="markdown-note-toolbar relative mb-2 flex min-w-0 items-center gap-1 overflow-hidden rounded-md border bg-card p-1"
      data-note-editor-toolbar="true"
    >
      <div className="markdown-note-image-tools min-w-0 flex-1" data-note-image-tools="" />
      <MarkdownInlineToolbar disabled={disabled} editor={editor} showNoteBlocks />
      <Button
        aria-label="插入图片"
        data-note-quick="图片"
        aria-busy={imageBusy}
        className="markdown-note-image-button size-7 shrink-0"
        disabled={disabled || imageDisabled || imageBusy || !editor}
        size="icon-xs"
        title={imageBusy ? '正在插入图片…' : '插入图片（可多选，也可直接粘贴或拖入）'}
        type="button"
        variant="ghost"
        onMouseDown={event => event.preventDefault()}
        onClick={onInsertImage}
      >
        {imageBusy ? <Loader2 className="size-3.5 motion-safe:animate-spin" /> : <ImagePlus className="size-3.5" />}
      </Button>
      <Button
        aria-label="插入块"
        aria-expanded={insertMenuOpen}
        aria-haspopup="dialog"
        data-note-insert-trigger
        className="markdown-note-insert-button ml-auto h-7"
        disabled={disabled || !editor}
        size="sm"
        title="插入块"
        type="button"
        variant={insertMenuOpen ? 'secondary' : 'ghost'}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onOpenInsertMenu}
      >
        <PlusCircle size={13} aria-hidden="true" />
        <span className="markdown-note-insert-label">插入</span>
      </Button>
      {activeSourceCount > 0 ? (
        <Button
          aria-expanded={sourcePanelOpen}
          className="h-7 shrink-0 gap-1 px-1 text-[11px]"
          size="xs"
          title={sourcePanelOpen ? '收起来源' : `展开 ${activeSourceCount} 个来源`}
          type="button"
          variant={sourcePanelOpen ? 'secondary' : 'ghost'}
          onClick={onToggleSourcePanel}
        >
          <Link2 size={12} aria-hidden="true" />
          <span className="markdown-note-source-count">{activeSourceCount}</span>
          <span className="sr-only">{sourcePanelOpen ? '收起来源' : '展开来源'}</span>
        </Button>
      ) : null}
    </div>
  );
}

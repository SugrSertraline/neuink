// @vitest-environment jsdom

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MarkdownNoteToolbar } from './MarkdownNoteToolbar';

afterEach(cleanup);

describe('MarkdownNoteToolbar', () => {
  it('keeps formatting and insert controls in one non-scrolling responsive toolbar', () => {
    const result = render(
      <MarkdownNoteToolbar
        activeSourceCount={123}
        disabled
        editor={null}
        imageBusy={false}
        imageDisabled
        insertMenuOpen={false}
        sourcePanelOpen={false}
        onInsertImage={vi.fn()}
        onOpenInsertMenu={vi.fn()}
        onToggleSourcePanel={vi.fn()}
      />
    );

    expect((result.getByRole('button', { name: '插入图片' }) as HTMLButtonElement).disabled).toBe(true);
    expect((result.getByRole('button', { name: '二级标题' }) as HTMLButtonElement).disabled).toBe(true);
    expect(result.getByTitle('插入块').className).toContain('h-7');
    expect(result.getByLabelText('更多格式')).toBeTruthy();
    expect(result.queryByRole('button', { name: /笔记目录/ })).toBeNull();
    expect(result.queryByRole('navigation', { name: '笔记文内定位' })).toBeNull();
    expect(result.getByTitle('展开 123 个来源')).toBeTruthy();
    expect(result.container.querySelector('[data-note-formatting-toolbar="true"]')?.className)
      .not.toContain('overflow-x-auto');
    expect(result.container.querySelector('[data-note-editor-toolbar="true"]')?.className)
      .toContain('items-center');
  });

  it('formats the selected paragraphs in place and reflects the active block', () => {
    const content = '<p>第一段</p><p>第二段</p><p>不修改</p>';
    const editor = new Editor({ extensions: [StarterKit], content });
    try {
      editor.commands.setTextSelection({ from: 1, to: 9 });
      const result = render(<MarkdownNoteToolbar disabled={false} editor={editor}
        activeSourceCount={0} imageBusy={false} imageDisabled={false} insertMenuOpen={false} sourcePanelOpen={false}
        onInsertImage={vi.fn()} onOpenInsertMenu={vi.fn()} onToggleSourcePanel={vi.fn()} />);
      const list = result.getByRole('button', { name: '无序列表' });
      expect(fireEvent.mouseDown(list)).toBe(false);
      fireEvent.click(list);
      expect(editor.getJSON().content?.[0].content).toHaveLength(2);
      expect(list.getAttribute('aria-pressed')).toBe('true');
      fireEvent.click(list);
      expect(editor.getHTML()).toBe(content);
    } finally {
      editor.destroy();
    }
  });
});

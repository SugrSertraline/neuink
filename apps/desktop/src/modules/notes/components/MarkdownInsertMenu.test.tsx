// @vitest-environment jsdom

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canTriggerSlashMenu, MarkdownInsertMenu } from './MarkdownInsertMenu';

function fakeEditor() {
  const calls: string[] = [];
  const chain = {
    focus: () => chain,
    setParagraph: () => {
      calls.push('setParagraph');
      return chain;
    },
    run: () => {
      calls.push('run');
      return true;
    }
  };
  return {
    calls,
    editor: { chain: () => chain } as unknown as Editor
  };
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('MarkdownInsertMenu', () => {
  it('omits visible shortcuts from the toolbar picker but keeps every slash command', () => {
    const props = { disabled: false, editor: fakeEditor().editor, insertAt: null, onClose: vi.fn(), onInsertImage: vi.fn() };
    const anchor = { left: 40, top: 60, quickActions: ['无序列表', '有序列表', '任务列表', '图片'] };
    const result = render(<MarkdownInsertMenu {...props} anchor={{ ...anchor, mode: 'toolbar' }} />);
    expect(result.queryByText('列表')).toBeNull();
    expect(result.queryByText('图片')).toBeNull();
    expect(result.queryByText('有序列表')).toBeNull();
    expect(result.getByText('二级标题')).toBeTruthy();
    expect(result.getByText('普通表格')).toBeTruthy();
    result.rerender(<MarkdownInsertMenu {...props} anchor={{ ...anchor, mode: 'slash' }} />);
    expect(result.getByText('图片')).toBeTruthy();
    expect(result.getByText('有序列表')).toBeTruthy();
  });

  it('keeps slash literal in dates, URLs, paths and code while allowing a new command after whitespace', () => {
    const editor = new Editor({ extensions: [StarterKit] });
    try {
      expect(canTriggerSlashMenu(editor.state)).toBe(true);
      for (const text of ['2026', 'https:', 'dir', '分子']) {
        editor.commands.insertContent(text);
        expect(canTriggerSlashMenu(editor.state)).toBe(false);
        editor.commands.insertContent(' ');
        expect(canTriggerSlashMenu(editor.state)).toBe(true);
      }
      editor.commands.toggleCode();
      expect(canTriggerSlashMenu(editor.state)).toBe(false);
      editor.commands.toggleCode();
      editor.commands.toggleCodeBlock();
      expect(canTriggerSlashMenu(editor.state)).toBe(false);
    } finally {
      editor.destroy();
    }
  });

  it('runs a selected insert command and closes the menu', () => {
    const { calls, editor } = fakeEditor();
    const onClose = vi.fn();
    const result = render(
      <MarkdownInsertMenu
        anchor={{ left: 40, top: 60 }}
        disabled={false}
        editor={editor}
        insertAt={null}
        onClose={onClose}
        onInsertImage={vi.fn()}
      />
    );

    fireEvent.click(result.getByText('正文'));

    expect(calls).toEqual(['setParagraph', 'run']);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps a multi-paragraph selection when a list moves into the toolbar picker', () => {
    const editor = new Editor({ extensions: [StarterKit], content: '<p>第一段</p><p>第二段</p><p>不修改</p>' });
    try {
      editor.commands.setTextSelection({ from: 1, to: 9 });
      const result = render(<MarkdownInsertMenu anchor={{ left: 20, top: 40, mode: 'toolbar' }}
        disabled={false} editor={editor} insertAt={1} onClose={vi.fn()} onInsertImage={vi.fn()} />);
      fireEvent.click(result.getByText('无序列表'));
      expect(editor.getJSON().content?.[0]).toMatchObject({ type: 'bulletList', content: [{ type: 'listItem' }, { type: 'listItem' }] });
      expect(editor.getJSON().content?.[1].type).toBe('paragraph');
    } finally {
      editor.destroy();
    }
  });

  it('closes on Escape and an outside pointer without running commands', () => {
    const { calls, editor } = fakeEditor();
    const onClose = vi.fn();
    const result = render(
      <MarkdownInsertMenu
        anchor={{ left: 40, top: 60 }}
        disabled={false}
        editor={editor}
        insertAt={null}
        onClose={onClose}
        onInsertImage={vi.fn()}
      />
    );

    fireEvent.keyDown(result.getByRole('combobox'), { key: 'Escape' });
    fireEvent.pointerDown(document.body);

    expect(onClose).toHaveBeenCalledTimes(2);
    expect(calls).toEqual([]);
  });

  it('shows only the table size form and lets Escape return to the picker', () => {
    const onClose = vi.fn();
    const ui = render(<MarkdownInsertMenu anchor={{ left: 40, top: 60 }} disabled={false}
      editor={fakeEditor().editor} insertAt={null} onClose={onClose} onInsertImage={vi.fn()} />);
    fireEvent.click(ui.getByText('普通表格'));
    expect(ui.queryByRole('listbox')).toBeNull();
    const rows = ui.getByRole('spinbutton', { name: '行数' });
    expect(document.activeElement).toBe(rows);
    fireEvent.keyDown(rows, { key: 'Escape' });
    expect(document.activeElement).toBe(ui.getByRole('combobox'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps disabled commands inert during loading', () => {
    const { calls, editor } = fakeEditor();
    const onClose = vi.fn();
    const result = render(
      <MarkdownInsertMenu
        anchor={{ left: 40, top: 60 }}
        disabled
        editor={editor}
        insertAt={null}
        onClose={onClose}
        onInsertImage={vi.fn()}
      />
    );

    fireEvent.click(result.getByText('正文'));
    fireEvent.click(result.getByText('图片'));

    expect(calls).toEqual([]);
    expect(onClose).not.toHaveBeenCalled();
  });
});

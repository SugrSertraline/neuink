// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { ToastContext } from '@/shared/hooks/useToast';
import type { SourceLink } from '@/shared/types/domain';

import { MarkdownNoteEditor } from './MarkdownNoteEditor';
import { discardSegmentEditorsBeforeClose, hasUnsavedSegmentEditors, saveSegmentEditorsBeforeClose } from '@/modules/reader/components/segmentEditorDirtyRegistry';

const zoteroApi = vi.hoisted(() => ({ getZoteroNoteOrigin: vi.fn(), previewZoteroNote: vi.fn(), overwriteZoteroNote: vi.fn() }));
vi.mock('@/shared/ipc/zoteroApi', () => zoteroApi);

afterEach(cleanup);
afterEach(() => { vi.clearAllMocks(); });
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
});

describe('MarkdownNoteEditor dirty state', () => {
  it('isolates Markdown tokenizers when switching between notes', async () => {
    const show = async (id: string) => {
      const result = render(<ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast') }}>
        <MarkdownNoteEditor entryId="switch" noteId={id} fallbackTitle="Switch"
          onLoadNote={async () => ({ note_id: id, title: 'Switch',
            markdown: '## ' + id + '\n\n- [x] Done\n  - [ ] Pending\n\n- Ordinary', links: [], revision: '1' })}
          onSaveNote={vi.fn()} />
      </ToastContext.Provider>);
      await waitFor(() => expect(result.container.querySelector('.tiptap h2')?.textContent).toBe(id));
      const editor = result.container.querySelector<HTMLElement & { editor: import('@tiptap/core').Editor }>('.tiptap')!.editor;
      const parser = editor.markdown!.instance;
      expect(editor.getMarkdown()).toContain('[x] Done');
      expect(editor.getMarkdown()).toContain('[ ] Pending');
      expect(result.container.querySelector('.tiptap ul:not([data-type])')?.textContent).toContain('Ordinary');
      const blocks = parser.defaults.extensions?.block?.length;
      result.unmount();
      return { parser, blocks };
    };
    const first = await show('first');
    const second = await show('second');
    expect(first.blocks).toBeGreaterThan(0);
    expect(second.blocks).toBe(first.blocks);
    expect(second.parser).not.toBe(first.parser);
  });

  it('keeps a Zotero note local until the user previews and confirms an overwrite', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    zoteroApi.getZoteroNoteOrigin.mockResolvedValue({ note_key: 'ABCDEFGH', local_modified: true });
    zoteroApi.previewZoteroNote.mockResolvedValue({ server_id: 'server', version: 5, html: '<p>Original note</p>' });
    zoteroApi.overwriteZoteroNote.mockResolvedValue({ written: true });
    const save = vi.fn(async (title: string, markdown: string, links: SourceLink[]) => ({ note_id: 'zotero-note', title, markdown, links, revision: '2' }));
    render(<ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast') }}><MarkdownNoteEditor
      workspaceRoot="workspace" entryId="zotero-entry" noteId="zotero-note" fallbackTitle="Zotero note"
      onLoadNote={async () => ({ note_id: 'zotero-note', title: 'Zotero note', markdown: 'Draft', links: [], revision: '1' })}
      onSaveNote={save} /></ToastContext.Provider>);
    await waitFor(() => expect(screen.getByText(/Zotero 来源笔记/)).toBeTruthy());
    expect(screen.getByText(/本地改稿，尚未写回 Zotero/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Zotero note' }));
    fireEvent.change(screen.getByRole('textbox', { name: '文档笔记标题' }), { target: { value: 'Edited Zotero note' } });
    await waitFor(() => expect(save).toHaveBeenCalledOnce(), { timeout: 1800 });
    await waitFor(() => expect(screen.getByText('草稿已保存')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    expect(screen.queryByRole('button', { name: '比较并准备替换' })).toBeNull();
    expect(zoteroApi.overwriteZoteroNote).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('region', { name: 'Zotero 原笔记' }).textContent).toContain('Original note'));
    expect(screen.getByRole('region', { name: '拟写入 Zotero 的内容' }).textContent).toContain('Draft');
    expect(screen.getByRole('region', { name: '逐行变化' }).textContent).toContain('Original note');
    expect(zoteroApi.overwriteZoteroNote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认替换 Zotero 笔记' }));
    await waitFor(() => expect(zoteroApi.overwriteZoteroNote).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
  it('navigates its outline without dirtying the shared note or scheduling an autosave', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const save = vi.fn();
    const result = render(<ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast') }}>
      <MarkdownNoteEditor entryId="outline-note" noteId="outline-note" fallbackTitle="Outline"
        onLoadNote={async () => ({ note_id: 'outline-note', title: 'Outline', markdown: '## Target section\n\nBody', links: [], revision: '1' })}
        onSaveNote={save} />
    </ToastContext.Provider>);
    try {
      await waitFor(() => expect(result.getByRole('button', { name: '展开笔记目录' })).toHaveProperty('disabled', false));
      const viewport = result.container.querySelector<HTMLElement>('.markdown-note-scroll')!;
      const heading = result.container.querySelector('h2')!;
      Object.defineProperties(viewport, {
        clientHeight: { value: 400 }, offsetHeight: { value: 400 }, scrollHeight: { value: 1600 },
      });
      vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 400, 400));
      vi.spyOn(heading, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 600, 200, 30));
      const editorNode = result.container.querySelector('.tiptap')!;
      const before = editorNode.innerHTML;
      const root = result.container.querySelector('.markdown-note-editor')!;
      expect(root.firstElementChild?.classList.contains('markdown-note-outline-slot')).toBe(true);
      expect(root.children[1].classList.contains('markdown-note-main')).toBe(true);
      fireEvent.click(result.getByRole('button', { name: '展开笔记目录' }));
      fireEvent.click(await result.findByRole('button', { name: '定位2 级标题：Target section' }));
      expect(viewport.scrollTop).toBe(484);
      expect(result.getByRole('navigation', { name: '笔记文内定位' })).toBeTruthy();
      fireEvent.click(result.getByRole('button', { name: '收起笔记目录' }));
      fireEvent.click(result.getByRole('button', { name: '展开笔记目录' }));
      expect(result.container.querySelector('.tiptap')).toBe(editorNode);
      expect(result.container.querySelector('.markdown-note-scroll')).toBe(viewport);
      expect(viewport.scrollTop).toBe(484);
      expect(result.container.querySelector('.tiptap')!.innerHTML).toBe(before);
      expect(result.container.querySelector('[data-guide-note-save-state]')?.getAttribute('data-guide-note-save-state')).toBe('saved');
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 1100)); });
      expect(save).not.toHaveBeenCalled();
    } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); }
  });

  it('inserts one queued source link into a shared note, including its metadata, not once per view', async () => {
    const link = { anchor_id: 'sl-split', created_at: '', display_text: 'p.1', link_id: 'split-link',
      owner: { entry_id: 'shared-source', kind: 'note' as const, note_id: 'n' },
      sources: [{ entry_id: 'paper', page: 1, quote_hash: '', segment_uid: 's', snapshot_text: 'Evidence' }] };
    const save = vi.fn(async (title: string, markdown: string, links: SourceLink[]) => ({ note_id: 'n', title, markdown, links, revision: '2' }));
    const props = { entryId: 'shared-source', noteId: 'n', fallbackTitle: 'Sources', sourceLinkToInsert: link,
      onLoadNote: async () => ({ note_id: 'n', title: 'Sources', markdown: 'Body', links: [], revision: '1' }), onSaveNote: save };
    const result = render(<ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast') }}><MarkdownNoteEditor {...props} /><MarkdownNoteEditor {...props} /></ToastContext.Provider>);
    await waitFor(() => expect(result.container.querySelectorAll('.tiptap[contenteditable="true"]')).toHaveLength(2));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1100)); });
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][2]).toEqual([link]);
    expect(save.mock.calls[0][1].match(/\[\^sl-split\]/g)).toHaveLength(1);
    expect(result.container.querySelector('[data-source-link-anchor-id="sl-split"] .source-link-chip')).toBeTruthy();
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: 'center' }));
  });
  it('keeps the same editor and one PDF crop when the parent recreates callbacks and owner objects', async () => {
    const inserted = vi.fn();
    const props = {
      entryId: 'image-owner', noteId: 'images', fallbackTitle: 'Figures',
      onLoadNote: async () => ({ note_id: 'images', title: 'Figures', markdown: 'Body', links: [], revision: '1' }),
      onSaveNote: vi.fn(), onNoteImageInserted: inserted
    };
    const view = (show: boolean) => (
      <ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast') }}>
        <MarkdownNoteEditor {...props} noteOwner={{ kind: 'entry', entry_id: 'image-owner' }}
          noteImageToInsert={show ? { id: 'pdf-1', markdownPath: 'assets/chart.png', alt: 'Figure' } : null} />
      </ToastContext.Provider>
    );
    const result = render(view(false));
    await result.findByText('已保存');
    const root = result.container.querySelector('.tiptap');
    result.rerender(view(true));
    await waitFor(() => expect(inserted).toHaveBeenCalledWith('pdf-1'));
    result.rerender(view(true));
    expect(result.container.querySelector('.tiptap')).toBe(root);
    expect(root?.querySelectorAll('[data-note-image] img')).toHaveLength(1);
    expect(inserted).toHaveBeenCalledTimes(1);
  });

  it('includes embedded note drafts in parent close protection and truly discards a failed draft', async () => {
    const save = vi.fn().mockRejectedValue(new Error('disk unavailable'));
    const result = render(<ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast') }}><MarkdownNoteEditor
      entryId="tag-reading:scope-test" noteOwner={{ kind: 'tag_reading', tag_id: 'scope-test' }} noteId="embedded"
      editorScopeKey="tag-reading:scope-test/note:embedded" fallbackTitle="Saved title"
      onLoadNote={async () => ({ note_id: 'embedded', title: 'Saved title', markdown: 'Saved body', links: [], revision: 'base' })}
      onSaveNote={save} /></ToastContext.Provider>);
    await waitFor(() => expect(result.getByTitle(/自动保存/)).toBeTruthy());
    fireEvent.click(result.getByRole('button', { name: 'Saved title' }));
    fireEvent.change(result.getByRole('textbox', { name: '文档笔记标题' }), { target: { value: 'Unsaved title' } });
    expect(hasUnsavedSegmentEditors('tag-reading:scope-test')).toBe(true);
    await act(async () => { expect(await saveSegmentEditorsBeforeClose('tag-reading:scope-test')).toBe(false); });
    expect(hasUnsavedSegmentEditors('tag-reading:scope-test')).toBe(true);
    act(() => discardSegmentEditorsBeforeClose('tag-reading:scope-test'));
    expect(hasUnsavedSegmentEditors('tag-reading:scope-test')).toBe(false);
    expect(result.getByRole('button', { name: 'Saved title' })).toBeTruthy();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1100)); });
    expect(save).toHaveBeenCalledOnce();
  });

  it('allows both views of the same note to edit the shared document', async () => {
    const writableA = vi.fn(), writableB = vi.fn();
    const props = { entryId: 'shared-parallel', noteId: 'shared', fallbackTitle: 'Shared',
      onLoadNote: async () => ({ note_id: 'shared', title: 'Shared', markdown: 'Body', links: [], revision: '1' }), onSaveNote: vi.fn() };
    const result = render(<ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast') }}><MarkdownNoteEditor {...props} onWritableChange={writableA} /><MarkdownNoteEditor {...props} editorScopeKey="tag-reading:other/note:shared" onWritableChange={writableB} /></ToastContext.Provider>);
    await waitFor(() => expect(writableA).toHaveBeenLastCalledWith(true));
    await waitFor(() => expect(writableB).toHaveBeenLastCalledWith(true));
    expect(result.container.querySelectorAll('.tiptap[contenteditable="true"]')).toHaveLength(2);
    expect(hasUnsavedSegmentEditors('tag-reading:other')).toBe(false);
  });
  it('does not mark a freshly loaded normalized Markdown document as unsaved', async () => {
    const result = render(
      <ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast-1') }}>
        <MarkdownNoteEditor
          entryId="entry-1"
          fallbackTitle="Remote article"
          noteId="note-1"
          onLoadNote={async () => ({
            links: [],
            markdown: '# Remote article\n\n- first item\n- second item\n\nParagraph.\n',
            note_id: 'note-1',
            revision: 'revision-1',
            title: 'Remote article'
          })}
          onSaveNote={async (title, markdown) => ({
            links: [],
            markdown,
            note_id: 'note-1',
            revision: 'revision-2',
            title
          })}
        />
      </ToastContext.Provider>
    );

    await waitFor(() => {
      expect(result.getByTitle(/自动保存/)).toBeTruthy();
    });
    await new Promise((resolve) => window.setTimeout(resolve, 30));

    expect(result.queryByText('未保存，请手动保存')).toBeNull();
  });

  it('saves only the editor that contains keyboard focus', async () => {
    const firstSave = vi.fn(async (title: string, markdown: string) => ({
      links: [], markdown, note_id: 'note-first', revision: 'revision-first-2', title
    }));
    const secondSave = vi.fn(async (title: string, markdown: string) => ({
      links: [], markdown, note_id: 'note-second', revision: 'revision-second-2', title
    }));
    const result = render(
      <ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast-1') }}>
        <div>
          <MarkdownNoteEditor
            entryId="entry-shortcut"
            fallbackTitle="First"
            noteId="note-first"
            onLoadNote={async () => ({ links: [], markdown: 'First', note_id: 'note-first', revision: 'revision-first-1', title: 'First' })}
            onSaveNote={firstSave}
          />
          <MarkdownNoteEditor
            entryId="entry-shortcut"
            fallbackTitle="Second"
            noteId="note-second"
            onLoadNote={async () => ({ links: [], markdown: 'Second', note_id: 'note-second', revision: 'revision-second-1', title: 'Second' })}
            onSaveNote={secondSave}
          />
        </div>
      </ToastContext.Provider>
    );

    await waitFor(() => expect(result.getAllByTitle(/自动保存/)).toHaveLength(2));
    const editors = result.container.querySelectorAll<HTMLElement>('.tiptap');
    expect(editors).toHaveLength(2);
    fireEvent.keyDown(editors[0]!, { ctrlKey: true, key: 's' });

    await waitFor(() => expect(firstSave).toHaveBeenCalledTimes(1));
    expect(secondSave).not.toHaveBeenCalled();
  });

  it('keeps a failed load read-only until the user retries', async () => {
    const result = render(
      <ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast-1') }}>
        <MarkdownNoteEditor
          entryId="entry-load-error"
          fallbackTitle="Unavailable"
          noteId="note-load-error"
          onLoadNote={async () => { throw new Error('无法读取笔记'); }}
          onSaveNote={vi.fn()}
        />
      </ToastContext.Provider>
    );

    await waitFor(() => expect(result.getByText('重新加载')).toBeTruthy());
    expect(result.container.querySelector('.tiptap')?.getAttribute('contenteditable')).toBe('false');
    expect(result.getByTitle('保存（Ctrl/Cmd + S）')).toHaveProperty('disabled', true);
  });

  it('does not infer a conflict from a save error mentioning the retained draft', async () => {
    const load = vi.fn().mockResolvedValue({ links: [], markdown: 'Draft', note_id: 'write-error', revision: 'v1', title: 'Draft note' });
    const save = vi.fn().mockRejectedValue(new Error('磁盘空间不足，当前草稿仍保留'));
    const result = render(
      <ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast-1') }}>
        <MarkdownNoteEditor entryId="entry-write" fallbackTitle="Draft note" noteId="write-error"
          onLoadNote={load} onSaveNote={save} />
      </ToastContext.Provider>
    );
    await result.findByTitle(/自动保存/);
    fireEvent.keyDown(result.container.querySelector<HTMLElement>('.tiptap')!, { ctrlKey: true, key: 's' });
    await result.findByText('保存失败');
    expect(result.queryByText('版本冲突')).toBeNull();
    expect(result.queryByRole('button', { name: '重试读取新版本' })).toBeNull();
  });

  it('keeps the conflict status and retries reading the other version without another write', async () => {
    const initial = { links: [], markdown: 'Draft', note_id: 'retry-conflict', revision: 'v1', title: 'Draft note' };
    const load = vi.fn().mockResolvedValueOnce(initial).mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ ...initial, markdown: 'External edit', revision: 'v2' });
    const save = vi.fn().mockRejectedValue(new Error('note changed after it was opened'));
    const notify = vi.fn(() => 'toast-1');
    const result = render(
      <ToastContext.Provider value={{ dismiss: vi.fn(), notify }}>
        <MarkdownNoteEditor entryId="entry-retry" fallbackTitle="Draft note" noteId="retry-conflict"
          onLoadNote={load} onSaveNote={save} />
      </ToastContext.Provider>
    );
    await result.findByTitle(/自动保存/);
    const editor = result.container.querySelector<HTMLElement>('.tiptap')!;
    fireEvent.keyDown(editor, { ctrlKey: true, key: 's' });
    const retry = await result.findByRole('button', { name: '重试读取新版本' });
    expect(result.getByText('版本冲突')).toBeTruthy();
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: '版本冲突' }));
    fireEvent.keyDown(editor, { ctrlKey: true, key: 's' });
    fireEvent.click(retry);
    fireEvent.click(retry);
    await result.findByLabelText('笔记版本冲突');
    expect(load).toHaveBeenCalledTimes(3);
    expect(result.getByText('版本冲突')).toBeTruthy();
    expect(result.getByTitle('自动保存已暂停')).toBeTruthy();
    expect(result.queryByText('保存失败')).toBeNull();
    expect(editor.textContent).toBe('Draft');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('sends the loaded revision when saving and explains stale-write conflicts', async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce({
        links: [],
        markdown: 'Current body',
        note_id: 'note-conflict',
        revision: 'revision-before-edit',
        title: 'Conflict note'
      })
      .mockResolvedValue({
        links: [],
        markdown: 'Changed on disk',
        note_id: 'note-conflict',
        revision: 'revision-from-disk',
        title: 'Disk title'
      });
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error('note changed after it was opened: note-conflict'))
      .mockImplementation(async (title: string, markdown: string) => ({
        links: [],
        markdown,
        note_id: 'note-conflict',
        revision: 'revision-after-overwrite',
        title
      }));
    const result = render(
      <ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast-1') }}>
        <MarkdownNoteEditor
          entryId="entry-conflict"
          fallbackTitle="Conflict note"
          noteId="note-conflict"
          onLoadNote={load}
          onSaveNote={save}
        />
      </ToastContext.Provider>
    );

    await waitFor(() => expect(result.getByTitle(/自动保存/)).toBeTruthy());
    const editor = result.container.querySelector<HTMLElement>('.tiptap');
    expect(editor).toBeTruthy();
    fireEvent.keyDown(editor!, { ctrlKey: true, key: 's' });

    await waitFor(() => {
      expect(save).toHaveBeenCalledWith(
        'Conflict note',
        expect.any(String),
        [],
        'revision-before-edit'
      );
      expect(
        result.getByTitle(
          '笔记已在其他位置修改。当前草稿已保留，请比较两个版本后再选择。'
        )
      ).toBeTruthy();
      expect(result.getByText('版本冲突')).toBeTruthy();
      expect(result.getByLabelText('笔记版本冲突')).toBeTruthy();
      expect(result.getByText('检测到磁盘上的新版本')).toBeTruthy();
    });

    fireEvent.click(result.getByText('比较两版内容'));
    expect(result.getByText('Changed on disk')).toBeTruthy();
    expect(result.getAllByText('Current body')).toHaveLength(2);
    fireEvent.click(result.getByRole('button', { name: '关闭对话框' }));

    fireEvent.click(result.getByRole('button', { name: /用当前草稿覆盖/ }));
    await waitFor(() => {
      expect(save).toHaveBeenLastCalledWith(
        'Conflict note',
        expect.any(String),
        [],
        'revision-from-disk'
      );
      expect(result.queryByLabelText('笔记版本冲突')).toBeNull();
      expect(result.getByText('已保存')).toBeTruthy();
    });
  });
});

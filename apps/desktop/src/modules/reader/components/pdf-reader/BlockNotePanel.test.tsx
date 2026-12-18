// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BlockNotePanel } from './BlockNotePanel';
import { RecordSentenceProvider } from './recordSentenceLink';
vi.mock('@/shared/components/SourceSnapshotPreview', () => ({ SourceSnapshotPreview: ({ markdown }: { markdown: string }) => <p>{markdown}</p> }));
vi.mock('./SegmentNoteEditor', () => ({ SegmentNoteEditor: (p: { noteText: string; onNoteTextChange: (s: string) => void }) => <textarea aria-label="笔记正文" value={p.noteText} onChange={e => p.onNoteTextChange(e.target.value)}/> }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function Fixture({ save = () => true, translation, source = '' }: { save?: () => Promise<boolean> | boolean; translation?: string; source?: string }) {
  const [text, setText] = useState('原有内容');
  return <BlockNotePanel busy={false} dirty={text !== '原有内容'} noteText={text} translatedText={translation}
    segment={{ uid: 'a', text: source, markdown: '', page_idx: 0, segment_type: 'paragraph', bbox: null, continuation_group_id: null }}
    sourceEntryId="e" workspaceRoot={null} onNoteTextChange={setText} onSave={save}/>;
}
it('keeps empty inline records actionable and returns focus on collapse', () => {
  const collapse = vi.fn();
  const annotate = vi.fn();
  const ui = render(<div data-reflow-virtual-item>
    <section className="reflow-segment" tabIndex={0} />
    <BlockNotePanel busy={false} dirty={false} noteText="" sourceEntryId="e" workspaceRoot={null}
      segment={{ uid: 'a', text: 'Original', markdown: '', page_idx: 0, segment_type: 'paragraph', bbox: null }}
      onNoteTextChange={vi.fn()} onSave={() => true} onCollapse={collapse} onOpenAnnotation={annotate} />
  </div>);
  expect(ui.container.querySelector('[data-record-drag],.block-note-actions')).toBeNull();
  expect(screen.getByRole('button', { name: '写笔记' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '加批注' }));
  expect(annotate).toHaveBeenCalledOnce();
  fireEvent.mouseDown(screen.getByRole('tab', { name: '原文' }), { button: 0 });
  expect(screen.getByText('Original')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '写笔记' })).toBeNull();
  fireEvent.keyDown(screen.getByRole('tab', { name: '原文' }), { key: 'Escape' });
  expect(collapse).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(ui.container.querySelector('.reflow-segment'));
});
it('does not render the diagram again when a saved source view opens under a figure', () => {
  render(<BlockNotePanel busy={false} dirty={false} noteText="图片备注" translatedText="旧译文" sourceEntryId="e" workspaceRoot={null}
    segment={{ uid: 'f', text: 'graph TD', markdown: null, page_idx: 0, segment_type: 'figure', bbox: null }}
    onNoteTextChange={vi.fn()} onSave={() => true} onCollapse={vi.fn()} recordsOnly initialView="original" />);
  expect(screen.getByText('图片备注')).toBeTruthy();
  expect(screen.queryByRole('tab', { name: '原文' })).toBeNull();
  expect(screen.queryByRole('tab', { name: '译文' })).toBeNull();
  expect(screen.queryByText('graph TD')).toBeNull();
});
it('starts in preview and cancels edits back to the original content', () => {
  render(<Fixture/>);
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '编辑笔记' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '改动' } });
  expect(screen.getByRole('dialog', { name: '编辑片段笔记' })).toBeTruthy();
  expect(document.querySelector('[data-slot=dialog-overlay]')).toBeTruthy();
  expect(document.querySelector('[data-block-note-mode=preview]')?.textContent).toContain('原有内容');
  fireEvent.click(screen.getByRole('button', { name: '关闭对话框' }));
  fireEvent.click(screen.getByText('不保存并关闭'));
  expect(screen.getByText('原有内容')).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
});
it('returns to preview only after successful save', async () => {
  render(<Fixture/>);
  fireEvent.click(screen.getByRole('button', { name: '编辑笔记' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '新内容' } });
  fireEvent.keyDown(screen.getByRole('textbox'), { ctrlKey: true, key: 's' });
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  expect(screen.getByText('新内容')).toBeTruthy();
});
it('keeps the draft editable after a failed save', async () => {
  render(<Fixture save={async () => false}/>);
  fireEvent.click(screen.getByRole('button', { name: '编辑笔记' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '保留草稿' } });
  fireEvent.keyDown(screen.getByRole('textbox'), { ctrlKey: true, key: 's' });
  await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('保留草稿');
});

it('switches between the translation and all records without editing', () => {
  render(<Fixture translation="已有译文" />);
  fireEvent.mouseDown(screen.getByRole('tab', { name: '译文' }), { button: 0 });
  expect(screen.getByText('已有译文')).toBeTruthy();
  expect(screen.queryByText('原有内容')).toBeNull();
  fireEvent.mouseDown(screen.getByRole('tab', { name: '全部' }), { button: 0 });
  expect(screen.getByText('原有内容')).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
});

it('highlights a translation in place on hover or keyboard focus without a popup', () => {
  vi.stubGlobal('PointerEvent', class extends MouseEvent { pointerType = 'mouse'; });
  render(<RecordSentenceProvider><Fixture source="Water freezes. Ice melts." translation="水结冰。冰融化。" /></RecordSentenceProvider>);
  fireEvent.mouseDown(screen.getByRole('tab', { name: '译文' }), { button: 0 });
  const [first, second] = screen.getAllByRole('group', { name: /译文第/ });
  fireEvent.pointerMove(first, { buttons: 0 });
  expect(first.hasAttribute('data-highlighted')).toBe(true);
  expect(screen.queryByText('Water freezes.')).toBeNull();
  fireEvent.pointerLeave(first);
  expect(first.hasAttribute('data-highlighted')).toBe(false);
  fireEvent.focus(second);
  expect(second.hasAttribute('data-highlighted')).toBe(true);
  expect(screen.queryByText('Ice melts.')).toBeNull();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(second.hasAttribute('data-highlighted')).toBe(false);
});

it('keeps the complete translation when numeric anchors disagree', () => {
  render(<Fixture source="Group 1 improved. Group 2 declined." translation="第 4 组改善。第 5 组下降。" />);
  fireEvent.mouseDown(screen.getByRole('tab', { name: '译文' }), { button: 0 });
  expect(screen.getByText('第 4 组改善。第 5 组下降。')).toBeTruthy();
  expect(screen.queryByRole('group', { name: /译文第/ })).toBeNull();
});

it('guards Escape and preserves the draft when continuing', async () => {
  render(<Fixture />);
  fireEvent.click(screen.getByRole('button', { name: '编辑笔记' }));
  const editor = screen.getByRole('textbox');
  fireEvent.change(editor, { target: { value: '还在编辑' } });
  fireEvent.keyDown(editor, { key: 'Escape' });
  fireEvent.click(await screen.findByRole('button', { name: '继续编辑' }));
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('还在编辑');
});
it('provides actions for an empty card and distinguishes quoted annotations from notes', () => {
  const open = vi.fn();
  const props = { busy: false, dirty: false, noteText: '',
    segment: { uid: 'a', text: '', page_idx: 0, segment_type: 'paragraph' as const, bbox: null, markdown: null },
    sourceEntryId: 'e', workspaceRoot: null, onOpenAnnotation: open,
    onNoteTextChange: vi.fn(), onSave: vi.fn() };
  const view = render(<BlockNotePanel {...props} />);
  expect(screen.getByText('写笔记')).toBeTruthy();
  fireEvent.click(screen.getByText('加批注'));
  expect(open).toHaveBeenCalledWith();
  view.rerender(<BlockNotePanel {...props} noteText="阅读小结" annotations={[{
    annotation_id: 'one', segment_uid: 'a', kind: 'highlight', importance: 'important', content: '观察',
    text_selection: { text: '选中的话', page_idx: 0, rects: [], color: 'yellow' },
    created_at: '', updated_at: ''
  }]} />);
  expect(screen.getByText('阅读小结')).toBeTruthy();
  expect(screen.getByText('选中的话').tagName).toBe('BLOCKQUOTE');
  fireEvent.mouseDown(screen.getByRole('tab', { name: '笔记' }), { button: 0 });
  expect(screen.queryByText('观察')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.mouseDown(screen.getByRole('tab', { name: '批注' }), { button: 0 });
  expect(screen.queryByText('阅读小结')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByText('编辑'));
  expect(open).toHaveBeenCalledWith('one');
});

it('blocks save and Ctrl+S for an over-limit draft without losing its contents', () => {
  const save = vi.fn(() => true);
  render(<Fixture save={save} />);
  fireEvent.click(screen.getByRole('button', { name: '编辑笔记' }));
  const editor = screen.getByRole('textbox');
  fireEvent.change(editor, { target: { value: '文'.repeat(501) } });
  expect(screen.getByRole('button', { name: '保存' })).toHaveProperty('disabled', true);
  fireEvent.keyDown(editor, { key: 's', ctrlKey: true });
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByRole('alert').textContent).toContain('500 字以内');
  fireEvent.click(screen.getByRole('button', { name: '取消编辑' }));
  expect(screen.getByRole('button', { name: '保存并关闭' })).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
  expect(editor).toHaveProperty('value', '文'.repeat(501));
  fireEvent.change(editor, { target: { value: '文'.repeat(500) } });
  expect(screen.getByRole('button', { name: '保存' })).toHaveProperty('disabled', false);
});

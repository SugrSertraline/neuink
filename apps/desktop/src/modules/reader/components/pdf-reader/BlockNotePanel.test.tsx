// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BlockNotePanel } from './BlockNotePanel';
vi.mock('@/shared/components/SourceSnapshotPreview', () => ({ SourceSnapshotPreview: ({ markdown }: { markdown: string }) => <p>{markdown}</p> }));
vi.mock('./SegmentNoteEditor', () => ({ SegmentNoteEditor: (p: { noteText: string; onNoteTextChange: (s: string) => void; onSave: () => void }) => <textarea aria-label="笔记正文" value={p.noteText} onChange={e => p.onNoteTextChange(e.target.value)}/> }));
afterEach(cleanup);
function Fixture({ save = () => true, translation }: { save?: () => Promise<boolean> | boolean; translation?: string }) {
  const [text, setText] = useState('原有内容');
  return <BlockNotePanel annotationCount={0} busy={false} dirty={text !== '原有内容'} noteText={text} translatedText={translation}
    segment={{ uid: 'a', text: '', markdown: '', page_idx: 0, segment_type: 'paragraph', bbox: null, continuation_group_id: null }}
    sourceEntryId="e" workspaceRoot={null} onClose={() => {}} onModeChange={() => {}} onNoteTextChange={setText} onSave={save}/>;
}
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
  const props = { annotationCount: 0, busy: false, dirty: false, showModeSwitch: false, noteText: '',
    segment: { uid: 'a', text: '', page_idx: 0, segment_type: 'paragraph' as const, bbox: null, markdown: null },
    sourceEntryId: 'e', workspaceRoot: null, onOpenAnnotation: open, onClose: vi.fn(), onModeChange: vi.fn(),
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

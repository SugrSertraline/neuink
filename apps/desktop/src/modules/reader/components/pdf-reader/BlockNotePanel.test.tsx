// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BlockNotePanel } from './BlockNotePanel';
vi.mock('@/shared/components/SourceSnapshotPreview', () => ({ SourceSnapshotPreview: ({ markdown }: { markdown: string }) => <p>{markdown}</p> }));
vi.mock('./SegmentNoteEditor', () => ({ SegmentNoteEditor: (p: { noteText: string; onNoteTextChange: (s: string) => void; onSave: () => void }) => <><textarea aria-label="笔记正文" value={p.noteText} onChange={e => p.onNoteTextChange(e.target.value)}/><button onClick={p.onSave}>保存</button></> }));
afterEach(cleanup);
function Fixture({ save = () => true }: { save?: () => Promise<boolean> | boolean }) {
  const [text, setText] = useState('原有内容');
  return <BlockNotePanel annotationCount={0} busy={false} dirty={text !== '原有内容'} noteText={text}
    segment={{ uid: 'a', text: '', markdown: '', page_idx: 0, segment_type: 'paragraph', bbox: null, continuation_group_id: null }}
    sourceEntryId="e" workspaceRoot={null} onClose={() => {}} onModeChange={() => {}} onNoteTextChange={setText} onSave={save}/>;
}
it('starts in preview and cancels edits back to the original content', () => {
  render(<Fixture/>);
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByText('编辑'));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '改动' } });
  fireEvent.click(screen.getByText('取消编辑'));
  expect(screen.getByText('原有内容')).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
});
it('returns to preview only after successful save', async () => {
  render(<Fixture/>);
  fireEvent.click(screen.getByText('编辑'));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '新内容' } });
  fireEvent.click(screen.getByText('保存'));
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  expect(screen.getByText('新内容')).toBeTruthy();
});
it('keeps the draft editable after a failed save', async () => {
  render(<Fixture save={async () => false}/>);
  fireEvent.click(screen.getByText('编辑'));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '保留草稿' } });
  fireEvent.click(screen.getByText('保存'));
  await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('保留草稿');
});

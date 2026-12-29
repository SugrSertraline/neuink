// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EntryAiFields } from './EntryAiFields';
import { completeEntryFields } from './aiFieldCompletion';
vi.mock('./aiFieldCompletion', () => ({ completeEntryFields: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const result = { suggestions: [{ name: '出版类型', value: '会议', quote: 'Published in conference proceedings', source: '当前论文正文' }], notice: '请核对' };
it('requires review before filling and does not write automatically', async () => {
  vi.mocked(completeEntryFields).mockResolvedValue(result);
  const apply = vi.fn(() => 1);
  render(<EntryAiFields root="test" entryId="paper" definitions={[]} onApply={apply} />);
  fireEvent.click(screen.getByRole('button', { name: 'AI 补全属性' }));
  fireEvent.click(screen.getByRole('button', { name: '生成候选属性' }));
  await screen.findByText('出版类型：会议');
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '填入选中属性' }));
  expect(apply).toHaveBeenCalledWith(result.suggestions);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
it('aborts on closing and ignores a late result', async () => {
  let finish!: (value: typeof result) => void;
  vi.mocked(completeEntryFields).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  render(<EntryAiFields root="test" entryId="paper" definitions={[]} onApply={() => 0} />);
  fireEvent.click(screen.getByRole('button', { name: 'AI 补全属性' }));
  fireEvent.click(screen.getByRole('button', { name: '生成候选属性' }));
  const signal = vi.mocked(completeEntryFields).mock.calls[0][3];
  fireEvent.click(screen.getByRole('button', { name: '取消生成' }));
  expect(signal.aborted).toBe(true);
  await act(async () => finish(result));
  fireEvent.click(screen.getByRole('button', { name: 'AI 补全属性' }));
  expect(screen.queryByText('出版类型：会议')).toBeNull();
});

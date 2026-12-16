// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import { readReadingState } from '@/shared/ipc/workspaceApi';
import { emitReadingStateUpdated } from '@/shared/lib/readingStateEvents';
import type { EntryReadingState } from '@/shared/types/domain';
import { EntryReadingAction } from './EntryReadingAction';

vi.mock('@/shared/ipc/workspaceApi', () => ({ readReadingState: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const entry: LibraryEntry = { id: 'paper', title: '论文', tags: [], tagIds: [], fields: {}, contents: [], pdfFileName: 'paper.pdf',
  status: 'Parsed', progress: 100, createdAt: '', updatedAt: '', parseMessage: null, parseEndpoint: null };
const state: EntryReadingState = { entry_id: 'paper', version: 1, mode: 'reflow', current_page_idx: 3, page_count: 12,
  document_hash: null, visited_pages: [3], last_read_at: null, total_active_ms: 5000, session_count: 1, daily_active_ms: {} };

it('resumes the last view and does not let stale reads replace a newer page', async () => {
  let finish!: (value: EntryReadingState) => void;
  vi.mocked(readReadingState).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const onOpen = vi.fn();
  render(<EntryReadingAction entry={entry} root="library" onOpen={onOpen} />);
  expect(screen.getByRole('button', { name: '打开 PDF' })).toBeTruthy();
  act(() => emitReadingStateUpdated(state));
  await act(async () => { finish({ ...state, mode: 'pdf', current_page_idx: 0 }); });
  expect(screen.getByText(/第 4 页，共 12 页/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '继续阅读' }));
  expect(onOpen).toHaveBeenCalledWith('reflow');
  act(() => emitReadingStateUpdated({ ...state, mode: 'pdf', current_page_idx: 8 }));
  fireEvent.click(screen.getByRole('button', { name: '继续阅读' }));
  expect(onOpen).toHaveBeenLastCalledWith('pdf');
  expect(readReadingState).toHaveBeenCalledExactlyOnceWith('library', 'paper');
});

it('keeps the original accessible when history is unavailable or invalid', async () => {
  vi.mocked(readReadingState).mockRejectedValueOnce(new Error('unavailable'));
  const onOpen = vi.fn();
  render(<EntryReadingAction entry={entry} root="library" onOpen={onOpen} />);
  act(() => emitReadingStateUpdated({ ...state, current_page_idx: 18 }));
  fireEvent.click(screen.getByRole('button', { name: '打开 PDF' }));
  expect(onOpen).toHaveBeenCalledWith('pdf');
  expect(screen.queryByRole('progressbar')).toBeNull();
});

it.each(['Not started', 'Canceled', 'Failed'] as const)('uses the correct queue action for %s and prevents duplicate submits', async status => {
  const start = vi.fn(), retry = vi.fn();
  render(<EntryReadingAction root={null} entry={{ ...entry, status }} onOpen={vi.fn()} onStart={start} onRetry={retry} />);
  const button = screen.getByRole('button', { name: status === 'Failed' ? '重试解析' : '开始解析' });
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
  expect(status === 'Failed' ? retry : start).toHaveBeenCalledExactlyOnceWith('paper');
  expect(status === 'Failed' ? start : retry).not.toHaveBeenCalled();
});

it.each(['Queued', 'Uploading', 'Parsing'] as const)('shows %s progress without offering to enqueue again', status => {
  render(<EntryReadingAction root={null} entry={{ ...entry, status, progress: 0 }} onOpen={vi.fn()} onStart={vi.fn()} onRetry={vi.fn()} />);
  expect(screen.getByRole('status').textContent).toMatch(/等待解析|正在上传|正在解析/);
  expect(screen.queryByRole('button', { name: /开始解析|重试解析/ })).toBeNull();
  expect(screen.getByRole('button', { name: '打开 PDF' })).toBeTruthy();
});

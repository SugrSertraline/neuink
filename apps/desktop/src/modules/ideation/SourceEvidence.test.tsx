// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SourceEvidence } from './SourceEvidence';
const source = vi.hoisted(() => vi.fn());
vi.mock('@/shared/ipc/assistantApi', () => ({ readSegmentContent: source }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
it('keeps the snapshot and refuses to navigate when the source has changed', async () => {
  source.mockResolvedValue({ segment_uid: 'seg-1', page_idx: 1, text: '不同的原文' });
  const open = vi.fn();
  render(<SourceEvidence root="r" entryId="e" source={{ segment_uid: 'seg-1', page_idx: 1, quote: '之前的摘录' }} onOpen={open} />);
  fireEvent.click(screen.getByText('核对原文 · 第 2 页'));
  await screen.findByRole('alert');
  expect(screen.getByText('之前的摘录')).toBeTruthy();
  expect(open).not.toHaveBeenCalled();
});

it.each([false, true])('opens an interior match, including when repeated (%s)', async repeated => {
  const quote = 'selected result';
  source.mockResolvedValue({ segment_uid: 'resolved-seg', page_idx: 3,
    text: `An introduction. **${quote}**.${repeated ? ' Another ' + quote + '.' : ''}` });
  const open = vi.fn();
  render(<SourceEvidence root="r" entryId="e" source={{ segment_uid: 'seg-1', page_idx: 1, quote }} onOpen={open} />);
  fireEvent.click(screen.getByRole('button', { name: '核对原文 · 第 2 页' }));
  await waitFor(() => expect(open).toHaveBeenCalledWith({ sourceEntryId: 'e', page: 4, segmentUid: 'resolved-seg' }));
  expect(screen.queryByRole('status')?.textContent?.includes('出现多处') ?? false).toBe(repeated);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('drops a delayed result when another card source replaces the old source', async () => {
  let resolve!: (value: { segment_uid: string; page_idx: number; text: string }) => void;
  source.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const open = vi.fn();
  const view = (uid: string) => <SourceEvidence root="r" entryId="e" source={{ segment_uid: uid, page_idx: 1, quote: '摘录' }} onOpen={open} />;
  const ui = render(view('old'));
  fireEvent.click(screen.getByRole('button'));
  ui.rerender(view('new'));
  await act(async () => resolve({ segment_uid: 'old', page_idx: 1, text: '有摘录' }));
  expect(open).not.toHaveBeenCalled();
  expect(screen.getByRole('button').textContent).toContain('核对原文');
});

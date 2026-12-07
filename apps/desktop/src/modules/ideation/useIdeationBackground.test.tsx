// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { IdeationDraftList } from '@/shared/ipc/ideationApi';
import { useIdeationBackground } from './useIdeationBackground';
const mocks = vi.hoisted(() => ({ list: vi.fn(), generate: vi.fn() }));
vi.mock('@/shared/ipc/ideationApi', () => ({ listIdeationDrafts: mocks.list }));
vi.mock('./generateCards', () => ({ generatePaperCards: mocks.generate }));
afterEach(() => { cleanup(); vi.resetAllMocks(); localStorage.clear(); });
const emptyList: IdeationDraftList = { summaries: [], errors: [] };
const mixedList: IdeationDraftList = {
  summaries: [{ entry_id: 'good', status: 'ready', count: 0, partial: false, revision: 'r1', card_ids: [], cards: [] }],
  errors: [{ entry_id: 'bad', error: 'invalid JSON' }],
};

it('only reads existing cards even when the old auto-generation preference was enabled', async () => {
  localStorage.setItem('neuink.ideation.auto:root', '1');
  mocks.list.mockResolvedValue(emptyList);
  const { result } = renderHook(() => useIdeationBackground('root', [{ id: 'a', status: 'Parsed' }] as any, { version: 2, cards: [], placements: [] }, true));
  await waitFor(() => expect(result.current.summaries).toEqual([]));
  expect(mocks.generate).not.toHaveBeenCalled();
});

it('keeps readable drafts and per-paper errors without setting a catalog error', async () => {
  mocks.list.mockResolvedValue(mixedList);
  const { result } = renderHook(() => useIdeationBackground('root', [], null, true));
  await waitFor(() => expect(result.current.summaries).toEqual(mixedList.summaries));
  expect(result.current.draftErrors).toEqual(mixedList.errors);
  expect(result.current.error).toBeNull();
});

it('reports catalog failures without generating replacement cards', async () => {
  mocks.list.mockRejectedValue(new Error('read'));
  const { result } = renderHook(() => useIdeationBackground('root', [], null, true));
  await waitFor(() => expect(result.current.error).toContain('读取失败'));
  expect(result.current.summaries).toBeNull();
  expect(result.current.draftErrors).toEqual([]);
  expect(mocks.generate).not.toHaveBeenCalled();
});

it('ignores an older refresh that resolves after a newer refresh', async () => {
  let resolveOlder!: (list: IdeationDraftList) => void;
  const olderRead = new Promise<IdeationDraftList>(resolve => { resolveOlder = resolve; });
  mocks.list.mockResolvedValueOnce(emptyList).mockReturnValueOnce(olderRead).mockResolvedValueOnce(mixedList);
  const { result } = renderHook(() => useIdeationBackground('root', [], null, true));
  await waitFor(() => expect(result.current.summaries).toEqual([]));
  let olderRefresh!: Promise<void>;
  await act(async () => {
    olderRefresh = result.current.refresh();
    await result.current.refresh();
  });
  await act(async () => { resolveOlder(emptyList); await olderRefresh; });
  expect(result.current.summaries).toEqual(mixedList.summaries);
  expect(result.current.draftErrors).toEqual(mixedList.errors);
  expect(result.current.error).toBeNull();
});

it('ignores a late catalog failure and old refresh callback after switching libraries', async () => {
  let rejectOlder!: (reason: Error) => void;
  const olderRead = new Promise<IdeationDraftList>((_, reject) => { rejectOlder = reject; });
  mocks.list.mockReturnValueOnce(olderRead).mockResolvedValueOnce(mixedList);
  const { result, rerender } = renderHook(({ root }) => useIdeationBackground(root, [], null, true), {
    initialProps: { root: 'old' },
  });
  const oldRefresh = result.current.refresh;
  rerender({ root: 'new' });
  await waitFor(() => expect(result.current.summaries).toEqual(mixedList.summaries));
  await act(async () => {
    await oldRefresh();
    rejectOlder(new Error('old library read failed'));
  });
  expect(mocks.list.mock.calls).toEqual([['old'], ['new']]);
  expect(result.current.draftErrors).toEqual(mixedList.errors);
  expect(result.current.error).toBeNull();
});

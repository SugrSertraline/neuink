// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { IdeationDraftList, IdeationState } from '@/shared/ipc/ideationApi';
import { useIdeationBackground } from './useIdeationBackground';
const mocks = vi.hoisted(() => ({ list: vi.fn(), read: vi.fn(), save: vi.fn(), generate: vi.fn() }));
vi.mock('@/shared/ipc/ideationApi', () => ({ listIdeationDrafts: mocks.list, readIdeationDraft: mocks.read, saveIdeationDraft: mocks.save }));
vi.mock('./generateCards', async importOriginal => ({ ...await importOriginal<typeof import('./generateCards')>(), generatePaperCards: mocks.generate }));
afterEach(() => { cleanup(); vi.resetAllMocks(); localStorage.clear(); });
const collection: IdeationState = { version: 2, cards: [], placements: [] };
const getCollection = () => collection;
const emptyList: IdeationDraftList = { summaries: [], errors: [] };
const mixedList: IdeationDraftList = {
  summaries: [{ entry_id: 'good', status: 'ready', count: 0, partial: false, revision: 'r1', card_ids: [], cards: [] }],
  errors: [{ entry_id: 'bad', error: 'invalid JSON' }],
};

it('only reads existing cards even when the old auto-generation preference was enabled', async () => {
  localStorage.setItem('neuink.ideation.auto:root', '1');
  mocks.list.mockResolvedValue(emptyList);
  const { result } = renderHook(() => useIdeationBackground('root', getCollection));
  await waitFor(() => expect(result.current.summaries).toEqual([]));
  expect(mocks.generate).not.toHaveBeenCalled();
});

it('keeps readable drafts and per-paper errors without setting a catalog error', async () => {
  mocks.list.mockResolvedValue(mixedList);
  const { result } = renderHook(() => useIdeationBackground('root', getCollection));
  await waitFor(() => expect(result.current.summaries).toEqual(mixedList.summaries));
  expect(result.current.draftErrors).toEqual(mixedList.errors);
  expect(result.current.error).toBeNull();
});

it('reports catalog failures without generating replacement cards', async () => {
  mocks.list.mockRejectedValue(new Error('read'));
  const { result } = renderHook(() => useIdeationBackground('root', getCollection));
  await waitFor(() => expect(result.current.error).toContain('读取失败'));
  expect(result.current.summaries).toBeNull();
  expect(result.current.draftErrors).toEqual([]);
  expect(mocks.generate).not.toHaveBeenCalled();
});

it('ignores an older refresh that resolves after a newer refresh', async () => {
  let resolveOlder!: (list: IdeationDraftList) => void;
  const olderRead = new Promise<IdeationDraftList>(resolve => { resolveOlder = resolve; });
  mocks.list.mockResolvedValueOnce(emptyList).mockReturnValueOnce(olderRead).mockResolvedValueOnce(mixedList);
  const { result } = renderHook(() => useIdeationBackground('root', getCollection));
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
  const { result, rerender } = renderHook(({ root }) => useIdeationBackground(root, getCollection), {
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

const oldCard = { id: 'old', entry_id: 'a', kind: 'problem' as const, title: '旧草稿', body: '内容', origin: 'ai_draft' as const };
const oldDraft = { entry_id: 'a', status: 'ready', partial: false, model: 'test', cards: [oldCard], relations: [] };

it('reads the latest draft revision and removes only exact matches against newly persisted cards', async () => {
  mocks.list.mockResolvedValue(emptyList);
  mocks.read.mockResolvedValue({ revision: 'latest-draft-revision', draft: oldDraft });
  mocks.save.mockImplementation(async (_root, _revision, draft) => ({ revision: 'saved', draft }));
  const accepted = { ...oldCard, id: 'accepted', origin: 'ai_reviewed' as const };
  let persisted = collection;
  const { result } = renderHook(() => useIdeationBackground('root', getCollection, true, async () => persisted));
  let complete!: (result: unknown) => void;
  mocks.generate.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  let scan!: Promise<void>;
  act(() => { scan = result.current.startPaperScan('a'); });
  expect(mocks.read).not.toHaveBeenCalled();
  persisted = { ...collection, cards: [accepted] };
  await act(async () => {
    complete({ cards: [{ ...oldCard, id: 'duplicate' }, { ...oldCard, id: 'similar', body: '内容略有不同' }], relations: [{ from: 'duplicate', to: 'similar' }], model: 'test', partial: false });
    await scan;
  });
  expect(mocks.save).toHaveBeenCalledWith('root', 'latest-draft-revision', expect.objectContaining({
    cards: [expect.objectContaining({ id: 'similar', origin: 'ai_draft' })], relations: [],
  }));
  expect(result.current.scanResults.a.message).toContain('1 张新草稿');
});

it.each(['complete', 'partial', 'failure'])('clears old unconfirmed drafts only for complete zero results (%s)', async mode => {
  mocks.list.mockResolvedValue(emptyList);
  mocks.read.mockResolvedValue({ revision: 'r1', draft: oldDraft });
  mocks.save.mockImplementation(async (_root, _revision, draft) => ({ revision: 'r2', draft }));
  if (mode === 'failure') mocks.generate.mockRejectedValue(new Error('network'));
  else mocks.generate.mockResolvedValue({ cards: [], relations: [], model: 'test', partial: mode === 'partial' });
  const { result } = renderHook(() => useIdeationBackground('root', getCollection));
  await act(async () => { await result.current.startPaperScan('a'); });
  if (mode === 'complete') {
    expect(mocks.save).toHaveBeenCalledWith('root', 'r1', expect.objectContaining({ cards: [], relations: [], status: 'ready', partial: false }));
    expect(result.current.scanResults.a.message).toContain('已清理旧待核对草稿');
  } else {
    expect(mocks.save).not.toHaveBeenCalled();
    expect(result.current.scanResults.a.error).toBe(mode === 'failure' ? true : undefined);
  }
});

it('preserves an unclaimed reviewed legacy draft on complete rescan', async () => {
  const reviewed = { ...oldCard, id: 'legacy', origin: 'ai_reviewed' };
  mocks.list.mockResolvedValue(emptyList);
  mocks.read.mockResolvedValue({ revision: 'r1', draft: { ...oldDraft, cards: [oldCard, reviewed] } });
  mocks.save.mockResolvedValue({ revision: 'r2', draft: null });
  mocks.generate.mockResolvedValue({ cards: [], relations: [], model: 'test', partial: false });
  const { result } = renderHook(() => useIdeationBackground('root', getCollection));
  await act(async () => { await result.current.startPaperScan('a'); });
  expect(mocks.save).toHaveBeenCalledWith('root', 'r1', expect.objectContaining({ cards: [reviewed] }));
});

it('stops while rereading the latest draft before commit, ignoring the late read', async () => {
  mocks.list.mockResolvedValue(emptyList);
  let readComplete!: (snapshot: unknown) => void;
  mocks.read.mockImplementation(() => new Promise(resolve => { readComplete = resolve; }));
  mocks.generate.mockResolvedValue({ cards: [], relations: [], model: 'test', partial: false });
  const { result } = renderHook(() => useIdeationBackground('root', getCollection));
  let scan!: Promise<void>;
  await act(async () => { scan = result.current.startPaperScan('a'); });
  expect(mocks.read).toHaveBeenCalled();
  act(() => result.current.stopPaperScan('a'));
  await act(async () => {
    readComplete({ revision: 'r1', draft: oldDraft });
    await scan;
  });
  expect(mocks.generate.mock.calls[0][2].aborted).toBe(true);
  expect(mocks.save).not.toHaveBeenCalled();
  expect(result.current.scanResults.a.message).toContain('已停止');
});

it('does not stop an IPC that was already submitted', async () => {
  mocks.list.mockResolvedValue(emptyList);
  mocks.read.mockResolvedValue({ revision: 'r1', draft: oldDraft });
  let saveComplete!: (snapshot: unknown) => void;
  mocks.save.mockImplementation(() => new Promise(resolve => { saveComplete = resolve; }));
  mocks.generate.mockResolvedValue({ cards: [], model: 'test', partial: false });
  const { result } = renderHook(() => useIdeationBackground('root', getCollection));
  let scan!: Promise<void>;
  await act(async () => { scan = result.current.startPaperScan('a'); });
  expect(result.current.phase).toBe('saving');
  act(() => result.current.stopPaperScan('a'));
  expect(mocks.generate.mock.calls[0][2].aborted).toBe(false);
  await act(async () => { saveComplete({ revision: 'r2', draft: null }); await scan; });
  expect(result.current.scanResults.a.message).toContain('已清理');
});

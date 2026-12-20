// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useIdeation } from './useIdeation';
import { updateBoardGraph } from './ideationBoards';
const api = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn(), register: vi.fn(() => () => {}) }));
vi.mock('@/shared/ipc/ideationApi', () => ({ readIdeation: api.read, saveIdeation: api.save }));
vi.mock('@/modules/reader/components/segmentEditorDirtyRegistry', () => ({ registerSegmentEditorCloseHandler: api.register, setSegmentEditorDirty: vi.fn() }));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });
it('saves only changed data, debounces edits, and cancels a reverted edit', async () => {
  vi.useFakeTimers();
  const state = { version: 2, cards: [], placements: [], links: [], boards: [{ id: 'b', title: '原目标', description: '', created_at: '', updated_at: '' }] };
  api.read.mockResolvedValue({ revision: 'r1', state });
  api.save.mockImplementation(async (_root, _revision, value) => ({ revision: 'r2', state: value }));
  const { result } = renderHook(() => useIdeation('root'));
  await act(async () => {});
  act(() => result.current.update(current => structuredClone(current)));
  act(() => result.current.update(current => updateBoardGraph(current, 'b', graph => ({ ...graph, placements: [...graph.placements] }))));
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(api.save).not.toHaveBeenCalled(); expect(result.current.dirty).toBe(false);
  const title = (value: string) => result.current.update(current => ({ ...current, boards: current.boards?.map(board => ({ ...board, title: value, updated_at: 'later' })) }));
  act(() => title('临时目标')); act(() => title('原目标'));
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(api.save).not.toHaveBeenCalled(); expect(result.current.dirty).toBe(false);
  act(() => title('新目标')); act(() => title('最终目标'));
  await act(async () => { await vi.advanceTimersByTimeAsync(801); });
  expect(api.save).toHaveBeenCalledTimes(1);
  expect(api.save.mock.calls[0][2].boards[0].title).toBe('最终目标');
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(api.save).toHaveBeenCalledTimes(1);
});

const initial = { version: 2, cards: [], placements: [], links: [], boards: [] };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

it.each(['explicit save', 'close protection'])('waits for a coalesced follow-up through %s', async mode => {
  vi.useFakeTimers();
  api.read.mockResolvedValue({ revision: 'r1', state: initial });
  const first = deferred<unknown>(), second = deferred<unknown>();
  api.save.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const { result } = renderHook(() => useIdeation('root'));
  await act(async () => {});
  const setTitle = (title: string) => result.current.update(current => ({
    ...current, cards: [{ id: 'c', entry_id: 'paper', title, body: '说明', kind: 'method' }],
  }));
  act(() => setTitle('自动保存'));
  await act(async () => { await vi.advanceTimersByTimeAsync(801); });
  expect(api.save).toHaveBeenCalledTimes(1);
  const done = vi.fn();
  act(() => {
    setTitle('第一轮修改');
    const handler = api.register.mock.lastCall as unknown as [string, string, { save: () => Promise<boolean> }];
    void (mode === 'close protection' ? handler[2].save() : result.current.save()).then(done);
    setTitle('连续修改后的最终内容');
  });
  expect(api.save).toHaveBeenCalledTimes(1);
  await act(async () => first.resolve({ revision: 'r2', state: api.save.mock.calls[0][2] }));
  expect(done).not.toHaveBeenCalled();
  expect(api.save).toHaveBeenCalledTimes(2);
  expect(api.save.mock.calls[1]).toEqual(['root', 'r2', expect.objectContaining({ cards: [expect.objectContaining({ title: '连续修改后的最终内容' })] })]);
  await act(async () => second.resolve({ revision: 'r3', state: api.save.mock.calls[1][2] }));
  expect(done).toHaveBeenCalledWith(true);
  expect(result.current.dirty).toBe(false);
});

it.each(['write failed', 'revision conflict'])('reports a true save failure (%s) to every pending caller', async reason => {
  api.read.mockResolvedValue({ revision: 'r1', state: initial });
  api.save.mockRejectedValueOnce(new Error(reason));
  const { result } = renderHook(() => useIdeation('root'));
  await act(async () => {});
  await act(async () => {
    result.current.update(current => ({ ...current, cards: [{ id: 'c', entry_id: 'paper', title: '标题', body: '正文', kind: 'method' }] }));
    const first = result.current.save();
    result.current.update(current => ({ ...current, cards: current.cards.map(card => ({ ...card, title: '新标题' })) }));
    expect(await Promise.all([first, result.current.save()])).toEqual([false, false]);
  });
  expect(api.save).toHaveBeenCalledTimes(1);
  expect(result.current.error).toContain(reason);
  expect(result.current.dirty).toBe(true);
});

it('settles unsaved receipts on library switch and ignores the old IPC reply', async () => {
  api.read.mockResolvedValue({ revision: 'new', state: initial });
  const old = deferred<unknown>();
  api.save.mockReturnValueOnce(old.promise);
  const { result, rerender } = renderHook(({ root }) => useIdeation(root), { initialProps: { root: 'old' } });
  await act(async () => {});
  let receipt!: Promise<boolean>;
  act(() => {
    result.current.update(current => ({ ...current, cards: [{ id: 'c', entry_id: 'paper', title: '旧库', body: '说明', kind: 'method' }] }));
    receipt = result.current.save();
  });
  rerender({ root: 'new' });
  expect(await receipt).toBe(false);
  await act(async () => old.resolve({ revision: 'old-saved', state: api.save.mock.calls[0][2] }));
  expect(result.current.state?.cards).toEqual([]);
  expect(api.save).toHaveBeenCalledTimes(1);
});

it('reads a reopened library after its previous write has finished', async () => {
  api.read.mockResolvedValue({ revision: 'r1', state: initial });
  const write = deferred<unknown>();
  api.save.mockReturnValueOnce(write.promise);
  const old = renderHook(() => useIdeation('same-root'));
  await act(async () => {});
  act(() => {
    old.result.current.update(current => ({ ...current, cards: [{ id: 'c', entry_id: 'paper', title: '已提交', body: '说明', kind: 'method' }] }));
    void old.result.current.save();
  });
  old.unmount();
  const reopened = renderHook(() => useIdeation('same-root'));
  expect(api.read).toHaveBeenCalledTimes(1);
  const saved = { revision: 'r2', state: api.save.mock.calls[0][2] };
  api.read.mockResolvedValueOnce(saved);
  await act(async () => write.resolve(saved));
  expect(api.read).toHaveBeenCalledTimes(2);
  expect(reopened.result.current.state?.cards[0].title).toBe('已提交');
});

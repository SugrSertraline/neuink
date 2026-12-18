// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useBilingualSearchQuery } from './useBilingualSearchQuery';
import { useGlobalSearch } from './useGlobalSearch';
import { useSearchPreferences } from './useSearchPreferences';

const api = vi.hoisted(() => ({ generate: vi.fn(), search: vi.fn(), settings: vi.fn() }));
vi.mock('ai', () => ({ generateText: api.generate }));
vi.mock('@/shared/ipc/workspaceApi', () => ({ searchEntries: api.search }));
vi.mock('@/shared/ipc/assistantApi', () => ({ getLlmSettings: api.settings, subscribeLlmSettings: () => () => {} }));
vi.mock('../../assistant/sdk/provider', () => ({ createNeuinkModel: () => ({}), generationSettings: () => ({}) }));

const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  api.settings.mockResolvedValue({
    assistant_profile_id: 'demo',
    profiles: [{ id: 'demo', base_url: 'https://example.invalid', model: 'demo' }]
  });
  api.search.mockImplementation(async (_root, query) => ({ query, total_hit_count: 0 }));
  api.generate.mockResolvedValue({ text: 'time-dependent routing' });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

function useSearch(query: string) {
  const { preferences, update } = useSearchPreferences();
  const rewrite = useBilingualSearchQuery(query, preferences.bilingual);
  const search = useGlobalSearch({ root: 'demo', status: 'ready', query, englishQuery: rewrite.englishQuery });
  return { ...rewrite, ...search, preferences, update };
}

it('starts with bilingual enabled, shows original hits first and shares an explicit opt-out', async () => {
  const first = renderHook(() => useSearch('时变系统'));
  const second = renderHook(() => useSearch(''));
  await advance(0);
  expect(first.result.current.preferences.bilingual).toBe(true);
  await advance(185);
  expect(first.result.current.results?.query).toBe('时变系统');
  expect(api.generate).not.toHaveBeenCalled();
  await advance(275);
  await advance(1);
  expect(api.generate).toHaveBeenCalledOnce();
  expect(api.search).toHaveBeenLastCalledWith('demo', '时变系统', expect.objectContaining({ englishQuery: 'time-dependent routing' }));
  act(() => first.result.current.update({ bilingual: false }));
  expect(second.result.current.preferences.bilingual).toBe(false);
  expect(first.result.current.englishQuery).toBeNull();
  expect(localStorage.getItem('neuink.search.preferences.v1')).not.toContain('时变系统');
  act(() => first.result.current.update({ bilingual: true }));
});

it('debounces edits, excludes English-only input and ignores late responses after switching queries', async () => {
  let finish!: (result: { text: string }) => void;
  api.generate.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const view = renderHook(query => useSearch(query), { initialProps: '时变' });
  await advance(0);
  await advance(120);
  view.rerender('时变系统');
  await advance(451);
  expect(api.generate).toHaveBeenCalledOnce();
  view.rerender('graph');
  expect(view.result.current.results).toBeNull();
  await act(async () => finish({ text: 'wrong query' }));
  await advance(600);
  expect(view.result.current.englishQuery).toBeNull();
  expect(api.generate).toHaveBeenCalledOnce();
  expect(api.search).toHaveBeenLastCalledWith('demo', 'graph', expect.objectContaining({ englishQuery: undefined }));
});

it('keeps the original results when rewriting fails', async () => {
  api.generate.mockRejectedValueOnce(new Error('offline'));
  const view = renderHook(() => useSearch('异常检测'));
  await advance(0);
  await advance(500);
  expect(view.result.current.results?.query).toBe('异常检测');
  expect(view.result.current.failed).toBe(true);
  expect(api.search).toHaveBeenCalledOnce();
});

it('skips the model without a configured profile', async () => {
  api.settings.mockResolvedValue({ profiles: [] });
  const view = renderHook(() => useSearch('时变系统'));
  await advance(0);
  await advance(700);
  expect(view.result.current.available).toBe(false);
  expect(api.generate).not.toHaveBeenCalled();
  expect(api.search).toHaveBeenCalledOnce();
});

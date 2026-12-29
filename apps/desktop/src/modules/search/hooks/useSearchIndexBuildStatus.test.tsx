// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useSearchIndexBuildStatus } from './useSearchIndexBuildStatus';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/shared/ipc/workspaceApi', () => ({ getSearchIndexBuildStatus: read }));
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('retains idle state across timestamp-only polls but reports new progress', async () => {
  vi.useFakeTimers();
  read.mockResolvedValueOnce({ state: 'idle', updated_at_ms: 1 })
    .mockResolvedValueOnce({ state: 'idle', updated_at_ms: 2 })
    .mockResolvedValueOnce({ state: 'running', completed: 3 });
  const view = renderHook(() => useSearchIndexBuildStatus({ root: 'library' }));
  await act(async () => {});
  const first = view.result.current.searchIndexBuildStatus;
  expect(first?.state).toBe('idle');
  await act(async () => vi.advanceTimersByTimeAsync(900).then(() => undefined));
  expect(view.result.current.searchIndexBuildStatus).toBe(first);
  await act(async () => vi.advanceTimersByTimeAsync(900).then(() => undefined));
  expect(view.result.current.searchIndexBuildStatus?.completed).toBe(3);
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('backs off after three quiet responses and resumes fast polling during a build', async () => {
  vi.useFakeTimers();
  read.mockReset().mockResolvedValue({ state: 'idle' });
  const view = renderHook(() => useSearchIndexBuildStatus({ root: 'library' }));
  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  await advance(1800);
  expect(read).toHaveBeenCalledTimes(3);
  await advance(4900);
  expect(read).toHaveBeenCalledTimes(3);
  read.mockResolvedValue({ state: 'running', completed: 1 });
  await advance(100);
  await advance(900);
  expect(read).toHaveBeenCalledTimes(5);
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

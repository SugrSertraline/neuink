// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useCloudSync } from './useCloudSync';
import { createElement, type PropsWithChildren, type ReactNode } from 'react';
import { ToastContext } from '@/shared/hooks/useToast';
import { getLocalBackgroundJobs } from '@/shared/lib/localBackgroundJobs';
const mocks = vi.hoisted(() => ({ call: vi.fn(), listener: vi.fn(), stop: vi.fn() }));
vi.mock('@/shared/ipc/cloudAccountApi', () => ({ cloudAccount: mocks.call }));
vi.mock('@tauri-apps/api/event', () => ({ listen: mocks.listener }));
afterEach(() => { cleanup(); vi.useRealTimers(); delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__; vi.clearAllMocks(); });
it('keeps local checks running while waiting for a remote change and stops both loops on unmount', async () => {
  vi.useFakeTimers();
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  mocks.listener.mockResolvedValue(mocks.stop);
  let finish!: (value: unknown) => void;
  mocks.call.mockImplementation(request => request.action === 'sync_watch'
    ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(null));
  const view = renderHook(() => useCloudSync('current-library', true));
  await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
  expect(mocks.call.mock.calls.filter(([r]) => r.action === 'sync_watch')).toHaveLength(1);
  expect(mocks.call.mock.calls.filter(([r]) => r.action === 'sync_auto').length).toBeGreaterThanOrEqual(3);
  view.unmount();
  const count = mocks.call.mock.calls.length;
  await act(async () => { finish({ delay_ms: 1000 }); await vi.advanceTimersByTimeAsync(61000); });
  expect(mocks.call).toHaveBeenCalledTimes(count);
});
it('keeps task progress independent of the settings window and publishes confirmed completion', async () => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  let notify!: (event: unknown) => void;
  const stopExpiry = vi.fn();
  mocks.listener.mockImplementation(async (name, listener) => {
    if (name === 'cloud-account-session-expired') return stopExpiry;
    notify = listener; return mocks.stop;
  });
  const view = renderHook(() => useCloudSync(null, false));
  await waitFor(() => expect(mocks.listener).toHaveBeenCalled());
  const task = { id: 7812, running: true, cancelled: false, result: null, error: null,
    progress: { phase: 'uploading', confirmed_bytes: 100, total_bytes: 200, published: 0, received: 0, applied: 0 } };
  act(() => notify({ payload: { root: 'test-library', automatic: false, task } }));
  expect(getLocalBackgroundJobs().find(j => j.id === 'cloud-task:7812')?.progress.percent).toBe(50);
  expect(getLocalBackgroundJobs().find(j => j.id === 'cloud-task:7812')?.message).not.toContain('0.0 / 0.0 MB');
  act(() => notify({ payload: { root: 'test-library', automatic: true, task: { ...task,
    progress: { ...task.progress, phase: 'downloading', confirmed_bytes: 0, total_bytes: 0 } } } }));
  expect(getLocalBackgroundJobs().find(j => j.id === 'cloud-task:7812')?.message).toBe('正在检查待接收内容…');
  act(() => notify({ payload: { root: 'test-library', automatic: true, task: { ...task,
    progress: { ...task.progress, phase: 'checking', scanned: 2, scan_total: 8 } } } }));
  expect(getLocalBackgroundJobs().find(j => j.id === 'cloud-task:7812')?.message).toBe('核对同步结果 · 已检查 2 / 8 个条目');
  expect(getLocalBackgroundJobs().find(j => j.id === 'cloud-task:7812')?.progress.percent).toBe(25);
  act(() => notify({ payload: { root: 'test-library', automatic: true, task: { ...task,
    progress: { ...task.progress, phase: 'auditing', scanned: 2, scan_total: 8 } } } }));
  expect(getLocalBackgroundJobs().find(j => j.id === 'cloud-task:7812')?.message).toBe('完整校验本地内容 · 已检查 2 / 8 个条目');
  act(() => notify({ payload: { root: 'test-library', automatic: false, task: { ...task, running: false,
    result: { published: 1, received: 0, applied: 0, conflicts: 0, failures: [] } } } }));
  expect(getLocalBackgroundJobs().find(j => j.id === 'cloud-task:7812')?.status).toBe('succeeded');
  act(() => notify({ payload: { root: 'test-library', automatic: true, task: { ...task, id: 7813, running: false,
    result: { uploads_blocked: true, published: 0, received: 2, applied: 2, conflicts: 0, failures: [] } } } }));
  expect(getLocalBackgroundJobs().find(j => j.id === 'cloud-task:7813')?.status).toBe('failed');
  act(() => notify({ payload: { root: 'test-library', automatic: true, task: { ...task, id: 7814, running: false,
    result: { published: 0, received: 0, applied: 0, conflicts: 0, failures: [['board:ideation', '来源条目、解析或标签依赖尚未就绪，已保留待同步内容']] } } } }));
  expect(getLocalBackgroundJobs().find(j => j.id === 'cloud-task:7814')?.message).toContain('board:ideation');
  expect(getLocalBackgroundJobs().find(j => j.id === 'cloud-task:7814')?.message).not.toContain('冲突');
  act(() => notify({ payload: { root: 'test-library', automatic: true, task } }));
  expect(getLocalBackgroundJobs().find(j => j.id === 'cloud-task:7812')?.status).toBe('succeeded');
  act(() => notify({ payload: { root: 'test-library', automatic: true, task: { ...task, id: 7815, running: false } } }));
  expect(getLocalBackgroundJobs().find(j => j.id === 'cloud-task:7815')?.status).toBe('failed');
  view.unmount(); expect(mocks.stop).toHaveBeenCalledOnce();
  await waitFor(() => expect(stopExpiry).toHaveBeenCalledOnce());
});

it('shows one actionable sign-in notice when the failed sync reports the same expiry', async () => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  const notify = vi.fn().mockReturnValue('notice');
  const handlers = new Map<string, (event: {payload: unknown}) => void>();
  mocks.listener.mockImplementation(async (name, handler) => { handlers.set(name, handler); return mocks.stop; });
  const value = { notify, dismiss: vi.fn() };
  const wrapper = ({ children }: PropsWithChildren) => createElement(ToastContext.Provider, { value }, children);
  renderHook(() => useCloudSync('current-library', false, vi.fn()), { wrapper });
  await waitFor(() => expect(handlers.size).toBe(2));
  const message = '登录已失效，请重新登录以继续云同步。';
  act(() => {
    handlers.get('cloud-account-session-expired')!({ payload: message });
    handlers.get('cloud-sync-task')!({ payload: { root:'current-library', automatic:true, task:{
      id:7815, running:false, cancelled:false, result:null, error:message,
      progress:{phase:'idle',confirmed_bytes:0,total_bytes:0,published:0,received:0,applied:0},
    } } });
  });
  expect(notify).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ navigation:{kind:'cloud-sync',root:'current-library'}, description:message }));
});

it('dismisses an outstanding sync error only when the same library recovers', () => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  const toast = { notify: vi.fn(() => 'notice'), dismiss: vi.fn() };
  let send!: (event: unknown) => void;
  mocks.listener.mockImplementation(async (_name, listener) => { send = listener; return mocks.stop; });
  renderHook(() => useCloudSync('library', false), {
    wrapper: ({ children }: { children: ReactNode }) => <ToastContext.Provider value={toast}>{children}</ToastContext.Provider>,
  });
  function finish(id: number, root: string, error?: string) {
    act(() => send({ payload: { root, automatic: true, task: {
      id, error, running: false, cancelled: false, result: error ? null : { failures: [] },
      progress: { phase: 'checking', scanned: 1, scan_total: 1 },
    } } }));
  }
  finish(7901, 'library', '连接中断');
  finish(7902, 'library', '连接中断');
  expect(toast.notify).toHaveBeenCalledOnce();
  finish(7903, 'another');
  expect(toast.dismiss).not.toHaveBeenCalled();
  finish(7904, 'library');
  expect(toast.dismiss).toHaveBeenCalledWith('notice');
});

it('does not repeat a conflict warning for reordered failures or resurface an older failed task', () => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  const toast = { notify: vi.fn(() => 'notice'), dismiss: vi.fn() };
  let send!: (event: unknown) => void;
  mocks.listener.mockImplementation(async (_name, listener) => { send = listener; return mocks.stop; });
  renderHook(() => useCloudSync('current', false), {
    wrapper: ({ children }: { children: ReactNode }) => <ToastContext.Provider value={toast}>{children}</ToastContext.Provider>,
  });
  const finish = (id: number, failures: string[][]) => act(() => send({ payload: { root: 'current', task: {
    id, running: false, cancelled: false, error: null, progress: { phase: 'finished' },
    result: { failures, conflicts: failures.length ? 1 : 0 },
  } } }));
  const errors = [['a', '快照缺失'], ['b', '附件不可用']];
  finish(8301, errors);
  finish(8302, [...errors].reverse());
  expect(toast.notify).toHaveBeenCalledOnce();
  act(() => send({ payload: { root: 'current', task: {
    id: 8303, running: true, cancelled: false, progress: { phase: 'checking' },
  } } }));
  finish(8304, []);
  finish(8303, errors);
  expect(getLocalBackgroundJobs().find(j => j.id === 'cloud-task:8303')?.status).toBe('failed');
  expect(toast.notify).toHaveBeenCalledOnce();
  expect(toast.dismiss).toHaveBeenCalledOnce();
});

it('keeps the conflict count live and only offers to resolve after completion', () => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  const toast = { notify: vi.fn(() => 'running'), dismiss: vi.fn() };
  let send!: (event: unknown) => void;
  mocks.listener.mockImplementation(async (_name, listener) => { send = listener; return mocks.stop; });
  renderHook(() => useCloudSync('here', false, vi.fn()), {
    wrapper: ({ children }: { children: ReactNode }) => <ToastContext.Provider value={toast}>{children}</ToastContext.Provider>,
  });
  const step = (conflicts: number, running = true) => act(() => send({ payload: { root: 'here', task: {
    id: 9100, running, cancelled: false, progress: { phase: 'applying', conflicts },
    result: running ? null : { failures: [], conflicts },
  } } }));
  step(1); step(1); step(2);
  expect(toast.notify).toHaveBeenCalledOnce();
  expect(toast.notify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'info', title: '正在同步，已发现 1 项冲突' }));
  expect(getLocalBackgroundJobs().find(job => job.id === 'cloud-task:9100')?.message).toContain('已发现 2 项冲突');
  step(2, false);
  expect(toast.dismiss).toHaveBeenCalledWith('running');
  expect(toast.notify).toHaveBeenLastCalledWith(expect.objectContaining({ title: '同步已结束，有冲突待处理', action: expect.anything() }));
});

// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { installPerformanceLog, measuredInvoke } from './performanceLog';

const send = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke: send }));

it('records timings and failures without arguments, command results or errors', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  try {
    installPerformanceLog();
    send.mockResolvedValueOnce('private result').mockRejectedValueOnce(new Error('private error'));
    await expect(measuredInvoke('read_note', { text: 'private input' })).resolves.toBe('private result');
    await expect(measuredInvoke('update_note')).rejects.toThrow('private error');
    await vi.advanceTimersByTimeAsync(1500);
    const batch = send.mock.calls.find(([cmd]) => cmd === 'record_performance')?.[1];
    expect(batch.samples).toEqual(expect.arrayContaining([
      expect.objectContaining({ op: 'ipc.read_note', ok: true }),
      expect.objectContaining({ op: 'ipc.update_note', ok: false })
    ]));
    expect(JSON.stringify(batch)).not.toContain('private');
  } finally {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

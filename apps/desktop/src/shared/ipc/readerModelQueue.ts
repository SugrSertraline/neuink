import { isTauri } from '@tauri-apps/api/core';
import { measuredInvoke as invoke } from '../lib/performanceLog';
import type { LlmProfile } from './assistantApi';

/** Share the native translation queue with SDK calls. No credential or paper text crosses this IPC. */
export async function withReaderModelSlot<T>(
  profile: LlmProfile,
  signal: AbortSignal | undefined,
  run: (signal?: AbortSignal) => Promise<T>,
): Promise<T> {
  signal?.throwIfAborted();
  if (typeof window === 'undefined' || !isTauri()) return run(signal);
  const requestId = crypto.randomUUID();
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    void invoke('cancel_service_translation', { requestId }).catch(() => undefined);
  };
  window.addEventListener('pagehide', release, { once: true });
  signal?.addEventListener('abort', release, { once: true });
  try {
    await invoke('acquire_reader_model_slot', { requestId, profileId: profile.id });
    signal?.removeEventListener('abort', release);
    if (released) throw new DOMException('已取消', 'AbortError');
    // Waiting for another document never consumes the provider timeout.
    const deadline = AbortSignal.timeout(150_000);
    return await run(signal ? AbortSignal.any([deadline, signal]) : deadline);
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  } finally {
    signal?.removeEventListener('abort', release);
    window.removeEventListener('pagehide', release);
    release();
  }
}

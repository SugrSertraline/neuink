// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import type { LlmProfile } from './assistantApi';
import { withReaderModelSlot } from './readerModelQueue';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }));
vi.mock('../lib/performanceLog', () => ({ measuredInvoke: invoke }));
const profile = { id: 'reader', api_key: 'private-test-key' } as LlmProfile;

beforeEach(() => { invoke.mockReset().mockResolvedValue(undefined); });

it('waits for a native permit and releases it even if generation failed', async () => {
  let grant!: () => void;
  invoke.mockImplementationOnce(() => new Promise<void>(resolve => { grant = resolve; }));
  const run = vi.fn().mockRejectedValue(new Error('model unavailable'));
  const result = withReaderModelSlot(profile, undefined, run);
  const { requestId } = invoke.mock.calls[0][1];
  expect(invoke).toHaveBeenCalledWith('acquire_reader_model_slot', { profileId: 'reader', requestId });
  expect(run).not.toHaveBeenCalled();
  grant();
  await expect(result).rejects.toThrow('model unavailable');
  expect(run).toHaveBeenCalledWith(expect.any(AbortSignal));
  expect(invoke).toHaveBeenLastCalledWith('cancel_service_translation', { requestId });
});

it.each(['abort', 'pagehide'])('removes a queued request on %s even when a grant races cancellation', async reason => {
  let grant!: () => void;
  invoke.mockImplementationOnce(() => new Promise<void>(resolve => { grant = resolve; }));
  const owner = new AbortController();
  const run = vi.fn();
  const result = withReaderModelSlot(profile, owner.signal, run);
  const { requestId } = invoke.mock.calls[0][1];
  if (reason === 'abort') owner.abort();
  else window.dispatchEvent(new Event('pagehide'));
  expect(invoke).toHaveBeenLastCalledWith('cancel_service_translation', { requestId });
  grant();
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(run).not.toHaveBeenCalled();
});

it('does not release while a canceled SDK request is still winding down', async () => {
  const owner = new AbortController();
  let finish!: () => void;
  const run = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const result = withReaderModelSlot(profile, owner.signal, run);
  await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
  owner.abort();
  expect(invoke).toHaveBeenCalledTimes(1);
  finish();
  await result;
  expect(invoke).toHaveBeenCalledTimes(2);
});

import { expect, it, vi } from 'vitest';
import { buildSearchIndexes } from './indexJobs';

const api = vi.hoisted(() => ({ text: vi.fn(), visual: vi.fn() }));
vi.mock('@/shared/ipc/workspaceApi', () => ({
  rebuildSearchIndex: api.text, prepareVisualSearchIndex: api.visual
}));

it('rejects a duplicate from a second surface while continuing after one index fails', async () => {
  const both = { text: true, visual: true };
  let fail!: (error: Error) => void;
  api.text.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
  api.visual.mockResolvedValue({ document_count: 21 });
  const pending = buildSearchIndexes('workspace-a', both);
  expect(await buildSearchIndexes('workspace-a', both)).toBeNull();
  expect(api.visual).not.toHaveBeenCalled();
  fail(new Error('模型未就绪'));
  const result = await pending;
  expect(result?.errors).toEqual({ text: '模型未就绪' });
  expect(result?.visual?.document_count).toBe(21);
  expect(api.text).toHaveBeenCalledOnce();
  expect(api.visual).toHaveBeenCalledOnce();
  api.text.mockResolvedValue({ rebuilt_vector_count: 18 });
  const retry = await buildSearchIndexes('workspace-a', { text: true, visual: false });
  expect(retry?.errors).toEqual({});
  expect(api.visual).toHaveBeenCalledOnce();
});

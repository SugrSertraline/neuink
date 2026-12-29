import { afterEach, expect, it, vi } from 'vitest';
import { extractSelectionCard, type SelectionCardRequest } from './extractSelectionCard';

const mocks = vi.hoisted(() => ({ settings: vi.fn(), run: vi.fn() }));
vi.mock('@/shared/ipc/assistantApi', () => ({ getLlmSettings: mocks.settings }));
vi.mock('@/modules/assistant/sdk/modelTasks', () => ({ runJsonModelTask: mocks.run }));

const quote = 'We assume there is no distribution shift.';
const request: SelectionCardRequest = {
  requestId: 42, cardId: 'stable-id', root: 'root', entryId: 'a', segmentUid: 'seg', pageIdx: 2, quote,
  segmentText: 'In our setup, we run simulations. We assume there is no distribution shift.',
};
afterEach(() => vi.resetAllMocks());

it.each(['a, b.', '123 456 789', '⋯ § ± ∑'])('rejects %s before requesting a model', async quote => {
  await expect(extractSelectionCard({ ...request, quote }, new AbortController().signal)).rejects.toThrow('选区过短');
  expect(mocks.settings).not.toHaveBeenCalled();
  expect(mocks.run).not.toHaveBeenCalled();
});

it.each([['assumption', '前提假设'], ['limitation', '失败场景']])('keeps the %s classification and binds host evidence', async (kind, field) => {
  mocks.settings.mockResolvedValue({ assistant_profile: { model: 'test' } });
  mocks.run.mockResolvedValue({ kind, title: '适用边界', fields: { [field]: '数据分布保持稳定' },
    id: 'forged', entry_id: 'forged', sources: [{ segment_uid: 'forged' }] });
  const signal = new AbortController().signal;
  const result = await extractSelectionCard(request, signal);
  expect(result).toMatchObject({ id: 'stable-id', entry_id: 'a', origin: 'ai_reviewed', kind, title: '适用边界',
    sources: [{ segment_uid: 'seg', page_idx: 2, quote }] });
  expect(result.body).toContain(`**${field}**：数据分布保持稳定`);
  expect(result.body).not.toContain('核心步骤');
  expect(mocks.run).toHaveBeenCalledWith(expect.objectContaining({
    abortSignal: signal, system: expect.stringContaining('非方法段落不要归为 method'),
  }));
});

import { beforeEach, expect, it, vi } from 'vitest';
import type { FoldRecord } from '@/shared/ipc/foldingApi';
const m = vi.hoisted(() => ({ settings: vi.fn(), routing: vi.fn(), service: vi.fn(), save: vi.fn(), translate: vi.fn(), notify: vi.fn() }));
vi.mock('@/shared/ipc/selectionTranslationApi', () => ({ translateSelectionService: m.service }));
vi.mock('@/shared/ipc/assistantApi', () => ({ getLlmSettings: m.settings }));
vi.mock('@/shared/ipc/translationRoutingApi', async original => ({ ...await original<typeof import('@/shared/ipc/translationRoutingApi')>(), getTranslationRouting: m.routing }));
vi.mock('@/shared/ipc/foldingApi', () => ({ saveFoldTranslation: m.save }));
vi.mock('@/shared/lib/localBackgroundJobs', () => ({ runLocalBackgroundJob: (_: unknown, run: () => Promise<void>) => run() }));
vi.mock('../translation/modelSelectionTranslation', () => ({ translateSelectionWithProfile: m.translate }));
vi.mock('../translation/translationSource', () => ({ translationSourceProfile: () => ({ model: 'translator' }) }));
vi.mock('./foldTasks', () => ({ notifyFoldUpdated: m.notify }));
import { missingFoldTranslationTasks } from './foldTranslations';
import { translateFoldLevel } from './translateFoldLevel';

const record: FoldRecord = { segment_uid: 'p', source: 'Source.', evidence: [0], brief: ['Source.'],
  key: 'A result. A reason.', takeaway: 'A result.', topic: 'result', model: 'm', generated_at: '2026' };
beforeEach(() => { vi.clearAllMocks(); m.settings.mockResolvedValue({}); m.routing.mockResolvedValue({ paragraph: { kind: 'default_model' } });
  m.save.mockResolvedValue(undefined); m.translate.mockResolvedValue('结果。'); });

it('skips blank levels before queueing either automatic or manual translation', async () => {
  const blank = { ...record, brief: ['\n'], key: '\u200b', takeaway: ' &nbsp; ', topic: '' };
  expect(missingFoldTranslationTasks(blank)).toEqual([]);
  await translateFoldLevel('root', 'empty', 'Title', blank, 'takeaway');
  for (const action of [m.routing, m.settings, m.translate, m.service, m.save]) expect(action).not.toHaveBeenCalled();
});

it('uses the paragraph service for detail translations without loading a model', async () => {
  m.routing.mockResolvedValue({ paragraph: { kind: 'service', provider: 'niutrans' } });
  m.service.mockResolvedValue('小牛译文。');
  await translateFoldLevel('root', 'service-entry', 'Title', record, 'takeaway');
  expect(m.service).toHaveBeenCalledWith('A result.', 'niutrans', expect.any(AbortSignal));
  expect(m.settings).not.toHaveBeenCalled();
  expect(m.translate).not.toHaveBeenCalled();
  expect(m.save).toHaveBeenCalledWith('root', 'service-entry', 'p', 'takeaway', expect.objectContaining({ model: 'niutrans', translated_text: '小牛译文。' }));
});

it('translates the selected level and writes its exact source before notifying readers', async () => {
  await translateFoldLevel('root', 'entry', 'Title', record, 'takeaway');
  expect(m.translate).toHaveBeenCalledWith(expect.anything(), { sourceText: 'A result.', entryTitle: 'Title' }, { signal: expect.any(AbortSignal) });
  expect(m.save).toHaveBeenCalledWith('root', 'entry', 'p', 'takeaway', expect.objectContaining({ source_text: 'A result.', translated_text: '结果。' }));
  expect(m.notify).toHaveBeenCalledWith('root', 'entry');
});

it('shares a request while allowing one visible reader to leave', async () => {
  let finish!: (value: string) => void;
  m.translate.mockImplementation(() => new Promise<string>(resolve => { finish = resolve; }));
  const first = new AbortController();
  const a = translateFoldLevel('root', 'shared', 'Title', record, 'key', first.signal);
  const canceled = expect(a).rejects.toMatchObject({ name: 'AbortError' });
  const b = translateFoldLevel('root', 'shared', 'Title', record, 'key');
  await vi.waitFor(() => expect(m.translate).toHaveBeenCalledTimes(1));
  first.abort();
  await canceled;
  expect((m.translate.mock.calls[0][2] as { signal: AbortSignal }).signal.aborted).toBe(false);
  finish('结果及原因。'); await b;
  expect(m.save).toHaveBeenCalledTimes(1);
});

it('limits visible translation work and removes an abandoned queued request', async () => {
  const finishers: Array<(value: string) => void> = [];
  m.translate.mockImplementation(() => new Promise<string>(resolve => finishers.push(resolve)));
  const abort = new AbortController();
  const promises = [0, 1, 2, 3].map(index => translateFoldLevel('root', `queue-${index}`, 'Title', record, 'key', index === 3 ? abort.signal : undefined));
  const canceled = expect(promises[3]).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(m.translate).toHaveBeenCalledTimes(3));
  abort.abort(); await canceled;
  finishers.forEach(resolve => resolve('结果。'));
  await Promise.all(promises.slice(0, 3));
  expect(m.translate).toHaveBeenCalledTimes(3);
  expect(m.save).toHaveBeenCalledTimes(3);
});

it('does not save a response after the last reader leaves', async () => {
  let finish!: (value: string) => void;
  m.translate.mockImplementation(() => new Promise<string>(resolve => { finish = resolve; }));
  const abort = new AbortController();
  const promise = translateFoldLevel('root', 'left', 'Title', record, 'key', abort.signal);
  const canceled = expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(m.translate).toHaveBeenCalledTimes(1));
  const taskSignal = (m.translate.mock.calls[0][2] as { signal: AbortSignal }).signal;
  abort.abort(); await canceled;
  expect(taskSignal.aborted).toBe(true);
  finish('迟到的译文。');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(m.save).not.toHaveBeenCalled();
});

it('follows the default service for detail translations', async () => {
  m.routing.mockResolvedValue({ default_source: { kind: 'service', provider: 'niutrans' }, paragraph: { kind: 'default_model' } });
  m.service.mockResolvedValue('默认详略译文。');
  await translateFoldLevel('root', 'default-service-entry', 'Title', record, 'takeaway');
  expect(m.service).toHaveBeenCalledWith('A result.', 'niutrans', expect.any(AbortSignal));
  expect(m.settings).not.toHaveBeenCalled();
});

it('generates and stores English for Chinese source text even when Chinese translation uses a service', async () => {
  m.routing.mockResolvedValue({ paragraph: { kind: 'service', provider: 'niutrans' } });
  m.translate.mockResolvedValue('A result.');
  const chinese = { ...record, source: '这是中文论文原文，用于验证中英文详略。', takeaway: '这是研究结果。' };
  await translateFoldLevel('root', 'chinese-entry', 'Title', chinese, 'takeaway');
  expect(m.service).not.toHaveBeenCalled();
  expect(m.translate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ targetLanguage: 'en', sourceText: '这是研究结果。' }), expect.anything());
  expect(m.save).toHaveBeenCalledWith('root', 'chinese-entry', 'p', 'en:takeaway', expect.objectContaining({ translated_text: 'A result.' }));
});

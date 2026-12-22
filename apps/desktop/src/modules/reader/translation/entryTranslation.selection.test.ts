import { DEFAULT_TRANSLATION_ROUTING } from '@/shared/ipc/translationRoutingApi';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/shared/ipc/translationLogApi', () => ({ logTranslationFailure: mocks.log }));

it.each(['  \u200b\n', '&nbsp;', '![](images/figure.png)'])('skips empty selection %s before looking up a service', async text => {
  const { translateTextSelection } = await import('./entryTranslation');
  await expect(translateTextSelection({ ...request, text })).rejects.toThrow('没有可翻译的文字');
  for (const action of [mocks.routing, mocks.service, mocks.generate]) expect(action).not.toHaveBeenCalled();
});

const mocks = vi.hoisted(() => ({ settings: vi.fn(), generate: vi.fn(), service: vi.fn(), routing: vi.fn(), createModel: vi.fn(() => 'model'), log: vi.fn(async () => true) }));
vi.mock('@/shared/ipc/translationRoutingApi', async original => ({ ...await original<typeof import('@/shared/ipc/translationRoutingApi')>(), getTranslationRouting: mocks.routing }));
vi.mock('@/shared/ipc/selectionTranslationApi', () => ({ translateSelectionService: mocks.service }));
vi.mock('@/shared/ipc/assistantApi', () => ({ getLlmSettings: mocks.settings }));
vi.mock('ai', () => ({ generateText: mocks.generate }));
vi.mock('../../assistant/sdk/provider', () => ({ createNeuinkModel: mocks.createModel, generationSettings: () => ({}) }));

const request = { root: 'library', entryId: 'paper', entryTitle: '论文', text: 'Private selected source', context: 'Private paragraph context' };
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.settings.mockResolvedValue({ translation_profile: { max_context_length: 8192 } });
  mocks.service.mockResolvedValue(null);
  mocks.routing.mockResolvedValue(DEFAULT_TRANSLATION_ROUTING);
});

it('routes explicit NiuTrans selections without requiring any model configuration', async () => {
  mocks.routing.mockResolvedValue({ ...DEFAULT_TRANSLATION_ROUTING, selection: { kind: 'service', provider: 'niutrans' } });
  mocks.service.mockResolvedValue('小牛译文');
  const { translateTextSelection } = await import('./entryTranslation');
  expect(await translateTextSelection(request)).toBe('小牛译文');
  expect(mocks.service).toHaveBeenCalledWith(request.text, 'niutrans');
  expect(mocks.settings).not.toHaveBeenCalled();
});

describe('selection translation task lifecycle', () => {
  it('answers a known word locally without a service, model or background task', async () => {
    const { translateTextSelection } = await import('./entryTranslation');
    const registry = await import('@/shared/lib/localBackgroundJobs');
    await expect(translateTextSelection({ ...request, text: '  Embedding  ' })).resolves.toBe('嵌入表示');
    expect(mocks.service).not.toHaveBeenCalled();
    expect(mocks.settings).not.toHaveBeenCalled();
    expect(registry.getLocalBackgroundJobs()).toEqual([]);
  });
  it.each(['traﬃc', 'ﬂow', '  · “ﬂow,” ★  '])('translates PDF ligature word %s locally', async text => {
    const { translateTextSelection } = await import('./entryTranslation');
    const result = await translateTextSelection({ ...request, text });
    expect(result).toBeTruthy();
    expect(mocks.service).not.toHaveBeenCalled();
    expect(mocks.settings).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it('sends only an unknown single word to the selected service', async () => {
    mocks.service.mockResolvedValue('新词');
    const { translateTextSelection } = await import('./entryTranslation');
    await expect(translateTextSelection({ ...request, text: ' inventedword ' })).resolves.toBe('新词');
    expect(mocks.service).toHaveBeenCalledWith('inventedword');
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it('expands ligatures before sending an unknown selection to the service', async () => {
    mocks.service.mockResolvedValue('快速译文');
    const { translateTextSelection } = await import('./entryTranslation');
    await expect(translateTextSelection({ ...request, text: 'The ﬂow changes.' })).resolves.toBe('快速译文');
    expect(mocks.service).toHaveBeenCalledWith('The flow changes.');
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it('sends an unknown word without surrounding blanks or symbols', async () => {
    mocks.service.mockResolvedValue('新词');
    const { translateTextSelection } = await import('./entryTranslation');
    await expect(translateTextSelection({ ...request, text: '  · “inventedword,” ★  ' })).resolves.toBe('新词');
    expect(mocks.service).toHaveBeenCalledWith('inventedword');
  });
  it('omits paragraph context and paper title when an unknown word uses the model', async () => {
    mocks.generate.mockResolvedValue({ text: '新词' });
    const { translateTextSelection } = await import('./entryTranslation');
    await expect(translateTextSelection({ ...request, text: 'inventedword' })).resolves.toBe('新词');
    const input = mocks.generate.mock.calls[0][0];
    expect(input.prompt).toBe('inventedword');
    expect(input.prompt).not.toContain(request.context);
    expect(input.prompt).not.toContain(request.entryTitle);
  });
  it('uses the selected API without loading a model or sending paragraph context', async () => {
    mocks.service.mockResolvedValue('快速译文');
    const { translateTextSelection } = await import('./entryTranslation');
    await expect(translateTextSelection(request)).resolves.toBe('快速译文');
    expect(mocks.service).toHaveBeenCalledWith(request.text);
    expect(mocks.settings).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it('does not fall back to a model when the selected service fails', async () => {
    mocks.service.mockRejectedValue('翻译服务请求失败（HTTP 429）');
    const { translateTextSelection } = await import('./entryTranslation');
    await expect(translateTextSelection(request)).rejects.toContain('429');
    expect(mocks.settings).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it('tracks the same model request after subscribers close and does not copy selected text into task records', async () => {
    const { translateTextSelection } = await import('./entryTranslation');
    const registry = await import('@/shared/lib/localBackgroundJobs');
    let resolve!: (value: { text: string }) => void;
    mocks.generate.mockReturnValue(new Promise(done => { resolve = done; }));
    const unsubscribe = registry.subscribeLocalBackgroundJobs(vi.fn());
    const response = translateTextSelection(request);
    await vi.waitFor(() => expect(mocks.generate).toHaveBeenCalledOnce());
    expect(registry.getLocalBackgroundJobs()[0]).toMatchObject({ status: 'processing', scope: { kind: 'entry', root: 'library', entry_id: 'paper' } });
    expect(JSON.stringify(registry.getLocalBackgroundJobs())).not.toContain('Private');
    unsubscribe();
    expect(registry.getLocalBackgroundJobs()[0].status).toBe('processing');
    resolve({ text: '  选区译文  ' });
    await expect(response).resolves.toBe('选区译文');
    expect(registry.getLocalBackgroundJobs()[0].status).toBe('succeeded');
    expect(JSON.stringify(registry.getLocalBackgroundJobs())).not.toContain('选区译文');
  });

  it.each(['missing model', 'empty response', 'provider error'])('terminates task on %s and leaves the original retry flow in charge', async scenario => {
    const { translateTextSelection } = await import('./entryTranslation');
    const registry = await import('@/shared/lib/localBackgroundJobs');
    if (scenario === 'missing model') mocks.settings.mockResolvedValue({ translation_profile: null });
    if (scenario === 'empty response') mocks.generate.mockResolvedValue({ text: ' ' });
    if (scenario === 'provider error') mocks.generate.mockRejectedValue(new Error('HTTP 403 secret response sk-secret'));
    await expect(translateTextSelection(request)).rejects.toThrow();
    expect(registry.getLocalBackgroundJobs()).toHaveLength(1);
    expect(registry.getLocalBackgroundJobs()[0].status).toBe('failed');
    expect(JSON.stringify(registry.getLocalBackgroundJobs())).not.toContain('sk-secret');
  });

  it('does not start a task or model call for an empty selection', async () => {
    const { translateTextSelection } = await import('./entryTranslation');
    const registry = await import('@/shared/lib/localBackgroundJobs');
    await expect(translateTextSelection({ ...request, text: '  ' })).rejects.toThrow('没有可翻译的文字');
    expect(registry.getLocalBackgroundJobs()).toEqual([]);
    expect(mocks.settings).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it.each(['glm-4.7-flash', 'glm-5.3', 'step-3.7-flash', 'future-model'])('does not inject vendor parameters for %s', async model => {
    mocks.settings.mockResolvedValue({ translation_profile: {
      model, base_url: 'https://open.bigmodel.cn/api/paas/v4', api_protocol: 'openai_compatible'
    } });
    mocks.generate.mockResolvedValue({ text: '完整译文', finishReason: 'stop' });
    const { translateTextSelection } = await import('./entryTranslation');
    await expect(translateTextSelection(request)).resolves.toBe('完整译文');
    expect(mocks.generate.mock.calls[0][0].providerOptions).toBeUndefined();
  });

  it.each([
    [{ text: '未完成的译文', finishReason: 'length' }, 'LLM_TRANSLATION_OUTPUT_LIMIT'],
    [{ text: '', reasoningText: 'private reasoning', finishReason: 'stop' }, 'LLM_TRANSLATION_REASONING_ONLY'],
    [{ text: '', finishReason: 'content-filter' }, 'LLM_TRANSLATION_CONTENT_FILTERED']
  ])('does not accept an incomplete model answer', async (response, error) => {
    mocks.generate.mockResolvedValue(response);
    const { translateTextSelection } = await import('./entryTranslation');
    await expect(translateTextSelection(request)).rejects.toThrow(error);
    expect(mocks.log).toHaveBeenCalledWith(expect.any(Object), 'selection', expect.any(Error), expect.objectContaining({ input_chars: request.text.length }));
    const registry = await import('@/shared/lib/localBackgroundJobs');
    expect(registry.getLocalBackgroundJobs()[0].status).toBe('failed');
    expect(JSON.stringify(registry.getLocalBackgroundJobs())).not.toContain('private reasoning');
  });
  it('ignores a selection containing only spaces and symbols', async () => {
    const { translateTextSelection } = await import('./entryTranslation');
    await expect(translateTextSelection({ ...request, text: '  · ★ ，  ' })).rejects.toThrow('没有可翻译的文字');
    expect(mocks.service).not.toHaveBeenCalled();
    expect(mocks.settings).not.toHaveBeenCalled();
  });
});

it('routes a selection to its independent model without calling the configured service', async () => {
  mocks.routing.mockResolvedValue({ ...DEFAULT_TRANSLATION_ROUTING, selection: { kind: 'profile', profile_id: 'precise' } });
  mocks.settings.mockResolvedValue({ translation_profile: { model: 'default' }, profiles: [{ id: 'precise', model: 'precise', max_context_length: 8192 }] });
  mocks.generate.mockResolvedValue({ text: '独立译文' });
  const { translateTextSelection } = await import('./entryTranslation');
  await expect(translateTextSelection(request)).resolves.toBe('独立译文');
  expect(mocks.createModel).toHaveBeenCalledWith(expect.objectContaining({ id: 'precise', model: 'precise' }));
  expect(mocks.service).not.toHaveBeenCalled();
});
it('allows known words to bypass the local dictionary and use the unified default model', async () => {
  mocks.routing.mockResolvedValue({ ...DEFAULT_TRANSLATION_ROUTING, local_dictionary_first: false, word: { kind: 'default_model' } });
  mocks.generate.mockResolvedValue({ text: '模型释义' });
  const { translateTextSelection } = await import('./entryTranslation');
  await expect(translateTextSelection({ ...request, text: 'embedding' })).resolves.toBe('模型释义');
  expect(mocks.service).not.toHaveBeenCalled();
  expect(mocks.generate).toHaveBeenCalledOnce();
});
it('does not replace a deleted independent model with the default model or service', async () => {
  mocks.routing.mockResolvedValue({ ...DEFAULT_TRANSLATION_ROUTING, selection: { kind: 'profile', profile_id: 'deleted' } });
  mocks.settings.mockResolvedValue({ translation_profile: { model: 'default' }, profiles: [] });
  const { translateTextSelection } = await import('./entryTranslation');
  await expect(translateTextSelection(request)).rejects.toThrow('已删除');
  expect(mocks.service).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
});

it('uses the default dedicated service for a following selection without loading any LLM', async () => {
  mocks.routing.mockResolvedValue({ ...DEFAULT_TRANSLATION_ROUTING, default_source: { kind: 'service', provider: 'niutrans' }, selection: { kind: 'default_model' } });
  mocks.service.mockResolvedValue('默认服务译文');
  const { translateTextSelection } = await import('./entryTranslation');
  await expect(translateTextSelection(request)).resolves.toBe('默认服务译文');
  expect(mocks.service).toHaveBeenCalledWith(request.text, 'niutrans');
  expect(mocks.settings).not.toHaveBeenCalled();
  expect(mocks.generate).not.toHaveBeenCalled();
});

it.each([['Paper\r\nwrapped\n text', 'Paper wrapped text'], ['中文\n段落', '中文段落'], ['inter\u00ad\noperability', 'interoperability']])('cleans PDF line wraps before calling a service: %s', async (text, normalized) => {
  mocks.routing.mockResolvedValue({ ...DEFAULT_TRANSLATION_ROUTING, selection: { kind: 'service', provider: 'niutrans' }, word: { kind: 'service', provider: 'niutrans' }, local_dictionary_first: false });
  mocks.service.mockResolvedValue('译文');
  const { translateTextSelection } = await import('./entryTranslation');
  await translateTextSelection({ ...request, text });
  expect(mocks.service).toHaveBeenCalledWith(normalized, 'niutrans');
});

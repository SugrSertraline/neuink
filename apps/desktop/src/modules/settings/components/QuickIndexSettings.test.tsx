// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WorkspaceIndexContext } from '@/modules/search/hooks/useSearchIndexStatus';
import { buildSearchIndexes } from '@/modules/search/indexJobs';
import type { SearchIndexStatus } from '@/shared/ipc/workspaceApi';
import { QuickIndexSettings } from './QuickIndexSettings';

const api = vi.hoisted(() => ({
  getTextModelSettings: vi.fn(), listRecommendedTextModels: vi.fn(), installRecommendedTextModel: vi.fn(),
  saveTextModelSettings: vi.fn(), getSearchIndexStatus: vi.fn(), getVisualIndexStatus: vi.fn(),
  listRecommendedVisualModels: vi.fn(), installVisualRuntime: vi.fn(), downloadVisualWeights: vi.fn(),
  getVisualEmbeddingSettings: vi.fn(), getVisualRuntimeState: vi.fn(), getRerankSettings: vi.fn(),
  runRetrievalSelfCheck: vi.fn(), rebuildSearchIndex: vi.fn(), prepareVisualSearchIndex: vi.fn()
}));
vi.mock('@/shared/ipc/workspaceApi', () => api);

const current = { available: true, provider: 'local_onnx', model_dir: null, timeout_ms: 42800, loaded_model_name: 'Local' };
const recommended = {
  installed: false, model: { id: 'multilingual-e5-small-qs', onnx_megabytes: 118, directly_installable: true }
};
const pending = { semantic_status: 'needs_build', semantic_document_count: 8, document_count: 9 } as SearchIndexStatus;
const ready = { ...pending, semantic_status: 'ready_disk' } as SearchIndexStatus;
const onConfigure = vi.fn();
function mount(root: string, status = pending) {
  return render(<WorkspaceIndexContext.Provider value={{ root, status, build: null, error: null }}>
    <QuickIndexSettings root={root} onConfigure={onConfigure} />
  </WorkspaceIndexContext.Provider>);
}

afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  api.getTextModelSettings.mockResolvedValue(current);
  api.getVisualEmbeddingSettings.mockResolvedValue({ provider: 'qwen_local', startup: 'on_demand' });
  api.getVisualIndexStatus.mockResolvedValue({ built: false });
  api.getVisualRuntimeState.mockResolvedValue(null);
  api.listRecommendedVisualModels.mockResolvedValue([]);
  api.getRerankSettings.mockResolvedValue({ mode: 'off' });
  api.listRecommendedTextModels.mockResolvedValue([recommended]);
  api.rebuildSearchIndex.mockResolvedValue({ status: ready, rebuilt_vector_count: 8 });
  api.saveTextModelSettings.mockResolvedValue(current);
});

it('uses the current library status and opens optional settings without installing or probing', async () => {
  mount('quick-ready', ready);
  await screen.findByText('已就绪 · 8 条');
  expect(api.getSearchIndexStatus).not.toHaveBeenCalled();
  expect(api.listRecommendedTextModels).not.toHaveBeenCalled();
  expect(api.runRetrievalSelfCheck).not.toHaveBeenCalled();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button', { name: '构建文本索引' })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: '设置图像模型' }));
  expect(onConfigure).toHaveBeenCalledWith('index-visual');
  fireEvent.click(screen.getByRole('button', { name: '设置结果重排' }));
  expect(onConfigure).toHaveBeenCalledWith('index-rerank');
  expect(api.rebuildSearchIndex).not.toHaveBeenCalled();
  expect(api.prepareVisualSearchIndex).not.toHaveBeenCalled();
});

it('holds the shared job lock from the first download until indexing completes', async () => {
  api.getTextModelSettings.mockResolvedValue({ ...current, available: false });
  let done!: () => void;
  api.installRecommendedTextModel.mockImplementation(() => new Promise(resolve => {
    done = () => resolve({ installed: true, installed_dir: 'D:/models/e5' });
  }));
  mount('quick-download');
  const button = await screen.findByRole('button', { name: '下载并构建' });
  expect(screen.getByText(/118 MB/)).toBeDefined();
  expect(api.installRecommendedTextModel).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(await buildSearchIndexes('quick-download', { text: true, visual: false })).toBeNull();
  expect(api.rebuildSearchIndex).not.toHaveBeenCalled();
  await act(async () => done());
  await waitFor(() => expect(api.rebuildSearchIndex).toHaveBeenCalledTimes(1));
  expect(api.installRecommendedTextModel).toHaveBeenCalledOnce();
  expect(api.saveTextModelSettings).toHaveBeenCalledWith(expect.objectContaining({
    model_dir: 'D:/models/e5', provider: 'local_onnx', timeout_ms: 42800
  }));
  expect(api.prepareVisualSearchIndex).not.toHaveBeenCalled();
});

it('respects an existing remote model and discloses data transfer before the build', async () => {
  api.getTextModelSettings.mockResolvedValue({ ...current, provider: 'api', model: 'existing-model' });
  mount('quick-remote');
  await screen.findByText(/existing-model.*可能产生费用/);
  expect(api.rebuildSearchIndex).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '构建文本索引' }));
  await waitFor(() => expect(api.rebuildSearchIndex).toHaveBeenCalledWith('quick-remote'));
  expect(api.saveTextModelSettings).not.toHaveBeenCalled();
  expect(api.installRecommendedTextModel).not.toHaveBeenCalled();
});

it('leaves a broken custom directory untouched', async () => {
  api.getTextModelSettings.mockResolvedValue({ ...current, model_dir: 'custom', available: false });
  mount('quick-custom');
  fireEvent.click(await screen.findByRole('button', { name: '检查文本模型' }));
  expect(onConfigure).toHaveBeenCalledWith('index-text');
  expect(api.listRecommendedTextModels).not.toHaveBeenCalled();
  expect(api.saveTextModelSettings).not.toHaveBeenCalled();
});

it('does not overwrite a provider selected during download', async () => {
  api.getTextModelSettings.mockResolvedValueOnce({ ...current, available: false })
    .mockResolvedValue({ ...current, provider: 'api' });
  api.installRecommendedTextModel.mockResolvedValue({ installed_dir: 'e5' });
  mount('quick-changed');
  fireEvent.click(await screen.findByRole('button', { name: '下载并构建' }));
  await screen.findByText(/文本模型已更改/);
  expect(api.saveTextModelSettings).not.toHaveBeenCalled();
  expect(api.rebuildSearchIndex).not.toHaveBeenCalled();
});

it('reuses a downloaded model and lets the user retry a failed save before the first build', async () => {
  api.getTextModelSettings.mockResolvedValue({ ...current, available: false });
  api.listRecommendedTextModels.mockResolvedValue([{ ...recommended, installed: true, installed_dir: 'e5' }]);
  api.saveTextModelSettings.mockRejectedValueOnce(new Error('保存中断'));
  mount('quick-retry');
  fireEvent.click(await screen.findByText('启用并构建'));
  await screen.findByText('保存中断');
  expect(api.rebuildSearchIndex).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('启用并构建'));
  await waitFor(() => expect(api.rebuildSearchIndex).toHaveBeenCalledOnce());
  expect(api.installRecommendedTextModel).not.toHaveBeenCalled();
});

it('keeps an empty library free of build prompts and runs diagnostics only on request', async () => {
  api.runRetrievalSelfCheck.mockResolvedValue([{ name: 'library', ok: true, ms: 9, detail: '已打开' }]);
  mount('quick-empty', { ...pending, semantic_document_count: 0, document_count: 0 });
  expect(await screen.findByText('暂无内容')).toBeTruthy();
  expect(screen.queryByText('构建文本索引')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '一键自检' }));
  await screen.findByText('已打开');
  expect(api.runRetrievalSelfCheck).toHaveBeenCalledOnce();
});

it('builds only the optional visual index on explicit request', async () => {
  api.listRecommendedVisualModels.mockResolvedValue([{ current_default: true, id: 'local-image' }]);
  api.getVisualRuntimeState.mockResolvedValue({ model_present: true, dependencies_installed: true });
  api.prepareVisualSearchIndex.mockResolvedValue({ document_count: 4 });
  mount('quick-visual', ready);
  fireEvent.click(await screen.findByText('构建图像索引'));
  await waitFor(() => expect(api.prepareVisualSearchIndex).toHaveBeenCalledOnce());
  expect(api.rebuildSearchIndex).not.toHaveBeenCalled();
});

it('discloses the local image model size and installs only after an explicit request', async () => {
  api.listRecommendedVisualModels.mockResolvedValue([{ current_default: true, id: 'local-image', weights_megabytes: 4255 }]);
  api.installVisualRuntime.mockResolvedValue({ dependencies_installed: true, model_present: true });
  api.prepareVisualSearchIndex.mockResolvedValue({ document_count: 2 });
  mount('quick-install-visual', ready);
  await screen.findByText(/4\.3 GB/);
  expect(api.installVisualRuntime).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('安装并构建'));
  await waitFor(() => expect(api.prepareVisualSearchIndex).toHaveBeenCalledOnce());
  expect(api.installVisualRuntime).toHaveBeenCalledWith('local-image');
  expect(api.rebuildSearchIndex).not.toHaveBeenCalled();
});

it('does not start a remote build if the image provider changed while installing', async () => {
  api.getVisualEmbeddingSettings.mockResolvedValueOnce({ provider: 'qwen_local', startup: 'on_demand' })
    .mockResolvedValue({ provider: 'qwen_api', endpoint: 'https://example.invalid', has_api_key: true });
  api.listRecommendedVisualModels.mockResolvedValue([{ current_default: true, id: 'local-image', weights_megabytes: 4255 }]);
  api.getVisualRuntimeState.mockResolvedValue({ dependencies_installed: true, model_present: false });
  api.downloadVisualWeights.mockResolvedValue({ dependencies_installed: true, model_present: true });
  mount('quick-visual-switch', ready);
  fireEvent.click(await screen.findByText('安装并构建'));
  await screen.findByText(/图像服务已更改/);
  expect(api.downloadVisualWeights).toHaveBeenCalledOnce();
  expect(api.installVisualRuntime).not.toHaveBeenCalled();
  expect(api.prepareVisualSearchIndex).not.toHaveBeenCalled();
});

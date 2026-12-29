// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastContext } from '@/shared/hooks/useToast';

import { SearchPanel } from './SearchPanel';
import { SearchDialog } from './SearchDialog';

const mocks = vi.hoisted(() => ({
  rebuildSearchIndex: vi.fn(),
  getVisualIndexStatus: vi.fn(),
  prepareVisualSearchIndex: vi.fn(),
  searchIndexStatus: {
    scope: 'global' as const,
    semantic_status: 'needs_build' as const,
    document_count: 10,
    semantic_document_count: 10,
    records_fingerprint: 'fingerprint',
    keyword_memory_cache_ready: false,
    semantic_memory_cache_ready: false,
    semantic_disk_cache_ready: false,
    semantic_disk_cache_path: 'semantic.vectors.json',
    semantic_disk_cache_record_count: null as number | null,
    semantic_disk_cache_modified_at_ms: null as number | null,
    message: '待构建向量 · 10'
  }
}));

vi.mock('@/shared/ipc/workspaceApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/ipc/workspaceApi')>()),
  rebuildSearchIndex: mocks.rebuildSearchIndex,
  getVisualIndexStatus: mocks.getVisualIndexStatus,
  prepareVisualSearchIndex: mocks.prepareVisualSearchIndex
}));

vi.mock('../hooks/useEmbeddingStatus', () => ({
  useEmbeddingStatus: () => ({
    embeddingError: null,
    embeddingStatus: {
      available: true,
      provider: 'test'
    }
  })
}));

vi.mock('../hooks/useGlobalSearch', () => ({
  useGlobalSearch: () => ({
    busy: false,
    error: null,
    results: null
  })
}));

vi.mock('../hooks/useSearchIndexStatus', () => ({
  useSearchIndexStatus: () => ({
    searchIndexError: null,
    searchIndexStatus: mocks.searchIndexStatus
  })
}));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  HTMLElement.prototype.scrollIntoView = vi.fn();
  mocks.searchIndexStatus = {
    scope: 'global',
    semantic_status: 'needs_build',
    document_count: 10,
    semantic_document_count: 10,
    records_fingerprint: 'fingerprint',
    keyword_memory_cache_ready: false,
    semantic_memory_cache_ready: false,
    semantic_disk_cache_ready: false,
    semantic_disk_cache_path: 'semantic.vectors.json',
    semantic_disk_cache_record_count: null,
    semantic_disk_cache_modified_at_ms: null,
    message: '待构建向量 · 10'
  };
  mocks.rebuildSearchIndex.mockReset();
  mocks.getVisualIndexStatus.mockReset();
  mocks.getVisualIndexStatus.mockResolvedValue({ built: false, snapshot_count: 0, updated_at_ms: null });
  mocks.prepareVisualSearchIndex.mockReset();
  mocks.prepareVisualSearchIndex.mockResolvedValue({ provider: 'qwen_local', model_name: 'model', dimensions: 2048,
    identity: 'identity', namespace: 'namespace', entry_count: 1, asset_count: 2, document_count: 3, embedded_count: 3 });
  mocks.rebuildSearchIndex.mockResolvedValue({
    rebuilt_vector_count: 10,
    status: {
      scope: 'global',
      semantic_status: 'ready_memory',
      document_count: 10,
      semantic_document_count: 10,
      records_fingerprint: 'fingerprint',
      keyword_memory_cache_ready: true,
      semantic_memory_cache_ready: true,
      semantic_disk_cache_ready: true,
      semantic_disk_cache_path: 'semantic.vectors.json',
      semantic_disk_cache_record_count: 10,
      semantic_disk_cache_modified_at_ms: 1,
      message: '向量索引已就绪'
    }
  });
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function manage() {
  await waitFor(() => expect(screen.queryByText('检查中')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: '管理搜索索引' }));
  return within(screen.getByRole('dialog', { name: '搜索索引' }));
}

describe('SearchPanel vector build consent', () => {
  it('does not build on mount and requires the explicit confirmation action', async () => {
    render(
      <ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast') }}>
        <SearchPanel
          root={'D:\\workspace'}
          status="ready"
          onOpenResult={vi.fn()}
        />
      </ToastContext.Provider>
    );

    expect(mocks.rebuildSearchIndex).not.toHaveBeenCalled();

    const dialog = await manage();
    fireEvent.click(dialog.getByRole('checkbox', { name: '视觉索引' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(mocks.rebuildSearchIndex).not.toHaveBeenCalled();

    fireEvent.click(dialog.getByRole('button', { name: '构建文本索引' }));
    await waitFor(() => expect(mocks.rebuildSearchIndex).toHaveBeenCalledTimes(1));
    expect(mocks.rebuildSearchIndex).toHaveBeenCalledWith('D:\\workspace');
  });

  it('builds the visual index only after the explicit confirmation dialog', async () => {
    render(
      <ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast') }}>
        <SearchPanel root={'D:\\workspace'} status="ready" onOpenResult={vi.fn()} />
      </ToastContext.Provider>
    );

    expect(mocks.prepareVisualSearchIndex).not.toHaveBeenCalled();
    const dialog = await manage();
    fireEvent.click(dialog.getByRole('checkbox', { name: '文本索引' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(mocks.prepareVisualSearchIndex).not.toHaveBeenCalled();

    fireEvent.click(dialog.getByRole('button', { name: '构建视觉索引' }));
    expect(mocks.rebuildSearchIndex).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.prepareVisualSearchIndex).toHaveBeenCalledWith('D:\\workspace'));
  });

  it('offers an incremental update when a same-model cache already exists', async () => {
    mocks.searchIndexStatus = {
      ...mocks.searchIndexStatus,
      document_count: 743,
      semantic_document_count: 743,
      semantic_disk_cache_record_count: 699,
      semantic_disk_cache_modified_at_ms: 1,
      message: '待增量更新 · 已缓存 699/743'
    };

    render(
      <ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn(() => 'toast') }}>
        <SearchPanel root={'D:\\workspace'} status="ready" onOpenResult={vi.fn()} />
      </ToastContext.Provider>
    );

    const dialog = await manage();
    fireEvent.click(dialog.getByRole('checkbox', { name: '视觉索引' }));
    expect(dialog.getByText(/743 条，复用已有缓存（699 条）/)).toBeTruthy();
    expect(dialog.getByRole('button', { name: '更新文本索引' })).toBeTruthy();
  });

  it('does not announce a successful build when the index still needs work', async () => {
    const notify = vi.fn(() => 'toast');
    mocks.rebuildSearchIndex.mockResolvedValue({
      rebuilt_vector_count: 743,
      status: {
        ...mocks.searchIndexStatus,
        document_count: 743,
        semantic_document_count: 743,
        semantic_disk_cache_record_count: 699,
        message: '待增量更新 · 已缓存 699/743'
      }
    });

    render(
      <ToastContext.Provider value={{ dismiss: vi.fn(), notify }}>
        <SearchPanel root={'D:\\workspace'} status="ready" onOpenResult={vi.fn()} />
      </ToastContext.Provider>
    );

    const dialog = await manage();
    fireEvent.click(dialog.getByRole('checkbox', { name: '视觉索引' }));
    fireEvent.click(dialog.getByRole('button', { name: '构建文本索引' }));
    await waitFor(() => expect(notify).toHaveBeenCalled());
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({
      tone: 'info',
      title: '资料库在构建期间有新变更'
    }));
  });
});

it('both surfaces share one serial build even after closing the global dialog', async () => {
  const notify = vi.fn(() => 'toast');
  let finish!: () => void;
  mocks.rebuildSearchIndex.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ status: { semantic_status: 'ready_memory' }, rebuilt_vector_count: 10 });
  }));
  const props = { root: 'same', status: 'ready' as const, onOpenResult: vi.fn() };
  const view = (open: boolean) => <ToastContext.Provider value={{ dismiss: vi.fn(), notify }}>
    <SearchPanel {...props} />
    <SearchDialog {...props} open={open} onOpenChange={vi.fn()} />
  </ToastContext.Provider>;
  const ui = render(view(true));
  const dialog = await manage();
  expect(dialog.getByRole('checkbox', { name: '文本索引' }).getAttribute('aria-checked')).toBe('true');
  expect(dialog.getByRole('checkbox', { name: '视觉索引' }).getAttribute('aria-checked')).toBe('true');
  fireEvent.click(dialog.getByRole('button', { name: '依次构建两项' }));
  ui.rerender(view(false));
  expect(screen.getByRole('button', { name: '管理搜索索引' }).hasAttribute('disabled')).toBe(true);
  expect(mocks.prepareVisualSearchIndex).not.toHaveBeenCalled();
  await act(async () => finish());
  await waitFor(() => expect(mocks.prepareVisualSearchIndex).toHaveBeenCalledTimes(1));
  expect(mocks.rebuildSearchIndex).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledOnce();
});

it('keeps a completed visual index untouched and links directly to model settings', async () => {
  mocks.getVisualIndexStatus.mockResolvedValue({ built: true, snapshot_count: 3 });
  const openSetting = vi.fn();
  render(<ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn() }}>
    <SearchPanel root="configured" status="ready" onOpenResult={vi.fn()} onOpenSetting={openSetting} />
  </ToastContext.Provider>);
  const dialog = await manage();
  expect(dialog.getByRole('checkbox', { name: '视觉索引' }).getAttribute('aria-checked')).toBe('false');
  fireEvent.click(dialog.getByRole('button', { name: '配置文本嵌入模型' }));
  expect(openSetting).toHaveBeenCalledWith('tools-model-access');
  expect(mocks.prepareVisualSearchIndex).not.toHaveBeenCalled();
  expect(mocks.rebuildSearchIndex).not.toHaveBeenCalled();
});

it('shows actual backend progress without enabling another request', () => {
  render(<ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn() }}>
    <SearchPanel root="progress" status="ready" onOpenResult={vi.fn()} buildStatus={{
      completed: 40, total: 100, error: null, message: '正在构建全局向量索引', phase: 'embedding',
      root: 'progress', scope: 'global', started_at_ms: 1, state: 'running', updated_at_ms: 2
    }} />
  </ToastContext.Provider>);
  expect(screen.getByText(/正在构建文本索引 40%/)).toBeTruthy();
  expect(screen.getByRole('button', { name: '管理搜索索引' }).hasAttribute('disabled')).toBe(true);
});

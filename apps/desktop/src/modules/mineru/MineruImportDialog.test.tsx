// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MineruSnapshot } from '@/shared/ipc/mineruApi';
import { PdfDuplicateReviewContext } from '@/shared/lib/pdfDuplicate';
import { checkPdfDuplicate, copySourceToLocal } from '@/shared/ipc/workspaceApi';
import { MineruImportDialog } from './MineruImportDialog';

const api = vi.hoisted(() => ({
  getMineruSettings: vi.fn(), saveMineruSettings: vi.fn(), discoverMineru: vi.fn(), cancelMineruSearch: vi.fn(),
  scanMineru: vi.fn(), importMineruItem: vi.fn(), onMineruSettingsChanged: vi.fn(() => () => undefined),
}));
const pick = vi.hoisted(() => vi.fn());
const fileManager = vi.hoisted(() => ({ openPathInFileManager: vi.fn() }));
vi.mock('@/shared/ipc/mineruApi', () => api);
vi.mock('@/shared/ipc/workspaceApi', async importOriginal => ({ ...(await importOriginal<typeof import('@/shared/ipc/workspaceApi')>()), checkPdfDuplicate: vi.fn(), copySourceToLocal: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: pick }));
vi.mock('@/shared/ipc/assistantApi', () => fileManager);

const snapshot: MineruSnapshot = {
  snapshot_id: 'snapshot', source_directory: 'C:\\Results', truncated: false,
  items: [
    { id: 'first', path: 'C:\\Results\\first', title: 'First paper', kind: 'directory', has_pdf: true },
    { id: 'second', path: 'C:\\Results\\second.zip', title: 'Second paper', kind: 'zip', has_pdf: true },
    { id: 'missing', path: 'C:\\Results\\missing.rar', title: 'Missing PDF', kind: 'rar', has_pdf: false },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  api.getMineruSettings.mockResolvedValue({ results_directory: 'C:\\Results' });
  api.scanMineru.mockResolvedValue(structuredClone(snapshot));
  api.importMineruItem.mockImplementation(async (_root, _snapshot, id) => ({ status: 'imported', entry_id: `entry-${id}`, title: id }));
  api.cancelMineruSearch.mockResolvedValue(undefined);
  fileManager.openPathInFileManager.mockResolvedValue(undefined);
  vi.mocked(checkPdfDuplicate).mockResolvedValue(null);
  vi.mocked(copySourceToLocal).mockImplementation(async (_root, source) => ({ created: true, entry_id: `local-${source}` }));
});
afterEach(cleanup);

describe('MinerU local import', () => {
  it('makes a cached source selectable and opens the independent paper after explicit import', async () => {
    api.scanMineru.mockResolvedValue({ ...snapshot, existing: { first: 'cached-first' } });
    const open = vi.fn();
    render(<MineruImportDialog root="workspace" onClose={vi.fn()} onOpenEntry={open} />);
    const select = await screen.findByRole('checkbox', { name: '选择 First paper' });
    expect((select as HTMLButtonElement).disabled).toBe(false);
    expect(copySourceToLocal).not.toHaveBeenCalled();
    fireEvent.click(select);
    fireEvent.click(screen.getByRole('button', { name: '导入所选' }));
    await waitFor(() => expect(copySourceToLocal).toHaveBeenCalledWith('workspace', 'cached-first', false));
    expect(api.importMineruItem).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: '打开' }));
    expect(open).toHaveBeenCalledWith('local-cached-first');
  });

  it('keeps a cancelled duplicate selectable and accepts the confirmed hash on retry', async () => {
    const duplicate = { entryId: 'existing', title: 'Original paper', fileName: 'original.pdf', contentHash: 'same-hash', inTrash: false };
    vi.mocked(checkPdfDuplicate).mockResolvedValue(duplicate);
    const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<PdfDuplicateReviewContext.Provider value={confirm}><MineruImportDialog root="workspace" onClose={vi.fn()} /></PdfDuplicateReviewContext.Provider>);
    await screen.findByText('First paper');
    fireEvent.click(screen.getByRole('checkbox', { name: '选择 First paper' }));
    fireEvent.click(screen.getByRole('button', { name: '导入所选' }));
    await screen.findByText('已取消，可重新导入');
    expect(api.importMineruItem).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '导入所选' }));
    await waitFor(() => expect(api.importMineruItem).toHaveBeenCalledWith('workspace', 'snapshot', 'first', 'same-hash'));
    await waitFor(() => expect(copySourceToLocal).toHaveBeenCalledWith('workspace', 'entry-first', true));
  });
  it('reads the configured directory automatically and imports only selected results with PDFs', async () => {
    const refreshed = vi.fn();
    render(<MineruImportDialog root="workspace" onClose={vi.fn()} onImported={refreshed} />);
    await screen.findByText('First paper');
    expect(api.scanMineru).toHaveBeenCalledTimes(1);
    expect(api.importMineruItem).not.toHaveBeenCalled();
    expect((screen.getByRole('checkbox', { name: '选择 Missing PDF' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: '选择 First paper' }));
    fireEvent.click(screen.getByRole('button', { name: '导入所选' }));
    await screen.findByText('本批导入已结束。');
    expect(api.importMineruItem.mock.calls).toEqual([['workspace', 'snapshot', 'first']]);
    expect(copySourceToLocal).toHaveBeenCalledWith('workspace', 'entry-first', false);
    expect(refreshed).toHaveBeenCalledTimes(1);
  });

  it('finds one local source without importing, then loads its list', async () => {
    api.getMineruSettings.mockResolvedValue({ results_directory: null });
    api.discoverMineru.mockResolvedValue([{ results_directory: 'D:\\MinerU', count: 2, truncated: false }]);
    api.saveMineruSettings.mockResolvedValue({ results_directory: 'D:\\MinerU' });
    render(<MineruImportDialog root="workspace" onClose={vi.fn()} />);
    await screen.findByText('First paper');
    expect(api.saveMineruSettings).toHaveBeenCalledWith({ results_directory: 'D:\\MinerU' });
    expect(api.importMineruItem).not.toHaveBeenCalled();
  });

  it('discards a late result list after selecting another directory', async () => {
    let finishOld!: (value: MineruSnapshot) => void;
    api.scanMineru.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }));
    const newer = structuredClone(snapshot);
    newer.snapshot_id = 'new';
    newer.items[0].title = 'New source paper';
    api.scanMineru.mockResolvedValueOnce(newer);
    render(<MineruImportDialog root="workspace" onClose={vi.fn()} />);
    await waitFor(() => expect(api.scanMineru).toHaveBeenCalledTimes(1));
    pick.mockResolvedValue('D:\\Other');
    api.saveMineruSettings.mockResolvedValue({ results_directory: 'D:\\Other' });
    fireEvent.click(screen.getByRole('button', { name: '选择目录' }));
    await screen.findByText('New source paper');
    expect(api.cancelMineruSearch).toHaveBeenCalledWith(api.scanMineru.mock.calls[0][1]);
    await act(async () => { finishOld(structuredClone(snapshot)); });
    expect(screen.queryByText('First paper')).toBeNull();
  });

  it('opens the source folder and hides the Windows extended path prefix', async () => {
    const current = structuredClone(snapshot);
    current.items[0].path = '\\\\?\\C:\\Results\\first';
    api.scanMineru.mockResolvedValueOnce(current);
    render(<MineruImportDialog root="workspace" onClose={vi.fn()} />);
    const openFolder = await screen.findByRole('button', { name: '打开 First paper 的结果目录' });
    expect(openFolder.textContent).toBe('打开目录');
    expect(screen.getByTitle('C:\\Results\\first').className).toContain('truncate');
    fireEvent.click(openFolder);
    await waitFor(() => expect(fileManager.openPathInFileManager).toHaveBeenCalledWith(current.items[0].path));
  });

  it('lets a manual directory choice interrupt an ongoing automatic search', async () => {
    api.getMineruSettings.mockResolvedValue({ results_directory: null });
    let finishSearch!: (value: unknown) => void;
    api.discoverMineru.mockImplementationOnce(() => new Promise(resolve => { finishSearch = resolve; }));
    pick.mockResolvedValue('D:\\Manual');
    api.saveMineruSettings.mockResolvedValue({ results_directory: 'D:\\Manual' });
    render(<MineruImportDialog root="workspace" onClose={vi.fn()} />);
    await screen.findByText(/正在查找常见目录/);
    fireEvent.click(screen.getByRole('button', { name: '选择目录' }));
    await screen.findByDisplayValue('D:\\Manual');
    expect(api.cancelMineruSearch).toHaveBeenCalledWith(api.discoverMineru.mock.calls[0][0]);
    await act(async () => { finishSearch([{ results_directory: 'D:\\Old', count: 1, truncated: false }]); });
    expect(screen.getByDisplayValue('D:\\Manual')).toBeTruthy();
    expect(api.saveMineruSettings).toHaveBeenCalledTimes(1);
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { open } from '@tauri-apps/plugin-dialog';
import { EntryPdfActions } from './EntryPdfActions';
import type { LibraryEntry } from './LibrarySidebar';
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }));
vi.mock('@/shared/hooks/useToast', () => ({ useToast: () => ({ notify: vi.fn() }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
async function manage(name: string) {
  fireEvent.keyDown(screen.getByRole('button', { name: '管理文件' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name }));
}
const entry: LibraryEntry = { id: 'pdf-entry', title: '旧论文', tags: [], tagIds: [], fields: {}, contents: [], pdfFileName: 'old.pdf', status: 'Parsed', progress: 100, createdAt: '', updatedAt: '', parseMessage: null, parseEndpoint: null };

it('requires confirmation for reparsing and preserves retry after failure', async () => {
  const onReparsePdf = vi.fn().mockRejectedValueOnce(new Error('队列不可用')).mockResolvedValueOnce(undefined);
  const view = render(<EntryPdfActions entry={entry} onReparsePdf={onReparsePdf} />);
  await manage('重新解析 PDF');
  expect(onReparsePdf).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole('button', { name: '取消' }));
  await waitFor(() => expect(document.activeElement).toBe(view.getByRole('button', { name: '管理文件' })));
  expect(onReparsePdf).not.toHaveBeenCalled();
  await manage('重新解析 PDF');
  fireEvent.click(view.getByRole('button', { name: '确认重新解析' }));
  await waitFor(() => expect(view.getByRole('alert').textContent).toBe('队列不可用'));
  expect(onReparsePdf).toHaveBeenCalledWith(entry.id);
  fireEvent.click(view.getByRole('button', { name: '确认重新解析' }));
  await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
  expect(onReparsePdf).toHaveBeenCalledTimes(2);
});

it('hides reparse when the entry has no parsed PDF', () => {
  const view = render(<EntryPdfActions entry={{ ...entry, status: 'Parsing' }} onReparsePdf={vi.fn()} />);
  expect(view.queryByRole('button', { name: '重新解析 PDF' })).toBeNull();
  view.rerender(<EntryPdfActions entry={{ ...entry, pdfFileName: null }} onReparsePdf={vi.fn()} />);
  expect(view.queryByRole('button', { name: '重新解析 PDF' })).toBeNull();
});

it('creates a version for an existing PDF instead of attaching over the original', async () => {
  vi.mocked(open).mockResolvedValue('C:/papers/new.pdf');
  const onCreatePdfVersion = vi.fn(), onAttachPdf = vi.fn();
  render(<EntryPdfActions entry={entry} onCreatePdfVersion={onCreatePdfVersion} onAttachPdf={onAttachPdf} />);
  await manage('用新版 PDF 新建条目');
  await waitFor(() => expect(onCreatePdfVersion).toHaveBeenCalledWith(entry.id, 'C:/papers/new.pdf'));
  expect(onAttachPdf).not.toHaveBeenCalled(); expect(entry.pdfFileName).toBe('old.pdf');
});
it('cancels without writing, then uploads to an entry without a PDF', async () => {
  vi.mocked(open).mockResolvedValueOnce(null).mockResolvedValueOnce('C:/papers/first.pdf');
  const onAttachPdf = vi.fn(); const view = render(<EntryPdfActions entry={{ ...entry, pdfFileName: null }} onAttachPdf={onAttachPdf} />);
  const button = view.getByRole('button', { name: '上传 PDF' }) as HTMLButtonElement;
  fireEvent.click(button); await waitFor(() => expect(button.disabled).toBe(false)); expect(onAttachPdf).not.toHaveBeenCalled();
  fireEvent.click(button); await waitFor(() => expect(onAttachPdf).toHaveBeenCalledWith(entry.id, 'C:/papers/first.pdf'));
});
it('shows a picker failure and allows retry', async () => {
  vi.mocked(open).mockRejectedValueOnce(new Error('文件选择失败')).mockResolvedValueOnce('C:/result.zip');
  const onImportMineruClientResult = vi.fn(); const view = render(<EntryPdfActions entry={entry} onImportMineruClientResult={onImportMineruClientResult} />);
  await manage('导入已有解析结果');
  fireEvent.click(view.getByRole('button', { name: '选择 ZIP / RAR' }));
  await waitFor(() => expect(view.getByRole('alert').textContent).toContain('文件选择失败'));
  fireEvent.click(view.getByRole('button', { name: '选择 ZIP / RAR' }));
  const confirm = await view.findByRole('button', { name: '确认覆盖并导入' });
  expect(onImportMineruClientResult).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() => expect(onImportMineruClientResult).toHaveBeenCalledWith(entry.id, 'C:/result.zip'));
});

it('imports the first result directly and lets the user reselect a bad file', async () => {
  vi.mocked(open).mockResolvedValueOnce('C:/wrong.zip').mockResolvedValueOnce('C:/correct');
  const onImportMineruClientResult = vi.fn().mockRejectedValueOnce(new Error('不匹配')).mockResolvedValueOnce(undefined);
  const view = render(<EntryPdfActions entry={{ ...entry, status: 'Not started' }} onImportMineruClientResult={onImportMineruClientResult} />);
  await manage('导入已有解析结果');
  fireEvent.click(view.getByRole('button', { name: '选择 ZIP / RAR' }));
  expect((await view.findByRole('alert')).textContent).toContain('不匹配');
  fireEvent.click(view.getByRole('button', { name: '重选' }));
  fireEvent.click(view.getByRole('button', { name: '选择文件夹' }));
  await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
  expect(onImportMineruClientResult.mock.calls).toEqual([[entry.id, 'C:/wrong.zip'], [entry.id, 'C:/correct']]);
});

it('requires confirmation when a result arrived while choosing a file', async () => {
  let finish!: (file: string) => void;
  vi.mocked(open).mockReturnValueOnce(new Promise<string>(resolve => { finish = resolve; }));
  const onImportMineruClientResult = vi.fn();
  const view = render(<EntryPdfActions entry={{ ...entry, status: 'Not started' }} onImportMineruClientResult={onImportMineruClientResult} />);
  await manage('导入已有解析结果');
  fireEvent.click(view.getByRole('button', { name: '选择 ZIP / RAR' }));
  view.rerender(<EntryPdfActions entry={entry} onImportMineruClientResult={onImportMineruClientResult} />);
  finish('C:/result.zip');
  await view.findByRole('button', { name: '确认覆盖并导入' });
  expect(onImportMineruClientResult).not.toHaveBeenCalled();
});

it('fetches only missing PDFs, prevents duplicate actions, and keeps failure retryable', async () => {
  let reject!: (reason: Error) => void;
  const pending = new Promise<void>((_resolve, fail) => { reject = fail; });
  const onFetchPdf = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(undefined);
  const view = render(<EntryPdfActions entry={{ ...entry, pdfFileName: null }} onFetchPdf={onFetchPdf} onAttachPdf={vi.fn()} />);
  fireEvent.click(view.getByRole('button', { name: '获取 PDF' }));
  expect(onFetchPdf).toHaveBeenCalledWith(entry.id);
  expect((view.getByRole('button', { name: '上传 PDF' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(view.getByRole('button', { name: '正在获取 PDF…' }));
  expect(onFetchPdf).toHaveBeenCalledTimes(1);
  expect(view.getByRole('status').textContent).toContain('可切换页面');
  reject(new Error('暂时没有可下载的 PDF'));
  await waitFor(() => expect(view.getByRole('alert').textContent).toContain('暂时没有'));
  fireEvent.click(view.getByRole('button', { name: '获取 PDF' }));
  await waitFor(() => expect(view.queryByRole('status')).toBeNull());
  expect(onFetchPdf).toHaveBeenCalledTimes(2);
  view.rerender(<EntryPdfActions entry={entry} onFetchPdf={onFetchPdf} />);
  expect(view.queryByRole('button', { name: '获取 PDF' })).toBeNull();
});

const replaceableEntry: LibraryEntry = { ...entry, pdfContentHash: 'hash-old' };

it('shows a confirmation dialog for the chosen replacement and cancelling writes nothing', async () => {
  vi.mocked(open).mockResolvedValue('C:/papers/revised.pdf');
  const onReplaceReadingPdf = vi.fn().mockResolvedValue(undefined);
  const view = render(<EntryPdfActions entry={replaceableEntry} onReplaceReadingPdf={onReplaceReadingPdf} />);
  await manage('替换阅读 PDF');
  const dialog = await waitFor(() => view.getByRole('dialog'));
  expect(dialog.textContent).toContain('revised.pdf');
  expect(dialog.textContent).toContain('将替换当前阅读原件，保留 MinerU 解析、笔记和阅读进度');
  expect(onReplaceReadingPdf).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole('button', { name: '取消' }));
  await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
  expect(onReplaceReadingPdf).not.toHaveBeenCalled();
});

it('replaces the reading PDF only after confirmation', async () => {
  vi.mocked(open).mockResolvedValue('C:/papers/revised.pdf');
  const onReplaceReadingPdf = vi.fn().mockResolvedValue(undefined);
  const view = render(<EntryPdfActions entry={replaceableEntry} onReplaceReadingPdf={onReplaceReadingPdf} />);
  await manage('替换阅读 PDF');
  await waitFor(() => view.getByRole('dialog'));
  expect(onReplaceReadingPdf).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole('button', { name: '确认替换' }));
  await waitFor(() => expect(onReplaceReadingPdf).toHaveBeenCalledWith(replaceableEntry.id, 'C:/papers/revised.pdf'));
  await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
  expect(onReplaceReadingPdf).toHaveBeenCalledTimes(1);
});

it('keeps the selected file and shows the error when replacement fails, so the user can retry', async () => {
  vi.mocked(open).mockResolvedValue('C:/papers/revised.pdf');
  const onReplaceReadingPdf = vi.fn()
    .mockRejectedValueOnce(new Error('原始 PDF 未通过校验：页数不一致'))
    .mockResolvedValueOnce(undefined);
  const view = render(<EntryPdfActions entry={replaceableEntry} onReplaceReadingPdf={onReplaceReadingPdf} />);
  await manage('替换阅读 PDF');
  await waitFor(() => view.getByRole('dialog'));
  fireEvent.click(view.getByRole('button', { name: '确认替换' }));
  await waitFor(() => expect(view.getByRole('alert').textContent).toContain('页数不一致'));
  expect(view.getByRole('dialog').textContent).toContain('revised.pdf');
  fireEvent.click(view.getByRole('button', { name: '确认替换' }));
  await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
  expect(onReplaceReadingPdf).toHaveBeenCalledTimes(2);
  expect(onReplaceReadingPdf).toHaveBeenLastCalledWith(replaceableEntry.id, 'C:/papers/revised.pdf');
});

it('omits the menu when replacement is not available', () => {
  const view = render(<EntryPdfActions entry={{ ...replaceableEntry, status: 'Parsing' }} onReplaceReadingPdf={vi.fn()} />);
  expect(view.queryByRole('button', { name: '管理文件' })).toBeNull();
});

it('imports a directory from the same menu, preserving the previous analysis on cancel', async () => {
  vi.mocked(open).mockResolvedValue('C:/results/paper');
  const onImportMineruClientResult = vi.fn();
  const view = render(<EntryPdfActions entry={entry} onImportMineruClientResult={onImportMineruClientResult} />);
  await manage('导入已有解析结果');
  fireEvent.click(view.getByRole('button', { name: '选择文件夹' }));
  await view.findByRole('button', { name: '确认覆盖并导入' });
  expect(open).toHaveBeenCalledWith({ multiple: false, directory: true });
  fireEvent.click(view.getByRole('button', { name: '取消' }));
  expect(onImportMineruClientResult).not.toHaveBeenCalled();
});

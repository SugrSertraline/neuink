// @vitest-environment jsdom
import type { ComponentProps } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { readStoredReaderPreferences } from '@/shared/lib/readerPreferences';
import { MineruPdfReader } from './MineruPdfReader';

vi.mock('@/shared/hooks/useToast', () => ({ useToast: () => ({ dismiss: vi.fn(), notify: vi.fn() }) }));
vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {} }));
vi.mock('./pdf-reader/usePdfBytes', () => ({ usePdfBytes: (path: string | null) => ({ status: path ? 'loading' : 'idle' }) }));
vi.mock('./pdf-reader/usePdfDocument', () => ({ usePdfDocument: () => ({ status: 'idle' }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('keeps the PDF heading and controls through metadata, retry and PDF byte loading', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  const read = vi.fn().mockRejectedValueOnce(new Error('暂时无法读取条目'))
    .mockResolvedValueOnce({ pdf_path: 'fixture.pdf', segments: [], segment_notes: [], annotations: [] });
  const props = {
    entry: { id: 'paper', title: '测试论文', status: 'Parsed', pdfFileName: 'fixture.pdf', tags: [], contents: [] },
    workspaceRoot: null, editorScopeKey: 'pdf:paper', reloadKey: 0, recordReloadKey: 0,
    readerPreferences: readStoredReaderPreferences(), sharedSegmentNoteDrafts: {}, sourceBacklinksBySegmentUid: {},
    onReadPdfReader: read, onReaderPreferencesChange: vi.fn(), onSharedSegmentNoteDraftChange: vi.fn(),
  } as unknown as ComponentProps<typeof MineruPdfReader>;
  const ui = render(<TooltipProvider><MineruPdfReader {...props} /></TooltipProvider>);
  const header = ui.getByText('测试论文');
  const page = ui.getByLabelText('当前页码') as HTMLInputElement;
  const openFile = ui.getByLabelText('使用系统打开原 PDF');
  expect(openFile.matches(':disabled')).toBe(true);
  expect(ui.getByText('正在打开条目…')).toBeTruthy();
  expect(ui.queryByText('0 个区域')).toBeNull();
  expect(page.value).toBe('');
  expect(page.matches(':disabled')).toBe(true);
  expect(await ui.findByText('暂时无法读取条目')).toBeTruthy();
  expect(ui.getByText('测试论文')).toBe(header);
  fireEvent.click(ui.getByRole('button', { name: '重新加载' }));
  const loading = ui.getByText('正在打开条目…');
  await act(async () => {});
  expect(read).toHaveBeenCalledTimes(2);
  expect(ui.getByText('0 个区域')).toBeTruthy();
  expect(ui.getByText('正在打开条目…')).toBe(loading);
  expect(ui.getByLabelText('使用系统打开原 PDF').matches(':disabled')).toBe(false);
  expect(page.matches(':disabled')).toBe(true);
  expect(ui.getByText('测试论文')).toBe(header);
  expect(ui.getByLabelText('当前页码')).toBe(page);
});

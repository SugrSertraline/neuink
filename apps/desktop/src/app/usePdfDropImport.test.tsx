// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { registerNoteImageDrop } from '@/shared/lib/noteImageDrop';
import { droppedPdfFiles, usePdfDropImport } from './usePdfDropImport';
import { DuplicatePdfError, PdfDuplicateCancelledError } from '@/shared/lib/pdfDuplicate';

type DropPayload =
  | { type: 'enter' | 'over' | 'leave'; paths?: string[]; position: { x: number; y: number } }
  | { type: 'drop'; position: { x: number; y: number }; paths: string[] };

const mock = vi.hoisted(() => ({
  listener: null as null | ((event: { payload: DropPayload }) => void),
  unlisten: vi.fn(),
  isTauri: vi.fn(() => true)
}));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: mock.isTauri }));
vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: async (listener: typeof mock.listener) => {
      mock.listener = listener;
      return mock.unlisten;
    }
  })
}));

function emit(payload: DropPayload) {
  mock.listener?.({ payload });
}

function options(createEntry = vi.fn(async () => ({ createdWithPdf: true, entryId: 'entry', parseSubmissionFailed: false }))) {
  return {
    workspaceRoot: 'C:\\library', workspaceReady: true, parserEndpoint: 'https://parser.example', parserApiKey: 'test-key',
    createEntry, onMineruSourceDrop: vi.fn(), notify: vi.fn(() => 'pending'), dismiss: vi.fn()
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mock.listener = null;
  mock.isTauri.mockReturnValue(true);
});
afterEach(cleanup);

it('derives one entry title per PDF and skips unsupported or repeated paths', () => {
  expect(droppedPdfFiles(['C:\\papers\\First.PDF', '/papers/second study.pdf', 'C:\\papers\\FIRST.pdf', '/papers/image.png', '/papers/.pdf']))
    .toEqual({
      files: [
        { path: 'C:\\papers\\First.PDF', title: 'First' },
        { path: '/papers/second study.pdf', title: 'second study' }
      ],
      skipped: 3
    });
});

it('imports dropped PDFs sequentially and reports partial failure', async () => {
  let releaseFirst: (() => void) | undefined;
  const first = new Promise<void>((resolve) => { releaseFirst = resolve; });
  const createEntry = vi.fn()
    .mockImplementationOnce(async () => { await first; return { createdWithPdf: true, entryId: 'one' }; })
    .mockRejectedValueOnce(new Error('unreadable'))
    .mockResolvedValueOnce({ createdWithPdf: true, entryId: 'three' });
  const configured = options(createEntry);
  const view = renderHook(() => usePdfDropImport(configured));
  await act(async () => {});
  act(() => emit({ type: 'enter', position: { x: 10, y: 10 } }));
  expect(view.result.current.dragActive).toBe(true);
  act(() => emit({ type: 'drop', position: { x: 10, y: 10 }, paths: ['a.pdf', 'b.PDF', 'c.pdf', 'note.txt'] }));
  expect(view.result.current.dragActive).toBe(false);
  expect(createEntry).toHaveBeenCalledTimes(1);
  expect(view.result.current.progress).toEqual({ completed: 0, total: 3, root: 'C:\\library', id: expect.any(String), startedAt: expect.any(Number) });
  await act(async () => { releaseFirst?.(); });
  await waitFor(() => expect(createEntry).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(view.result.current.progress).toBeNull());
  expect(createEntry.mock.calls.map(([request]) => request.title)).toEqual(['a', 'b', 'c']);
  expect(configured.dismiss).toHaveBeenCalledWith('pending');
  expect(configured.notify).toHaveBeenLastCalledWith(expect.objectContaining({
    title: 'PDF 导入部分失败',
    description: expect.stringContaining('成功 2 个；失败 1 个：b')
  }));
  view.unmount();
  await act(async () => {});
  expect(mock.unlisten).toHaveBeenCalledOnce();
});

it('skips equal-content PDFs in a drop batch and names the existing entry', async () => {
  const createEntry = vi.fn()
    .mockResolvedValueOnce({ createdWithPdf: true, entryId: 'existing' })
    .mockRejectedValueOnce(new DuplicatePdfError({ entryId: 'existing', title: '已有论文', fileName: 'paper.pdf', contentHash: 'hash', inTrash: false }));
  const configured = options(createEntry);
  const view = renderHook(() => usePdfDropImport(configured));
  await act(async () => {});
  act(() => emit({ type: 'drop', position: { x: 10, y: 10 }, paths: ['first.pdf', 'renamed.pdf'] }));
  await waitFor(() => expect(view.result.current.progress).toBeNull());
  expect(createEntry).toHaveBeenCalledTimes(2);
  expect(configured.notify).toHaveBeenLastCalledWith(expect.objectContaining({
    title: '发现本地已有 PDF',
    description: expect.stringContaining('内容重复 1 个：renamed → 已有论文')
  }));
  view.unmount();
});

it('continues the drop batch after the user declines one duplicate', async () => {
  const duplicate = { entryId: 'existing', title: '已有论文', fileName: 'original.pdf', contentHash: 'same-hash', inTrash: false };
  const createEntry = vi.fn()
    .mockRejectedValueOnce(new PdfDuplicateCancelledError(duplicate))
    .mockResolvedValueOnce({ createdWithPdf: true, entryId: 'new' });
  const configured = options(createEntry);
  const view = renderHook(() => usePdfDropImport(configured));
  await act(async () => {});
  act(() => emit({ type: 'drop', position: { x: 10, y: 10 }, paths: ['same.pdf', 'different.pdf'] }));
  await waitFor(() => expect(view.result.current.progress).toBeNull());
  expect(createEntry).toHaveBeenCalledTimes(2);
  expect(configured.notify).toHaveBeenLastCalledWith(expect.objectContaining({
    description: expect.stringContaining('成功 1 个；内容重复 1 个：same → 已有论文')
  }));
  view.unmount();
});

it('leaves the existing create-entry drop zone alone', async () => {
  const configured = options();
  const zone = document.createElement('div');
  zone.dataset.nativeFileDropZone = '';
  zone.getBoundingClientRect = () => ({ left: 0, right: 100, top: 0, bottom: 100 } as DOMRect);
  document.body.append(zone);
  const view = renderHook(() => usePdfDropImport(configured));
  await act(async () => {});
  act(() => emit({ type: 'enter', position: { x: 20, y: 20 } }));
  expect(view.result.current.dragActive).toBe(false);
  act(() => emit({ type: 'drop', position: { x: 20, y: 20 }, paths: ['result.zip'] }));
  expect(configured.createEntry).not.toHaveBeenCalled();
  expect(configured.onMineruSourceDrop).not.toHaveBeenCalled();
  // A PDF dropped inside the MinerU zone belongs to the panel, not to a standalone import.
  act(() => emit({ type: 'drop', position: { x: 20, y: 20 }, paths: ['paper.pdf'] }));
  act(() => emit({ type: 'drop', position: { x: 20, y: 20 }, paths: ['result.rar', 'original.pdf'] }));
  act(() => emit({ type: 'drop', position: { x: 20, y: 20 }, paths: ['C:\\results\\paper', 'original.pdf'] }));
  await act(async () => {});
  expect(configured.createEntry).not.toHaveBeenCalled();
  expect(configured.onMineruSourceDrop).not.toHaveBeenCalled();
  view.unmount();
  zone.remove();
});

it('opens the MinerU creation flow for a dropped archive or result directory', async () => {
  const configured = options();
  const view = renderHook(() => usePdfDropImport(configured));
  await act(async () => {});
  act(() => emit({ type: 'drop', position: { x: 10, y: 10 }, paths: ['C:\\results\\paper.rar'] }));
  act(() => emit({ type: 'drop', position: { x: 10, y: 10 }, paths: ['C:\\results\\paper'] }));
  expect(configured.onMineruSourceDrop.mock.calls.map(([path]) => path)).toEqual(['C:\\results\\paper.rar', 'C:\\results\\paper']);
  expect(configured.createEntry).not.toHaveBeenCalled();
  view.unmount();
});

it('does not import without a ready workspace or while another batch is pending', async () => {
  const absent = { ...options(), workspaceRoot: null };
  const first = renderHook(() => usePdfDropImport(absent));
  await act(async () => {});
  act(() => emit({ type: 'drop', position: { x: 10, y: 10 }, paths: ['paper.pdf'] }));
  expect(absent.createEntry).not.toHaveBeenCalled();
  expect(absent.notify).toHaveBeenCalledWith(expect.objectContaining({ title: '无法导入 PDF' }));
  first.unmount();

  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const createEntry = vi.fn(async () => { await pending; return { createdWithPdf: true, entryId: 'entry' }; });
  const configured = options(createEntry);
  const second = renderHook(() => usePdfDropImport(configured));
  await act(async () => {});
  act(() => emit({ type: 'drop', position: { x: 10, y: 10 }, paths: ['one.pdf'] }));
  act(() => emit({ type: 'drop', position: { x: 10, y: 10 }, paths: ['two.pdf'] }));
  expect(createEntry).toHaveBeenCalledTimes(1);
  expect(configured.notify).toHaveBeenCalledWith(expect.objectContaining({ title: 'PDF 正在导入' }));
  await act(async () => { release?.(); });
  second.unmount();
});

it('stops before importing the next file when the workspace changes', async () => {
  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const createEntry = vi.fn(async () => { await pending; return { createdWithPdf: true, entryId: 'first' }; });
  const configured = options(createEntry);
  const view = renderHook(({ workspaceRoot }) => usePdfDropImport({ ...configured, workspaceRoot }), {
    initialProps: { workspaceRoot: 'C:\\library' }
  });
  await act(async () => {});
  act(() => emit({ type: 'drop', position: { x: 10, y: 10 }, paths: ['first.pdf', 'second.pdf'] }));
  view.rerender({ workspaceRoot: 'C:\\other-library' });
  await act(async () => { release?.(); });
  expect(createEntry).toHaveBeenCalledOnce();
  expect(configured.notify).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'PDF 导入已中断' }));
  view.unmount();
});

it('routes native images only to the editor under the pointer using CSS coordinates', () => {
  const configured = options();
  const note = document.createElement('div');
  note.className = 'markdown-note-scroll';
  document.body.append(note);
  const drop = vi.fn();
  const dispose = registerNoteImageDrop(note, drop);
  const original = document.elementFromPoint;
  document.elementFromPoint = vi.fn(() => note);
  vi.stubGlobal('devicePixelRatio', 2);
  try {
    const { result } = renderHook(() => usePdfDropImport(configured));
    const data = { position: { x: 60, y: 80 }, paths: ['one.PNG', 'two.webp'] };
    act(() => emit({ type: 'enter', ...data }));
    expect(result.current.dragActive).toBe(false);
    expect(note.dataset.imageDrop).toBe('true');
    act(() => emit({ type: 'drop', ...data }));
    expect(document.elementFromPoint).toHaveBeenCalledWith(30, 40);
    expect(drop).toHaveBeenCalledExactlyOnceWith(data.paths, 40);
    expect(note.dataset.imageDrop).toBeUndefined();
    dispose();
    act(() => emit({ type: 'drop', ...data }));
    expect(drop).toHaveBeenCalledTimes(1);
    expect(configured.onMineruSourceDrop).not.toHaveBeenCalled();
    expect(configured.createEntry).not.toHaveBeenCalled();
  } finally {
    dispose(); note.remove(); document.elementFromPoint = original; vi.unstubAllGlobals();
  }
});

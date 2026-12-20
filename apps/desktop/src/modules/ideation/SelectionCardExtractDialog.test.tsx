// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { IdeationState, PaperCard } from '@/shared/ipc/ideationApi';
import { ToastContext } from '@/shared/hooks/useToast';
import { PdfTextSelectionToolbar } from '@/modules/reader/components/pdf-reader/PdfTextSelectionToolbar';
import { IdeationProvider } from './IdeationContext';
import { SelectionCardExtractDialog } from './SelectionCardExtractDialog';
import { selectionCardDraft, type SelectionCardRequest } from './extractSelectionCard';
import { useSelectionCardExtraction } from './useSelectionCardExtraction';

const mocks = vi.hoisted(() => ({ extract: vi.fn(), read: vi.fn(), save: vi.fn(), saveDraft: vi.fn() }));
vi.mock('@/shared/ipc/ideationApi', () => ({
  readIdeation: mocks.read, saveIdeation: mocks.save, saveIdeationDraft: mocks.saveDraft,
}));
vi.mock('./extractSelectionCard', async importOriginal => ({
  ...await importOriginal<typeof import('./extractSelectionCard')>(), extractSelectionCard: mocks.extract,
}));

const selection = { eligible: true as const, segmentUid: 'seg', pageIdx: 3,
  quote: 'This result holds only in the fixed regime.', segmentText: 'This result holds only in the fixed regime. Details follow.' };
function Reader({ entryId, root }: { entryId: string; root: string }) {
  const extraction = useSelectionCardExtraction(root, entryId, 'reflow');
  return <>
    <PdfTextSelectionToolbar pending={{ position: { x: 30, y: 50 }, cardEligibility: selection,
      segment: { uid: selection.segmentUid, page_idx: selection.pageIdx, bbox: null, text: selection.segmentText, markdown: null, segment_type: 'paragraph' },
      selection: { text: selection.quote, page_idx: selection.pageIdx, rects: [] } }} onExtractCard={extraction.start} onClose={() => {}} />
    <button onClick={() => extraction.start?.({ ...selection, quote: 'Details follow.' })}>发起另一选区</button>
    <SelectionCardExtractDialog {...extraction} />
  </>;
}
const view = (entryId: string, root = 'root') => <ToastContext.Provider value={{ dismiss: vi.fn(), notify: vi.fn() }}>
  <IdeationProvider root={root}><Reader entryId={entryId} root={root} /></IdeationProvider>
</ToastContext.Provider>;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.read.mockResolvedValue({ revision: 'base', state: { version: 2, cards: [], placements: [] } });
  mocks.save.mockImplementation(async (_root: string, _revision: string, state: IdeationState) => ({ revision: 'saved', state }));
});
afterEach(cleanup);
function start() { fireEvent.click(screen.getByRole('button', { name: '提卡' })); }
function modelCard(request: SelectionCardRequest, title: string): PaperCard {
  return { ...selectionCardDraft(request), title, origin: 'ai_reviewed', kind: 'limitation', body: '**失败场景**：超出固定区间。' };
}
function deferredExtraction() {
  const requests: Array<{ request: SelectionCardRequest; signal: AbortSignal; finish: (title: string) => void }> = [];
  mocks.extract.mockImplementation((request: SelectionCardRequest, signal: AbortSignal) =>
    new Promise<PaperCard>(resolve => requests.push({ request, signal, finish: title => resolve(modelCard(request, title)) })));
  return requests;
}

it('aborts on A→B→A and rejects old responses after the new A request', async () => {
  const requests = deferredExtraction();
  const ui = render(view('a'));
  start();
  ui.rerender(view('b'));
  expect(requests[0].signal.aborted).toBe(true);
  expect(screen.queryByText('正在提取卡片…')).toBeNull();
  ui.rerender(view('a'));
  start();
  expect(requests[1].request.requestId).not.toBe(requests[0].request.requestId);
  await act(async () => requests[0].finish('Old A'));
  expect(screen.getByText('正在提取卡片…')).toBeTruthy();
  await act(async () => requests[1].finish('New A'));
  expect(screen.getByDisplayValue('New A')).toBeTruthy();
  expect(mocks.save).not.toHaveBeenCalled();
});

it('aborts same-paper replacement and never writes on Escape or from late responses', async () => {
  const requests = deferredExtraction();
  render(view('a'));
  start();
  fireEvent.click(screen.getByText('发起另一选区'));
  expect(requests[0].signal.aborted).toBe(true);
  await act(async () => requests[0].finish('Old selection'));
  expect(screen.getByText('正在提取卡片…')).toBeTruthy();
  fireEvent.keyDown(screen.getByText('正在提取卡片…'), { key: 'Escape' });
  expect(requests[1].signal.aborted).toBe(true);
  await act(async () => requests[1].finish('Cancelled selection'));
  expect(screen.queryByText('正在提取卡片…')).toBeNull();
  expect(screen.queryByLabelText('卡片名称')).toBeNull();
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.saveDraft).not.toHaveBeenCalled();
});

it('aborts when the library changes even when the new library exposes the same entry ID', async () => {
  const requests = deferredExtraction();
  const ui = render(view('a'));
  start();
  ui.rerender(view('a', 'other-root'));
  expect(requests[0].signal.aborted).toBe(true);
  start();
  await act(async () => requests[0].finish('Other library result'));
  expect(screen.getByText('正在提取卡片…')).toBeTruthy();
  expect(requests[1].request.root).toBe('other-root');
  expect(mocks.save).not.toHaveBeenCalled();
});

it('retains frozen evidence when switching to manual entry and saves directly to the collection', async () => {
  mocks.extract.mockRejectedValue(new Error('请先配置助手模型。'));
  render(view('a')); start();
  fireEvent.click(await screen.findByRole('button', { name: '改为手动建卡' }));
  const request = mocks.extract.mock.calls[0][0] as SelectionCardRequest;
  expect(screen.getByDisplayValue(selection.quote)).toBeTruthy();
  expect(screen.getByLabelText('来源摘录').textContent).toBe(selection.quote);
  fireEvent.change(screen.getByLabelText('卡片名称'), { target: { value: '手动整理' } });
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '确认保存' }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  const saved = mocks.save.mock.calls[0][2].cards[0];
  expect(saved).toMatchObject({ ...selectionCardDraft(request), title: '手动整理' });
  expect(saved.origin).toBeUndefined();
  expect(mocks.saveDraft).not.toHaveBeenCalled();
});

it('keeps reviewed edits and the stable ID after a failed collection write', async () => {
  mocks.extract.mockImplementation(async (request: SelectionCardRequest) => modelCard(request, '固定区间'));
  mocks.save.mockRejectedValueOnce(new Error('conflict'));
  render(view('a')); start();
  const title = await screen.findByLabelText('卡片名称');
  fireEvent.change(title, { target: { value: '编辑后的局限' } });
  fireEvent.click(screen.getByRole('button', { name: '确认保存' }));
  await screen.findByText('卡片保存失败，编辑内容已保留，请重试。');
  expect((title as HTMLInputElement).value).toBe('编辑后的局限');
  fireEvent.click(screen.getByRole('button', { name: '确认保存' }));
  await waitFor(() => expect(screen.queryByLabelText('卡片名称')).toBeNull());
  const request = mocks.extract.mock.calls[0][0] as SelectionCardRequest;
  expect(mocks.save).toHaveBeenCalledTimes(2);
  for (const [root, revision, state] of mocks.save.mock.calls) {
    expect(root).toBe('root');
    expect(revision).toBe('base');
    expect(state.cards).toEqual([modelCard(request, '编辑后的局限')]);
  }
  expect(mocks.saveDraft).not.toHaveBeenCalled();
});

it('adds the extracted card ID to the local basket only after a successful confirmation', async () => {
  const key = 'neuink:ideation-basket:v1:root';
  localStorage.removeItem(key);
  mocks.extract.mockImplementation(async (request: SelectionCardRequest) => modelCard(request, '来源卡片'));
  mocks.save.mockRejectedValueOnce(new Error('write failed'));
  render(view('a')); start();
  const save = await screen.findByRole('button', { name: '保存并加入篮子' });
  fireEvent.click(save);
  await screen.findByText('卡片保存失败，编辑内容已保留，请重试。');
  expect(localStorage.getItem(key)).toBeNull();
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByLabelText('卡片名称')).toBeNull());
  const request = mocks.extract.mock.calls[0][0] as SelectionCardRequest;
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ version: 1, cardIds: [request.cardId] });
  localStorage.removeItem(key);
});

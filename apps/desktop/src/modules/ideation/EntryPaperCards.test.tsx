// @vitest-environment jsdom
import type { ReactElement } from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { cleanup, fireEvent, render as renderBase, screen, waitFor, act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IdeationProvider } from './IdeationContext';
import type { IdeationDraft, IdeationDraftListError, IdeationDraftSnapshot, IdeationState, PaperCard } from '@/shared/ipc/ideationApi';
import { EntryPaperCards } from './EntryPaperCards';
const provider = (ui: ReactElement, root = 'root') => <TooltipProvider><IdeationProvider root={root} entries={[]}>{ui}</IdeationProvider></TooltipProvider>;
const render = (ui: ReactElement) => renderBase(provider(ui));
const mocks = vi.hoisted(() => ({
  read: vi.fn(), save: vi.fn(), generate: vi.fn(), list: vi.fn(), readCollection: vi.fn(), saveCollection: vi.fn(), readSegment: vi.fn(),
}));
vi.mock('@/shared/ipc/ideationApi', () => ({
  readIdeationDraft: mocks.read, saveIdeationDraft: mocks.save, listIdeationDrafts: mocks.list,
  readIdeation: mocks.readCollection, saveIdeation: mocks.saveCollection,
}));
vi.mock('./generateCards', async importOriginal => ({ ...await importOriginal<typeof import('./generateCards')>(), generatePaperCards: mocks.generate }));
vi.mock('@/shared/ipc/assistantApi', async importOriginal => ({
  ...await importOriginal<typeof import('@/shared/ipc/assistantApi')>(), readSegmentContent: mocks.readSegment,
}));
vi.mock('@/shared/components/SourceSnapshotPreview', () => ({ SourceSnapshotPreview: ({ markdown }: { markdown: string }) => <p>{markdown}</p> }));
const card = (id: string, entry_id: string): PaperCard => ({ id, entry_id, kind: 'method', title: id, body: '**抽象方法**：通用机制\n\n**原文实例**：具体论文做法' });
let collection: IdeationState;
let draft: IdeationDraftSnapshot;
let errors: IdeationDraftListError[];
beforeEach(() => {
  vi.resetAllMocks();
  collection = { version: 2, placements: [], links: [], cards: [card('已采纳 A', 'a'), card('其他论文 B', 'b')] };
  errors = [];
  draft = { revision: 'r1', draft: { entry_id: 'a', status: 'ready', model: 'test', partial: false,
    cards: [card('已采纳 A', 'a'), card('草稿 A', 'a'), card('串入的 B', 'b')] } };
  mocks.list.mockImplementation(async () => ({ summaries: [], errors }));
  mocks.read.mockImplementation(async (_root, id) => id === 'a' ? draft : { revision: 'missing', draft: null });
  mocks.save.mockImplementation(async (_root, _revision, next: IdeationDraft) => { draft = { revision: 'r2', draft: next }; return draft; });
  mocks.readCollection.mockImplementation(async () => ({ revision: 'lib-1', state: collection }));
  mocks.saveCollection.mockImplementation(async (_root, _revision, state: IdeationState) => { collection = state; return { revision: 'lib-2', state }; });
});
afterEach(cleanup);
it('shows only this paper, deduplicates accepted cards, and opens full details without generating', async () => {
  render(<EntryPaperCards entryId="a" parsed />);
  await screen.findByText('草稿 A'); expect(screen.getAllByText('已采纳 A')).toHaveLength(1);
  expect(screen.queryByText('其他论文 B')).toBeNull(); expect(screen.queryByText('串入的 B')).toBeNull();
  expect(mocks.generate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('草稿 A')); expect(screen.getByRole('dialog')).toBeTruthy();
  expect(screen.getByText(/具体论文做法/)).toBeTruthy();
});
it('ignores a late draft read after switching to a different paper', async () => {
  let resolve!: (value: unknown) => void;
  mocks.read.mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValue({ revision: 'r2', draft: null });
  const view = render(<EntryPaperCards entryId="a" parsed />); view.rerender(provider(<EntryPaperCards entryId="b" parsed />));
  await screen.findByText('其他论文 B');
  await act(async () => resolve({ revision: 'r1', draft: { status: 'ready', cards: [card('迟到的 A', 'a')] } }));
  expect(screen.queryByText('迟到的 A')).toBeNull(); expect(screen.queryByText('已采纳 A')).toBeNull();
});
it('cancels generation without saving its late result', async () => {
  let resolve!: (value: any) => void;
  mocks.generate.mockImplementation(() => new Promise(done => { resolve = done; }));
  render(<EntryPaperCards entryId="a" parsed />); await screen.findByText('草稿 A');
  fireEvent.click(screen.getByRole('button', { name: '重新扫描' }));
  fireEvent.click(screen.getByRole('button', { name: '停止' }));
  await act(async () => resolve({ cards: [], model: 'test' })); expect(mocks.save).not.toHaveBeenCalled();
});
it('shows a retry after a failed read and disables generation for unparsed papers', async () => {
  mocks.read.mockRejectedValueOnce(new Error('read failure')).mockResolvedValue({ revision: 'r1', draft: null });
  render(<EntryPaperCards entryId="a" parsed={false} />);
  await screen.findByRole('alert'); fireEvent.click(screen.getByText('重新读取'));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect((screen.getByRole('button', { name: '重新扫描' }) as HTMLButtonElement).disabled).toBe(true);
});

it('shows the catalog fallback until the paper read fails and keeps accepted cards viewable', async () => {
  let rejectRead!: (reason: Error) => void;
  mocks.read.mockImplementationOnce(() => new Promise((_, reject) => { rejectRead = reject; }));
  errors = [{ entry_id: 'a', error: 'invalid JSON' }];
  render(<EntryPaperCards entryId="a" parsed />);
  await screen.findByText(/此论文的草稿读取失败/);
  await act(async () => rejectRead(new Error('read failure')));
  expect(screen.queryByText(/此论文的草稿读取失败/)).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain('论文卡片读取失败');
  fireEvent.click(screen.getByText('已采纳 A'));
  expect(screen.getByRole('dialog').textContent).toContain('已采纳 A');
});

it('saves regenerated cards as this paper draft without replacing accepted cards', async () => {
  mocks.generate.mockResolvedValue({ cards: [{ ...card('新草稿', 'a'), sources: [] }], model: 'test', partial: false, relations: [] });
  render(<EntryPaperCards entryId="a" parsed />); await screen.findByText('草稿 A');
  fireEvent.click(screen.getByRole('button', { name: '重新扫描' }));
  await screen.findByText('新草稿');
  expect(mocks.save).toHaveBeenCalledWith('root', 'r1', expect.objectContaining({ entry_id: 'a', cards: [expect.objectContaining({ entry_id: 'a', title: '新草稿' })] }));
  expect(screen.getByText('已采纳 A')).toBeTruthy(); expect(mocks.list.mock.calls.length).toBeGreaterThan(1);
});

it('edits one draft card, preserving its identity and other cards', async () => {
  render(<EntryPaperCards entryId="a" parsed />); await screen.findByText('草稿 A');
  fireEvent.click(screen.getByRole('button', { name: '编辑卡片 草稿 A' }));
  fireEvent.change(screen.getByLabelText('卡片名称'), { target: { value: '编辑后的方法' } });
  fireEvent.click(screen.getByRole('button', { name: '保存卡片' }));
  await screen.findByText('编辑后的方法');
  const saved = mocks.save.mock.calls[0][2]; expect(saved.cards.find((c: any) => c.id === '草稿 A').title).toBe('编辑后的方法');
  expect(saved.cards.some((c: any) => c.id === '已采纳 A')).toBe(true);
});
it('creates an independent paper card and searches its abstract content', async () => {
  render(<EntryPaperCards entryId="a" parsed />); await screen.findByText('草稿 A');
  fireEvent.click(screen.getByRole('button', { name: '新建卡片' }));
  fireEvent.change(screen.getByLabelText('卡片名称'), { target: { value: '新建机制' } });
  fireEvent.change(screen.getByLabelText('卡片内容'), { target: { value: '共享局部信号' } });
  fireEvent.click(screen.getByRole('button', { name: '保存卡片' }));
  await screen.findByText('新建机制');
  fireEvent.change(screen.getByRole('textbox', { name: '搜索论文卡片' }), { target: { value: '共享局部' } });
  expect(screen.getByText('新建机制')).toBeTruthy(); expect(screen.queryByText('草稿 A')).toBeNull();
  expect(collection.cards.find(card => card.title === '新建机制')?.entry_id).toBe('a');
});
it('deletes a draft only after confirmation and keeps its neighbors', async () => {
  render(<EntryPaperCards entryId="a" parsed />); await screen.findByText('草稿 A');
  fireEvent.click(screen.getByRole('button', { name: '删除卡片 草稿 A' }));
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
  await waitFor(() => expect(screen.queryByText('草稿 A')).toBeNull());
  expect(screen.getByText('已采纳 A')).toBeTruthy();
});

it('groups types separately and opens full details only on click', async () => {
  collection.cards.push({ ...card('背景条目', 'a'), kind: 'background', body: '研究场景：交通预测' });
  render(<EntryPaperCards entryId="a" parsed />);
  await screen.findByText('草稿 A');
  expect(screen.getByRole('region', { name: '背景卡片' })).toBeTruthy();
  expect(screen.getByRole('region', { name: '方法卡片' })).toBeTruthy();
  fireEvent.focus(screen.getByText('草稿 A').closest('button')!);
  expect(screen.queryByText(/具体论文做法/)).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByText('草稿 A'));
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(screen.getByText(/具体论文做法/)).toBeTruthy();
  expect(mocks.generate).not.toHaveBeenCalled();
});

it('cancels edited content directly without saving or a second confirmation', async () => {
  render(<EntryPaperCards entryId="a" parsed />); await screen.findByText('草稿 A');
  fireEvent.click(screen.getByRole('button', { name: '编辑卡片 草稿 A' }));
  fireEvent.change(screen.getByLabelText('卡片名称'), { target: { value: '未保存名称' } });
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('草稿 A')).toBeTruthy();
  expect(mocks.save).not.toHaveBeenCalled();
});


it('persists a reviewed card before cleaning its shadow, then preserves its ID after rescan', async () => {
  let complete!: () => void;
  mocks.saveCollection.mockImplementationOnce((_root, _revision, state: IdeationState) => new Promise(resolve => {
    complete = () => { collection = state; resolve({ revision: 'lib-2', state }); };
  }));
  render(<EntryPaperCards entryId="a" parsed />);
  const confirm = await screen.findByRole('button', { name: '确认卡片 草稿 A' });
  fireEvent.click(confirm);
  expect(mocks.saveCollection).toHaveBeenCalledWith('root', 'lib-1', expect.objectContaining({
    cards: expect.arrayContaining([expect.objectContaining({ id: '草稿 A', origin: 'ai_reviewed' })]),
  }));
  expect(mocks.save).not.toHaveBeenCalled();
  await act(async () => complete());
  expect(draft.draft?.cards.map(card => card.id)).toEqual(['已采纳 A', '串入的 B']);
  mocks.generate.mockResolvedValue({ cards: [{ ...card('新 ID 的相同卡片', 'a'), title: '草稿 A' }], model: 'test', partial: false });
  fireEvent.click(screen.getByRole('button', { name: '重新扫描' }));
  await screen.findByText(/未发现新的遗漏卡片/);
  expect(draft.draft?.cards).toEqual([]);
  expect(collection.cards.find(card => card.title === '草稿 A')).toMatchObject({ id: '草稿 A', origin: 'ai_reviewed' });
  expect(screen.getAllByText('草稿 A')).toHaveLength(1);
});

it('rolls back confirmation if saving the authority fails and leaves the draft intact', async () => {
  mocks.saveCollection.mockRejectedValueOnce(new Error('save'));
  render(<EntryPaperCards entryId="a" parsed />);
  fireEvent.click(await screen.findByRole('button', { name: '确认卡片 草稿 A' }));
  await screen.findByText('确认保存失败，请重试；卡片内容保留。');
  expect(mocks.save).not.toHaveBeenCalled();
  expect(collection.cards.some(card => card.id === '草稿 A')).toBe(false);
  expect((screen.getByRole('button', { name: '确认卡片 草稿 A' }) as HTMLButtonElement).disabled).toBe(false);
});

it('shows a single confirmed card after cleanup fails and clears the shadow on delete', async () => {
  mocks.save.mockRejectedValueOnce(new Error('cleanup'));
  render(<EntryPaperCards entryId="a" parsed />);
  fireEvent.click(await screen.findByRole('button', { name: '确认卡片 草稿 A' }));
  await screen.findByText(/旧草稿清理失败/);
  expect(screen.getAllByText('草稿 A')).toHaveLength(1);
  expect(collection.cards.find(card => card.id === '草稿 A')?.origin).toBe('ai_reviewed');
  expect(draft.draft?.cards.some(card => card.id === '草稿 A')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '删除卡片 草稿 A' }));
  fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
  await waitFor(() => expect(screen.queryByText('草稿 A')).toBeNull());
  expect(draft.draft?.cards.some(card => card.id === '草稿 A')).toBe(false);
  expect(collection.cards.some(card => card.id === '草稿 A')).toBe(false);
});

it('claims a previously reviewed legacy draft without changing its ID', async () => {
  draft.draft!.cards[1] = { ...draft.draft!.cards[1], origin: 'ai_reviewed' };
  render(<EntryPaperCards entryId="a" parsed />);
  const claim = await screen.findByRole('button', { name: '确认卡片 草稿 A' });
  expect(claim.textContent).toBe('认领入库');
  fireEvent.click(claim);
  await waitFor(() => expect(draft.draft?.cards.some(card => card.id === '草稿 A')).toBe(false));
  expect(collection.cards.find(card => card.id === '草稿 A')).toMatchObject({ id: '草稿 A', origin: 'ai_reviewed' });
});

it.each(['unmount the paper tab', 'switch libraries'])('%s while a scan is running', async action => {
  let complete!: (result: unknown) => void;
  mocks.generate.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  const view = render(<EntryPaperCards entryId="a" parsed />);
  await screen.findByText('草稿 A');
  fireEvent.click(screen.getByRole('button', { name: '重新扫描' }));
  expect((screen.getByRole('button', { name: '编辑卡片 草稿 A' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: '删除卡片 草稿 A' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: '确认卡片 草稿 A' }) as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByRole('button', { name: '查看卡片 已采纳 A' }) as HTMLButtonElement).disabled).toBe(false);
  const switching = action === 'switch libraries';
  const signal = mocks.generate.mock.calls[0][2] as AbortSignal;
  view.rerender(provider(<EntryPaperCards entryId="b" parsed />, switching ? 'new-root' : 'root'));
  expect(signal.aborted).toBe(switching);
  await act(async () => complete({ cards: [card('后台的新卡', 'a')], model: 'test', partial: false }));
  if (switching) expect(mocks.save).not.toHaveBeenCalled();
  else {
    expect(mocks.save).toHaveBeenCalledWith('root', 'r1', expect.objectContaining({ entry_id: 'a' }));
    expect(screen.queryByText('后台的新卡')).toBeNull();
    view.rerender(provider(<EntryPaperCards entryId="a" parsed />));
    await screen.findByText('后台的新卡');
  }
});

it('shows stored evidence in the paper details and opens the verified current segment', async () => {
  collection.cards[0].sources = [{ segment_uid: 'saved-source', page_idx: 0, quote: 'selected phrase' }];
  mocks.readSegment.mockResolvedValue({ segment_uid: 'current-source', page_idx: 4, text: 'Intro. The **selected phrase** occurs here.' });
  const onOpenSource = vi.fn();
  render(<EntryPaperCards entryId="a" parsed onOpenSource={onOpenSource} />);
  fireEvent.click(await screen.findByText('已采纳 A'));
  expect(screen.getByText('selected phrase')).toBeTruthy();
  expect(mocks.readSegment).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '核对原文 · 第 1 页' }));
  await waitFor(() => expect(onOpenSource).toHaveBeenCalledWith({ sourceEntryId: 'a', page: 5, segmentUid: 'current-source' }));
  expect(mocks.readSegment).toHaveBeenCalledWith({ root: 'root', entryId: 'a', segmentUid: 'saved-source' });
});

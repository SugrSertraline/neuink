// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import type { PaperCard } from '@/shared/ipc/ideationApi';
import { CardDirectoryTrigger, CardWorkspace } from './CardWorkspace';
import { IdeationProvider } from './IdeationContext';
import { useCardDirectory } from './useCardDirectory';
import { userEntryId } from './patterns/researchPatterns';

const mocks = vi.hoisted(() => ({ read: vi.fn(), generate: vi.fn(), source: vi.fn(), draft: vi.fn() }));
vi.mock('@/shared/ipc/ideationApi', () => ({
  readIdeation: mocks.read, readIdeationDraft: mocks.draft, listIdeationDrafts: async () => ({ summaries: [], errors: [] }),
}));
vi.mock('@/shared/ipc/assistantApi', async importOriginal => ({
  ...await importOriginal<typeof import('@/shared/ipc/assistantApi')>(), readSegmentContent: mocks.source,
}));
vi.mock('./generateCards', async importOriginal => ({
  ...await importOriginal<typeof import('./generateCards')>(), generatePaperCards: mocks.generate,
}));

const paper: LibraryEntry = { id: 'p', title: '来源论文甲', contents: [], tagIds: [], tags: [], fields: {}, createdAt: '',
  updatedAt: '', pdfFileName: 'p.pdf', parseMessage: null, parseEndpoint: null, status: 'Parsed', progress: 100 };
const entries = [paper, { ...paper, id: 'b', title: '来源论文乙' }];
const card: PaperCard = { id: 'one', entry_id: 'p', kind: 'method', title: '抽象卡片甲', body: '卡片描述',
  sources: [{ segment_uid: 's', quote: '验证摘录', page_idx: 1 }] };
const sourceJump = vi.fn();
const openEntry = vi.fn();
const observers = new Map<Element, ResizeObserverCallback>();

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  vi.stubGlobal('ResizeObserver', class {
    targets = new Set<Element>();
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(element: Element) { this.targets.add(element); observers.set(element, this.callback); }
    disconnect() { this.targets.forEach(element => observers.delete(element)); }
  });
  mocks.read.mockResolvedValue({ revision: 'initial', state: { version: 2, cards: [card], placements: [] } });
  mocks.draft.mockResolvedValue({ revision: 'draft', draft: null });
  mocks.source.mockResolvedValue({ text: '这是验证摘录。', page_idx: 1, segment_uid: 's' });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

function Host({ split = false, entry }: { split?: boolean; entry?: LibraryEntry }) {
  const directory = useCardDirectory('root', split);
  return <TooltipProvider><IdeationProvider root="root" entries={entries}>
    <CardDirectoryTrigger directory={directory} />
    <CardWorkspace directory={directory} entry={entry} entries={entries} onOpenEntry={openEntry}
      onOpenSource={sourceJump} onOpenIdeation={() => {}}>
      <section className="app-editor"><button>论文正文</button></section>
    </CardWorkspace>
  </IdeationProvider></TooltipProvider>;
}
function resize(width: number) {
  const host = document.querySelector('.card-workspace')!;
  act(() => observers.get(host)?.([{ target: host, contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver));
}
const drawer = () => screen.getByRole('complementary', { name: '卡片目录' });
const trigger = () => screen.getByRole('button', { name: /^卡片目录/ });
const mode = () => drawer().getAttribute('data-placement');
const click = (name: string) => fireEvent.click(within(drawer()).getByRole('button', { name }));

it('uses predicted single-reader width and respects explicit preferences across resize and split changes', async () => {
  const ui = render(<Host />);
  await screen.findByText('卡片篮 0');
  resize(900); fireEvent.click(trigger());
  expect(mode()).toBe('docked');
  resize(899); expect(mode()).toBe('floating');
  resize(900); expect(mode()).toBe('docked');
  ui.rerender(<Host split />); expect(mode()).toBe('floating');
  ui.rerender(<Host />); expect(mode()).toBe('docked');

  click('浮层'); resize(1250);
  expect(mode()).toBe('floating');
  resize(760); click('停靠');
  expect(mode()).toBe('docked');
  resize(759);
  expect(mode()).toBe('floating');
  expect(within(drawer()).getByRole('button', { name: '停靠' }).getAttribute('aria-pressed')).toBe('true');
  resize(760); expect(mode()).toBe('docked');
  ui.rerender(<Host split />); expect(mode()).toBe('floating');
  ui.rerender(<Host />); expect(mode()).toBe('docked');
  click('自动'); expect(mode()).toBe('floating');
  await screen.findByText('抽象卡片甲');
});

it('keeps the drawer open across reader clicks, source jumps and the editor modal Escape', async () => {
  render(<Host entry={paper} />);
  fireEvent.click(trigger());
  expect(within(drawer()).getByRole('button', { name: '本篇论文' }).getAttribute('aria-pressed')).toBe('true');
  const body = screen.getByRole('button', { name: '论文正文' });
  fireEvent.click(body);
  expect(drawer()).toBeTruthy();
  const summary = (await screen.findByText('抽象卡片甲')).closest('summary')!;
  click('加入篮子');
  expect(screen.getByText('卡片篮 1')).toBeTruthy();
  expect(mocks.source).not.toHaveBeenCalled();
  fireEvent.click(summary);
  fireEvent.click(await screen.findByRole('button', { name: /核对原文/ }));
  await waitFor(() => expect(sourceJump).toHaveBeenCalledWith({ sourceEntryId: 'p', page: 2, segmentUid: 's' }));
  expect(drawer()).toBeTruthy();

  click('新建卡片');
  const dialog = screen.getByRole('dialog');
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(drawer()).toBeTruthy();

  const consumeEscape = (event: KeyboardEvent) => event.preventDefault();
  window.addEventListener('keydown', consumeEscape, { once: true });
  fireEvent.keyDown(body, { key: 'Escape' });
  await act(() => new Promise(resolve => setTimeout(resolve, 5)));
  expect(drawer()).toBeTruthy();
  fireEvent.keyDown(body, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('complementary', { name: '卡片目录' })).toBeNull());
  expect(document.activeElement).toBe(trigger());
});

it('switches views and reattaches to a running paper scan after reopening', async () => {
  mocks.generate.mockImplementation((_root, _id, _signal, progress) => {
    progress(2, 3);
    return new Promise(() => {});
  });
  const ui = render(<Host entry={paper} />);
  fireEvent.click(trigger());
  await screen.findByText('抽象卡片甲');
  click('重新扫描');
  await screen.findByText('整理 2/3 批');
  click('全库卡片');
  expect(screen.getByRole('textbox', { name: '搜索全库卡片' })).toBeTruthy();
  click('关闭卡片目录'); fireEvent.click(trigger());
  await screen.findByText('整理 2/3 批');
  click('停止');
  expect(await screen.findByText(/扫描已停止/)).toBeTruthy();
  ui.rerender(<Host />);
  expect(within(drawer()).getByRole('button', { name: '全库卡片' }).getAttribute('aria-pressed')).toBe('true');
});

it('pages and filters authority cards while deferring source verification to clicks', async () => {
  const cards = Array.from({ length: 21 }, (_, index) => ({
    ...card, id: String(index), title: `卡片名称 ${index + 1}`, entry_id: index < 20 ? 'p' : 'b',
  }));
  mocks.read.mockResolvedValue({ revision: 'initial', state: { version: 2, placements: [],
    cards: [...cards, { ...card, id: 'personal', entry_id: userEntryId, title: '旧版用户卡片', sources: [] }],
  } });
  render(<Host />);
  fireEvent.click(trigger());
  await screen.findByText('卡片名称 1');
  expect(screen.queryByText(/卡片名称 21/)).toBeNull();
  expect(mocks.source).not.toHaveBeenCalled();
  click('下一页');
  expect(screen.getByText(/我的卡片/)).toBeTruthy();
  const summary = screen.getByText(/卡片名称 21/).closest('summary')!;
  fireEvent.click(within(drawer()).getByRole('button', { name: '打开来源论文 来源论文乙' }));
  expect(openEntry).toHaveBeenCalledWith('b');
  fireEvent.click(summary);
  const evidence = await screen.findByRole('button', { name: /核对原文/ });
  expect(mocks.source).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(evidence); });
  expect(mocks.source).toHaveBeenCalledTimes(1);
  expect(sourceJump).toHaveBeenCalledWith({ sourceEntryId: 'b', page: 2, segmentUid: 's' });
  expect(drawer()).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox', { name: '搜索全库卡片' }), { target: { value: '来源论文甲' } });
  expect(screen.queryByText(/卡片名称 21/)).toBeNull();
  expect(screen.getByText(/卡片名称 20/)).toBeTruthy();
});

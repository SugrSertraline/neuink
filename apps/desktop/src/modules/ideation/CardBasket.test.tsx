// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { IdeationSnapshot, IdeationState, PaperCard } from '@/shared/ipc/ideationApi';
import { CardBasket } from './CardBasket';
import { IdeationProvider, useIdeationContext } from './IdeationContext';
import { savePaperCardChange, removePaperCard } from './paperCardOperations';

const mocks = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn() }));
vi.mock('@/shared/ipc/ideationApi', () => ({ readIdeation: mocks.read, saveIdeation: mocks.save }));

const key = (root = 'A') => `neuink:ideation-basket:v1:${root}`;
const stored = (ids: string[]) => JSON.stringify({ version: 1, cardIds: ids });
const snapshot = (...ids: string[]): IdeationSnapshot => ({
  revision: 'initial', state: { version: 2, placements: [], cards: ids.map(id => ({
    id, entry_id: 'paper', kind: 'method', title: `研究卡片 ${id}`, body: '正文',
  } satisfies PaperCard)) },
});
let sizes: { width: number; height: number; boxWidth: number; boxHeight: number };
let resize: () => void;

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  mocks.read.mockResolvedValue(snapshot('first', 'second'));
  mocks.save.mockImplementation(async (_root, _revision, state: IdeationState) => ({ revision: 'saved', state }));
  sizes = { width: 800, height: 440, boxWidth: 120, boxHeight: 36 };
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = () => act(callback); }
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => sizes.width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => sizes.height);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => sizes.boxWidth);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => sizes.boxHeight);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

function Actions() {
  const context = useIdeationContext()!;
  return <>
    <output aria-label="篮子 ID">{context.basketCardIds.join(',')}</output>
    <output aria-label="权威卡 ID">{context.collection?.cards.map(card => card.id).join(',') ?? '未加载'}</output>
    <button onClick={() => context.addToBasket('first')}>添加 first</button>
    <button onClick={() => context.addToBasket('second')}>添加 second</button>
    <button onClick={() => context.addToBasket('missing')}>添加无效卡</button>
    <button onClick={() => context.removeFromBasket('first')}>移除 first</button>
    <button onClick={() => void savePaperCardChange(context.updateCollection, context.save,
      state => removePaperCard(state, 'second')).catch(() => {})}>删除权威卡 second</button>
    <CardBasket entries={[]} onOpenIdeation={() => {}} onOpenSource={() => {}} />
  </>;
}
const view = (root = 'A') => <IdeationProvider root={root}><Actions /></IdeationProvider>;
const authority = () => screen.getByLabelText('权威卡 ID').textContent;
const basket = () => screen.getByLabelText('篮子 ID').textContent;
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

it('preserves insertion order, removes only IDs and reconciles after the authority deletion commits', async () => {
  let finish!: (value: IdeationSnapshot) => void;
  mocks.save.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(view());
  await waitFor(() => expect(authority()).toBe('first,second'));
  click('添加 second'); click('添加 first'); click('添加 second'); click('添加无效卡');
  expect(basket()).toBe('second,first');
  expect(localStorage.getItem(key())).toBe(stored(['second', 'first']));
  click('移除 first');
  expect(authority()).toBe('first,second');
  expect(mocks.save).not.toHaveBeenCalled();
  click('删除权威卡 second');
  expect(authority()).toBe('first');
  expect(localStorage.getItem(key())).toBe(stored(['second']));
  await act(async () => finish(snapshot('first')));
  expect(basket()).toBe('');
  expect(localStorage.getItem(key())).toBe(stored([]));
});

it('keeps basket IDs if a pending authority deletion fails', async () => {
  mocks.save.mockRejectedValueOnce(new Error('write failed'));
  render(view());
  await waitFor(() => expect(authority()).toBe('first,second'));
  click('添加 second');
  await act(async () => { click('删除权威卡 second'); });
  expect(authority()).toBe('first,second');
  expect(localStorage.getItem(key())).toBe(stored(['second']));
});

it('restores on reopen and removes stale IDs only after a successful read', async () => {
  let finish!: (value: IdeationSnapshot) => void;
  mocks.read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  localStorage.setItem(key(), stored(['second', 'missing', 'first']));
  const ui = render(view());
  expect(authority()).toBe('未加载');
  expect(basket()).toBe('second,missing,first');
  expect(localStorage.getItem(key())).toBe(stored(['second', 'missing', 'first']));
  await act(async () => finish(snapshot('first', 'second')));
  expect(basket()).toBe('second,first');
  expect(localStorage.getItem(key())).toBe(stored(['second', 'first']));
  ui.unmount();
  render(view());
  expect(basket()).toBe('second,first');
  await waitFor(() => expect(authority()).toBe('first,second'));
});

it.each(['{破损', '{"version":2,"cardIds":["first"]}', '{"version":1,"cardIds":[1]}'])(
  'loads invalid storage as an empty basket (%s)', async raw => {
    localStorage.setItem(key(), raw);
    render(view());
    await waitFor(() => expect(authority()).toBe('first,second'));
    expect(basket()).toBe('');
  },
);

it('retains the original cache if the authority read rejects', async () => {
  mocks.read.mockRejectedValueOnce(new Error('read failed'));
  localStorage.setItem(key(), stored(['first']));
  render(view());
  click('卡片篮 1');
  await screen.findByRole('alert');
  expect(authority()).toBe('未加载');
  expect(basket()).toBe('first');
  expect(localStorage.getItem(key())).toBe(stored(['first']));
});

it('isolates library B from a late empty read of A and restores A on return', async () => {
  let finish!: (value: IdeationSnapshot) => void;
  mocks.read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(snapshot('second')).mockResolvedValueOnce(snapshot('first'));
  localStorage.setItem(key(), stored(['first']));
  localStorage.setItem(key('B'), stored(['second']));
  const ui = render(view());
  expect(basket()).toBe('first');
  ui.rerender(view('B'));
  expect(basket()).toBe('second');
  await waitFor(() => expect(authority()).toBe('second'));
  await act(async () => finish(snapshot()));
  expect(basket()).toBe('second');
  expect(localStorage.getItem(key('B'))).toBe(stored(['second']));
  expect(localStorage.getItem(key())).toBe(stored(['first']));
  ui.rerender(view());
  expect(basket()).toBe('first');
  await waitFor(() => expect(authority()).toBe('first'));
});

it('clamps position when the drawer reserves space or the content shrinks, and supports keyboard reset', async () => {
  render(view());
  await waitFor(() => expect(authority()).toBe('first,second'));
  const panel = screen.getByRole('complementary', { name: '卡片篮' });
  const handle = screen.getByRole('button', { name: '移动卡片篮' });
  const header = panel.querySelector('header')!;
  expect(header.className).toContain('flex-nowrap');
  expect(header.className).not.toContain('flex-wrap');
  expect(panel.style.left).toBe('672px');
  fireEvent.keyDown(handle, { key: 'ArrowLeft' });
  fireEvent.keyDown(handle, { key: 'ArrowUp' });
  expect(panel.style.left).toBe('660px');
  expect(panel.style.top).toBe('384px');
  sizes.width -= 360; resize();
  expect(panel.style.left).toBe('320px');
  sizes.width = 190; sizes.height = 110; resize();
  expect(panel.style.left).toBe('70px');
  expect(panel.style.top).toBe('74px');
  click('卡片篮 0');
  fireEvent.keyDown(handle, { key: 'ArrowLeft' });
  click('复位位置');
  expect(panel.style.left).toBe('62px');
  expect(panel.style.top).toBe('66px');
  fireEvent.keyDown(handle, { key: 'ArrowUp' });
  fireEvent.keyDown(handle, { key: 'Home' });
  expect(panel.style.top).toBe('66px');
});

it('moves the basket by its pointer handle and releases capture when the drag is cancelled', async () => {
  vi.stubGlobal('PointerEvent', class extends MouseEvent {
    readonly pointerId: number;
    constructor(type: string, options?: PointerEventInit) {
      super(type, options);
      this.pointerId = options?.pointerId ?? 0;
    }
  });
  render(view());
  await waitFor(() => expect(authority()).toBe('first,second'));
  const panel = screen.getByRole('complementary', { name: '卡片篮' });
  const handle = screen.getByRole('button', { name: '移动卡片篮' });
  const capture = vi.fn();
  const release = vi.fn();
  Object.assign(handle, { setPointerCapture: capture, releasePointerCapture: release, hasPointerCapture: () => true });
  fireEvent.pointerDown(handle, { pointerId: 7, clientX: 700, clientY: 400, button: 0 });
  expect(capture).toHaveBeenCalledWith(7);
  fireEvent.pointerMove(handle, { pointerId: 7, clientX: 600, clientY: 280 });
  expect(panel.style.left).toBe('572px');
  expect(panel.style.top).toBe('276px');
  fireEvent.pointerCancel(handle, { pointerId: 7 });
  expect(release).toHaveBeenCalledWith(7);
  fireEvent.pointerMove(handle, { pointerId: 7, clientX: 0, clientY: 0 });
  expect(panel.style.left).toBe('572px');
});

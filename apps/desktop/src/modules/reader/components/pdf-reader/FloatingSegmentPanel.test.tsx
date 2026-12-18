// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { recordSideForSegment } from './readerUtils';
import { FloatingSegmentPanel } from './FloatingSegmentPanel';

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each([1, 1.25])('shows guides while moving, snaps only on release and cancels cleanly at %sx', zoom => {
  vi.stubGlobal('PointerEvent', class extends MouseEvent { pointerId = 1; });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(80);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.hasAttribute('data-peer')) return new DOMRect(20 + 350 * zoom, 35 + 160 * zoom, 220 * zoom, 120 * zoom);
    if (this.getAttribute('role') === 'dialog') return new DOMRect(20 + 8 * zoom, 35 + 8 * zoom, 280 * zoom, 80 * zoom);
    return new DOMRect(20, 35, 1000 * zoom, 600 * zoom);
  });
  const click = vi.fn();
  const ui = render(<div>
    <div data-peer="" className="app-floating-segment-panel" />
    <FloatingSegmentPanel open compact preferredSide="left" compactWidth={280} storageKey="moving" onClose={vi.fn()}>
      <div data-record-drag="">笔记<button onClick={click}>编辑</button></div>
    </FloatingSegmentPanel>
  </div>);
  const card = ui.getByRole('dialog');
  const guide = (axis: string) => ui.container.querySelector<HTMLElement>(`[data-record-guide="${axis}"]`);
  const down = (target = ui.getByText('笔记')) => fireEvent.pointerDown(target, { button: 0, clientX: 50, clientY: 65 });
  const move = (dx: number, dy: number) => fireEvent.pointerMove(window, { clientX: 50 + dx * zoom, clientY: 65 + dy * zoom });
  let paint: FrameRequestCallback;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { paint = cb; return 1; });
  const edit = ui.getByRole('button', { name: '编辑' });
  down(edit);
  move(345, 196);
  fireEvent.pointerUp(window);
  fireEvent.click(edit);
  expect(click).toHaveBeenCalledOnce();
  expect(card.style.left).toBe('8px');
  down();
  move(345, 196);
  act(() => paint(0));
  expect(card.style.left).toBe('353px');
  expect(card.style.top).toBe('204px');
  expect(guide('x')?.style.left).toBe('350px');
  expect(guide('y')?.style.top).toBe('280px');
  fireEvent.pointerUp(window);
  expect(card.style.left).toBe('350px');
  expect(card.style.top).toBe('200px');
  expect(guide('x')).toBeNull();
  expect(guide('y')).toBeNull();
  down();
  move(5, -40);
  act(() => paint(1));
  expect(guide('y')?.style.top).toBe('160px');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(guide('y')).toBeNull();
  expect(card.style.top).toBe('200px');
  down();
  move(2, -21);
  fireEvent.pointerUp(window);
  expect(card.style.top).toBe('180px');
  down();
  move(4, 3);
  act(() => paint(2));
  expect(guide('x')).not.toBeNull();
  move(72, 100);
  fireEvent.pointerUp(window);
  expect(guide('x')).toBeNull();
  expect(card.style.left).toBe('422px');
  expect(card.style.top).toBe('280px');
});

it('drags over the PDF stage, excludes hidden cards and cancels on focus loss', () => {
  vi.stubGlobal('PointerEvent', class extends MouseEvent { pointerId = 1; });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(340);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(550);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.peer === 'visible') return new DOMRect(188, 345, 144, 75);
    if (this.dataset.peer === 'offscreen') return new DOMRect(110, 750, 144, 75);
    if (this.hasAttribute('aria-hidden') && this.dataset.peer) return new DOMRect(110, 143, 144, 75);
    if (this.getAttribute('role') === 'dialog') return new DOMRect(8, 267, 144, 90);
    return new DOMRect(0, 80, 340, 550);
  });
  const change = vi.fn();
  const ui = render(<div data-pdf-document-stage>
    <FloatingSegmentPanel open compact preferredSide="left" compactWidth={144} storageKey="pdf"
      onSideChange={change} onClose={vi.fn()}>记录</FloatingSegmentPanel>
    <div className="app-floating-segment-panel" data-peer="visible" />
    <div className="app-floating-segment-panel" data-peer="offscreen" />
    <div className="app-floating-segment-panel" data-peer="closing" aria-hidden="true" />
  </div>);
  const card = ui.getByRole('dialog');
  const grip = ui.getByLabelText('移动笔记面板，方向键调整位置');
  let paint: FrameRequestCallback;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { paint = cb; return 1; });
  const start = () => {
    fireEvent.pointerDown(grip, { button: 0, clientX: 50, clientY: 81 });
    fireEvent.pointerMove(window, { clientX: 155, clientY: 341 });
    act(() => paint(0));
    expect(card.style.width).toBe('144px');
    expect(card.style.left).toBe('113px');
    expect(card.style.top).toBe('268px');
    expect(ui.container.querySelector('[data-record-guide="x"]')).toBeNull();
    expect(ui.container.querySelector('[data-record-guide="y"]')).not.toBeNull();
  };
  start();
  fireEvent.blur(window);
  expect(card.hasAttribute('data-record-floating')).toBe(false);
  expect(ui.container.querySelector('[data-record-guide]')).toBeNull();
  start();
  fireEvent.pointerCancel(window);
  expect(card.hasAttribute('data-record-floating')).toBe(false);
  expect(document.body.style.userSelect).toBe('');
  start();
  fireEvent.pointerUp(window);
  expect(card.style.top).toBe('265px');
  expect(card.style.left).toBe('113px');
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(ui.getByTitle('重置位置和大小'));
  expect(card.hasAttribute('data-record-floating')).toBe(false);
  fireEvent.keyDown(grip, { key: 'ArrowRight' });
  expect(card.style.left).toBe('12px');
  fireEvent.pointerDown(grip, { button: 0, clientX: 50, clientY: 90 });
  fireEvent.pointerMove(window, { clientX: 225, clientY: 90 });
  fireEvent.pointerUp(window);
  expect(change).toHaveBeenCalledWith('right');
});

it.each([1, 1.25])('keeps the card and arrow anchored while editing and dragging at %sx zoom', zoom => {
  vi.stubGlobal('PointerEvent', class extends MouseEvent { pointerId = 1; });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1400);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(2000);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.segmentUid) return new DOMRect(850 * zoom, 225 * zoom, 300 * zoom, 80 * zoom);
    if (this.getAttribute('role') === 'dialog') return new DOMRect(8 * zoom, 225 * zoom, parseFloat(this.style.width) * zoom, 100 * zoom);
    return new DOMRect(0, 0, 1400 * zoom, 2000 * zoom);
  });
  const close = vi.fn();
  const change = vi.fn();
  const reset = vi.fn();
  const stage = (width: number, side: 'left' | 'right' = 'left', closing = false, resetVersion = 0) => <div>
    <div data-pdf-page-index="0"><div data-segment-uid="s" /></div>
    <FloatingSegmentPanel resetVersion={resetVersion} closing={closing} compact preferredSide={side} onSideChange={change} onResetSide={reset} compactWidth={width} sourceSegmentUid="s"
      open onClose={close} storageKey="test.panel">记录</FloatingSegmentPanel>
  </div>;
  const ui = render(stage(280));
  const card = ui.getByRole('dialog');
  expect(card.style.left).toBe('8px');
  expect(card.style.top).toBe('225px');
  const arrow = () => ui.container.querySelector('[data-block-note-connector] path[marker-end]')?.getAttribute('d');
  expect(arrow()).toMatch(/^M 288 .*L 839 265$/);
  expect(ui.container.querySelector('[data-block-note-stop]')?.getAttribute('d')).toBe('M 845 227 L 845 303');
  const connector = ui.container.querySelector('[data-block-note-connector]');
  expect(connector?.querySelector('[data-record-curve]')?.getAttribute('pathLength')).toBe('1');
  ui.rerender(stage(280, 'left', true));
  expect(connector?.hasAttribute('data-connector-closing')).toBe(true);
  expect(ui.container.contains(connector)).toBe(true);
  ui.rerender(stage(440));
  expect(arrow()).toMatch(/^M 448 .*L 839 265$/);
  const grip = ui.getByLabelText('移动笔记面板，方向键调整位置');
  fireEvent.keyDown(grip, { key: 'ArrowRight' });
  expect(card.style.left).toBe('12px');
  fireEvent.click(ui.getByTitle('重置位置和大小'));
  reset.mockClear();
  ui.rerender(stage(440, 'right'));
  expect(card.style.left).toBe('');
  expect(card.style.right).toBe('8px');
  fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 960 * zoom, clientY: 225 * zoom });
  const frames = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(777);
  const cancel = vi.spyOn(window, 'cancelAnimationFrame');
  for (let i = 0; i < 100; i++) {
    fireEvent.pointerMove(window, { pointerId: 1, clientX: (749 - i) * zoom, clientY: 245 * zoom });
  }
  expect(frames).toHaveBeenCalledOnce();
  fireEvent.pointerUp(window, { pointerId: 1 });
  expect(cancel).toHaveBeenCalledWith(777);
  expect(change).not.toHaveBeenCalled();
  expect(card.style.left).toBe('642px');
  expect(card.style.right).toBe('');
  ui.rerender(stage(420, 'right'));
  expect(card.style.left).toBe('642px');
  fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 650, clientY: 245 });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: 450, clientY: 305 });
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(card.style.left).toBe('642px');
  expect(card.style.top).toBe('245px');
  fireEvent.click(ui.getByTitle('重置位置和大小'));
  expect(reset).toHaveBeenCalledOnce();
  expect(card.style.left).toBe('');
  expect(card.style.right).toBe('8px');
  fireEvent.keyDown(grip, { key: 'ArrowLeft' });
  ui.rerender(stage(210, 'left', false, 1));
  expect(card.style.left).toBe('8px');
  expect(card.style.width).toBe('210px');
  expect(card.style.top).toBe('225px');
  fireEvent.keyDown(card, { key: 'Escape' });
  expect(close).toHaveBeenCalledOnce();
});

it('uses the segment midpoint on single pages and the outer edge of a spread', () => {
  expect(recordSideForSegment({ page_idx: 0, bbox: [300, 0, 800, 90] })).toBe('right');
  expect(recordSideForSegment({ page_idx: 1, bbox: [10, 0, 990, 90] })).toBe('left');
  expect(recordSideForSegment({ page_idx: 1, bbox: [10, 0, 200, 90] }, true)).toBe('right');
  expect(recordSideForSegment({ page_idx: 0, bbox: [600, 0, 950, 90] }, true)).toBe('left');
  expect(recordSideForSegment(null)).toBe('left');
});

it('keeps the click location available to the PDF until leaving it or confirming the card', () => {
  vi.stubGlobal('PointerEvent', class extends MouseEvent {});
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(600);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(900);
  const stage = (pending: boolean) => <div><FloatingSegmentPanel open compact storageKey="preview"
    previewOrigin={pending ? { x: 60, y: 60 } : undefined} onClose={vi.fn()}>Preview</FloatingSegmentPanel></div>;
  const ui = render(stage(true));
  const panel = ui.getByRole('dialog');
  expect(panel.inert).toBe(true);
  fireEvent.pointerMove(window, { clientX: 61, clientY: 61 });
  expect(panel.inert).toBe(true);
  fireEvent.pointerMove(window, { clientX: 100, clientY: 60 });
  expect(panel.inert).toBe(false);
  ui.rerender(stage(true));
  ui.rerender(stage(false));
  expect(ui.getByRole('dialog')).toBe(panel);
  expect(panel.inert).toBe(false);
});

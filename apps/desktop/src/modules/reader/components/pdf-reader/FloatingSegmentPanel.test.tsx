// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { recordSideForSegment } from './readerUtils';
import { FloatingSegmentPanel } from './FloatingSegmentPanel';

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('anchors a left card and its arrow to a segment on the right, including while editing', () => {
  vi.stubGlobal('PointerEvent', class extends MouseEvent { pointerId = 1; });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1400);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(2000);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.segmentUid) return new DOMRect(850, 225, 300, 80);
    if (this.getAttribute('role') === 'dialog') return new DOMRect(8, 225, parseFloat(this.style.width), 100);
    return new DOMRect(0, 0, 1400, 2000);
  });
  const close = vi.fn();
  const change = vi.fn();
  const reset = vi.fn();
  const stage = (width: number, side: 'left' | 'right' = 'left') => <div>
    <div data-pdf-page-index="0"><div data-segment-uid="s" /></div>
    <FloatingSegmentPanel compact preferredSide={side} onSideChange={change} onResetSide={reset} compactWidth={width} sourceSegmentUid="s"
      open onClose={close} storageKey="test.panel">记录</FloatingSegmentPanel>
  </div>;
  const ui = render(stage(280));
  const card = ui.getByRole('dialog');
  expect(card.style.left).toBe('8px');
  expect(card.style.top).toBe('225px');
  const arrow = () => ui.container.querySelector('[data-block-note-connector] path[marker-end]')?.getAttribute('d');
  expect(arrow()).toMatch(/^M 288 .*850 265$/);
  ui.rerender(stage(440));
  expect(arrow()).toMatch(/^M 448 .*850 265$/);
  const grip = ui.getByLabelText('移动笔记面板，方向键调整位置');
  fireEvent.keyDown(grip, { key: 'ArrowRight' });
  expect(change).toHaveBeenCalledWith('right');
  ui.rerender(stage(440, 'right'));
  expect(card.style.left).toBe('952px');
  fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 960, clientY: 225 });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: 400, clientY: 245 });
  fireEvent.pointerUp(window, { pointerId: 1 });
  expect(change).toHaveBeenLastCalledWith('left');
  fireEvent.click(ui.getByTitle('重置位置和大小'));
  expect(reset).toHaveBeenCalledOnce();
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

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SourceSegment } from '@/shared/types/domain';
import { buildReflowSegmentGroups, type ReflowSegmentGroup } from './buildReflowBlocks';
import { ReflowSpotlight, useParagraphTools } from './ReflowStudy';

const original: SourceSegment = { uid: 'p1', segment_type: 'paragraph', text: 'Original source', markdown: null,
  page_idx: 0, bbox: [10, 40, 90, 60] };
const groups = buildReflowSegmentGroups([
  original, { ...original, uid: 'p2', text: 'Next paragraph', bbox: [10, 80, 90, 100] },
  { ...original, uid: 'h', segment_type: 'heading', text: 'Methods', bbox: [10, 0, 90, 30] }
]);
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('PointerEvent', class extends MouseEvent {
    pointerType: string;
    pointerId = 1;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerType = init.pointerType ?? 'mouse';
    }
  });
  Object.assign(HTMLElement.prototype, { setPointerCapture: vi.fn() });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function Passage({ group }: { group: ReflowSegmentGroup }) {
  const tools = useParagraphTools(group, () => {});
  return <section aria-label={group.body.uid} data-dim={tools.dim} tabIndex={0} onKeyDown={tools.keyDown} onBlur={tools.blur}>
    {tools.buttons}
    <div {...tools.hoverHandlers}>{tools.peek ? group.body.text : 'Translation ' + group.body.uid}</div>
  </section>;
}

function setup() {
  render(<ReflowSpotlight groups={groups}>
    {groups.map(group => <Passage key={group.id} group={group} />)}
  </ReflowSpotlight>);
  return {
    first: screen.getByText('Translation p1'), next: screen.getByText('Translation p2'),
    heading: screen.getByText('Translation h')
  };
}

const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const dimmed = (el: HTMLElement) => el.closest('section')?.dataset.dim === 'true';

it('waits three seconds in the same paragraph, then restores the page as soon as the mouse leaves', () => {
  const { first, next } = setup();
  fireEvent.pointerEnter(first);
  wait(2000);
  fireEvent.pointerMove(first);
  wait(999);
  expect(dimmed(next)).toBe(false);
  wait(1);
  expect(dimmed(first)).toBe(false);
  expect(dimmed(next)).toBe(true);
  fireEvent.pointerLeave(first);
  expect(dimmed(next)).toBe(false);
});

it('starts a fresh delay on another paragraph and cancels pending or visible focus on scroll', () => {
  const { first, next } = setup();
  fireEvent.pointerMove(first);
  wait(2900);
  fireEvent.pointerLeave(first);
  fireEvent.pointerMove(next);
  wait(1500);
  expect(dimmed(next) || dimmed(first)).toBe(false);
  fireEvent.scroll(document);
  wait(3200);
  expect(dimmed(first)).toBe(false);
  fireEvent.pointerMove(next);
  wait(3000);
  expect(dimmed(first)).toBe(true);
  fireEvent.scroll(document);
  expect(dimmed(first)).toBe(false);
});

it('waits a full three seconds when returning directly to the last lit paragraph', () => {
  const { first, next } = setup();
  fireEvent.pointerMove(first);
  wait(3000);
  expect(dimmed(next)).toBe(true);
  fireEvent.pointerMove(next);
  wait(200);
  fireEvent.pointerMove(first);
  wait(2999);
  expect(dimmed(next) || dimmed(first)).toBe(false);
  wait(1);
  expect(dimmed(next)).toBe(true);
});

it('skips keyboard focus, headings, touch, selection drags and window blur', () => {
  const { first, next, heading } = setup();
  const region = screen.getByRole('region', { name: 'p1' });
  fireEvent.focus(region);
  for (const key of ['l', 'j', 'k']) expect(fireEvent.keyDown(region, { key })).toBe(true);
  fireEvent.pointerMove(heading);
  wait(3100);
  expect(dimmed(next)).toBe(false);
  fireEvent.pointerMove(first, { pointerType: 'touch' });
  wait(3100);
  expect(dimmed(next)).toBe(false);
  fireEvent.pointerMove(first);
  wait(1500);
  fireEvent.pointerDown(first, { buttons: 1 });
  fireEvent.pointerMove(first, { buttons: 1 });
  fireEvent.pointerUp(first);
  wait(3000);
  expect(dimmed(next)).toBe(false);
  fireEvent.pointerMove(first);
  wait(3000);
  expect(dimmed(next)).toBe(true);
  fireEvent.blur(window);
  expect(dimmed(next)).toBe(false);
});

it('holds the source temporarily and restores on release, blur or pointer cancellation', () => {
  const { first } = setup();
  const region = screen.getByRole('region', { name: 'p1' });
  fireEvent.keyDown(region, { key: 'o', ctrlKey: true });
  expect(first.textContent).toBe('Translation p1');
  fireEvent.keyDown(region, { key: 'o' });
  expect(first.textContent).toBe(original.text);
  fireEvent.keyUp(window, { key: 'o' });
  expect(first.textContent).toBe('Translation p1');
  fireEvent.keyDown(region, { key: 'O' });
  fireEvent.blur(window);
  expect(first.textContent).toBe('Translation p1');
  const button = region.querySelector('button')!;
  fireEvent.pointerDown(button, { button: 0 });
  expect(first.textContent).toBe(original.text);
  fireEvent.pointerCancel(button);
  expect(first.textContent).toBe('Translation p1');
});

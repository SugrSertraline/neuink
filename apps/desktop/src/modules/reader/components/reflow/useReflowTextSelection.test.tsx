// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import type { SourceSegment } from '@/shared/types/domain';
import { readReflowSelection, useReflowTextSelection } from './useReflowTextSelection';
import { reflowSentence } from './reflowSentence';
import { hoverInteractionBlocked } from '@/components/ui/hover-interactions';
const segment: SourceSegment = { uid: 's', text: 'Full paragraph context', markdown: null, page_idx: 2, segment_type: 'paragraph', bbox: null };
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.getSelection()?.removeAllRanges(); });
function select(node: HTMLElement, other = node) {
  const range = document.createRange();
  range.setStart(node.firstChild!, 0); range.setEnd(other.firstChild!, 6);
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 100, 20));
  const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range); return selection;
}
it('captures the exact excerpt and refuses selections spanning another passage or pane', () => {
  // jsdom does not implement range geometry.
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  const ui = render(<><div data-testid="reader"><p data-reading-selection-source="s">Chosen words</p><p data-reading-selection-source="other">Second text</p></div><div data-testid="other-pane" /></>);
  const root = ui.getByTestId('reader'), chosen = ui.getByText('Chosen words');
  const selection = select(chosen);
  expect(readReflowSelection(root, [segment], selection)).toMatchObject({ segment, selection: { text: 'Chosen', page_idx: 2 } });
  expect(readReflowSelection(ui.getByTestId('other-pane'), [segment], selection)).toBeNull();
  expect(readReflowSelection(root, [segment], select(chosen, ui.getByText('Second text')))).toBeNull();
});
it('expands only within one rendered source sentence, including markup and abbreviations', () => {
  const ui = render(<div data-reading-selection-source="s" data-reflow-body="paragraph">
    <section data-reflow-original=""><p>See Fig. 2 for <em>results</em> at 3.5%. More results.</p><p>第一句。第二句。</p></section>
    <div data-reading-sentence-index="0"><div lang="en"><p>Already paired.</p></div></div>
  </div>);
  const range = document.createRange();
  range.selectNodeContents(ui.getByText('results'));
  expect(reflowSentence(range)?.toString()).toBe('See Fig. 2 for results at 3.5%.');
  range.setEnd(ui.container.querySelector('p')!.lastChild!, 14);
  expect(reflowSentence(range)).toBeUndefined();
  range.setStart(ui.getByText('第一句。第二句。').firstChild!, 5);
  range.collapse(true);
  expect(reflowSentence(range)?.toString()).toBe('第二句。');
  range.selectNodeContents(ui.getByText('Already paired.'));
  expect(reflowSentence(range)).toBeUndefined();
});

it('dismisses on reader scrolling but permits interaction inside the selection toolbar', () => {
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  function Reader() {
    const ref = useRef<HTMLDivElement>(null), selection = useReflowTextSelection(ref, [segment]);
    return <><div ref={ref} data-testid="reader" onPointerUp={selection.capture}><p data-reading-selection-source="s">Chosen words</p></div>
      {selection.pending ? <div data-reading-selection-toolbar><button>提问</button></div> : null}</>;
  }
  render(<Reader />); select(screen.getByText('Chosen words'));
  fireEvent.pointerUp(screen.getByTestId('reader'));
  fireEvent.pointerDown(screen.getByText('提问'));
  expect(screen.getByText('提问')).toBeTruthy();
  fireEvent.scroll(screen.getByTestId('reader'));
  expect(screen.queryByText('提问')).toBeNull();
  fireEvent.pointerUp(screen.getByTestId('reader'));
  expect(screen.getByText('提问')).toBeTruthy();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByText('提问')).toBeNull();
  expect(window.getSelection()?.isCollapsed).toBe(true);
  expect(hoverInteractionBlocked()).toBe(false);
});

it('hides old controls as the next selection starts and preserves another pane on close', () => {
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  function Reader() {
    const ref = useRef<HTMLDivElement>(null), selection = useReflowTextSelection(ref, [segment]);
    return <><div ref={ref} data-testid="reader" onPointerUp={selection.capture}><p data-reading-selection-source="s">Chosen words</p></div>
      <button onClick={selection.close}>关闭选区</button><p>Another pane</p>
      {selection.pending && <output>选区工具</output>}</>;
  }
  render(<Reader />); select(screen.getByText('Chosen words'));
  fireEvent.pointerUp(screen.getByTestId('reader'));
  expect(screen.getByRole('status')).toBeTruthy();
  fireEvent.pointerDown(screen.getByText('Chosen words'));
  expect(screen.queryByRole('status')).toBeNull();
  select(screen.getByText('Another pane'));
  fireEvent.click(screen.getByText('关闭选区'));
  expect(window.getSelection()?.toString()).toBe('Anothe');
});

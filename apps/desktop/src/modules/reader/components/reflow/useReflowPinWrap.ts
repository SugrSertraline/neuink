import { useLayoutEffect, type RefObject } from 'react';
import type { Virtualizer } from '@tanstack/react-virtual';

import { paragraphShape } from './pretextWrap';

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
type Span = { start: number; end: number };
type Wrap = { left: number; right: number; start: number; end: number; shape?: string };

function widestGap(start: number, end: number, spans: Span[]) {
  let best = { start, end: start };
  for (const span of spans.sort((a, b) => a.start - b.start)) {
    if (span.start - start > best.end - best.start) best = { start, end: span.start };
    start = Math.max(start, span.end);
  }
  return end - start > best.end - best.start ? { start, end } : best;
}

function intersects(a: Box, b: Box) {
  return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
}

// All measurements are viewport pixels. Convert once, when writing CSS in the pane.
export function wrapInsets(box: Box, pins: Box[], scale: number): Wrap | null {
  const hits = pins.filter(pin => intersects(box, pin));
  if (!hits.length) return null;
  const gap = widestGap(box.left, box.right, hits.map(pin => ({ start: pin.left, end: pin.right })));
  return {
    left: Math.ceil((gap.start - box.left) / scale),
    right: Math.ceil((box.right - gap.end) / scale),
    start: Math.max(0, Math.floor((Math.min(...hits.map(pin => pin.top)) - box.top) / scale)),
    end: Math.ceil((Math.max(...hits.map(pin => pin.bottom)) - box.top) / scale)
  };
}

const properties = ['--pin-left', '--pin-right', '--pin-start', '--pin-end'];
function clearWrap(element: HTMLElement) {
  element.removeAttribute('data-pin-flow');
  element.style.removeProperty('--pin-shape');
  for (const name of properties) element.style.removeProperty(name);
}

function applyWrap(element: HTMLElement, { left, right, start, end, shape }: Wrap, lines: boolean) {
  const flow = lines && !(left && right) ? (left ? 'left' : 'right') : 'block';
  if (element.dataset.pinFlow !== flow) element.dataset.pinFlow = flow;
  if (shape) {
    if (element.style.getPropertyValue('--pin-shape') !== shape) element.style.setProperty('--pin-shape', shape);
  } else element.style.removeProperty('--pin-shape');
  const values = [left, right, lines && !shape ? start : 0, lines ? end : 0];
  properties.forEach((name, index) => {
    const value = values[index] + 'px';
    if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
  });
}

// Only ordinary paragraphs support a line float. Keep figures, code, tables,
// sentence pairs and editable content intact and move the whole block aside.
function targets(row: HTMLElement) {
  const result = Array.from(row.querySelectorAll<HTMLElement>('[data-reflow-tools]'));
  const body = row.querySelector<HTMLElement>('[data-reflow-body]');
  if (!body) return result;
  const simple = body.dataset.reflowBody === 'paragraph'
    && !body.querySelector('img, pre, ul, ol, table, blockquote, [data-paragraph-translation], .katex-display, [contenteditable], [role="status"], .source-snapshot-preview > :not(p)');
  const paragraphs = simple ? Array.from(body.querySelectorAll<HTMLElement>('.source-snapshot-preview > p')) : [];
  if (paragraphs.length) result.push(...paragraphs, ...body.querySelectorAll<HTMLElement>('[data-reflow-layer-label]'));
  else result.push(body);
  return result;
}

export function useReflowPinWrap(layer: HTMLDivElement | null, scrollRef: RefObject<HTMLDivElement>,
  rows: Pick<Virtualizer<HTMLDivElement, Element>, 'shouldAdjustScrollPositionOnItemSizeChange'>) {
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const surface = scroll.querySelector<HTMLElement>('.reflow-reading-surface');
    const adjust = rows.shouldAdjustScrollPositionOnItemSizeChange;
    // The wrapping of the visible part of a paragraph must not move the scrollbar.
    const adjustAbove = (item: { end: number }) => item.end <= scroll.scrollTop - (surface?.offsetTop ?? 0);
    let wrapping = false;
    // Expanding a chart resizes the part below its controls. Do not compensate
    // for the entire height delta when the top of the table is above the viewport.
    const syncAnchor = (focus: EventTarget | null) => {
      const chart = focus instanceof Element && scroll.contains(focus) && focus.closest('[data-experiment-chart]');
      rows.shouldAdjustScrollPositionOnItemSizeChange = wrapping || chart ? adjustAbove : adjust;
    };
    const focusIn = (event: FocusEvent) => syncAnchor(event.target);
    const focusOut = (event: FocusEvent) => syncAnchor(event.relatedTarget);
    scroll.addEventListener('focusin', focusIn);
    scroll.addEventListener('focusout', focusOut);
    const resetAnchor = () => {
      scroll.removeEventListener('focusin', focusIn);
      scroll.removeEventListener('focusout', focusOut);
      rows.shouldAdjustScrollPositionOnItemSizeChange = adjust;
    };
    syncAnchor(document.activeElement);
    if (!layer) return resetAnchor;

    let frame = 0;
    let active = new Map<HTMLElement, number>();
    const schedule = () => { if (!frame) frame = requestAnimationFrame(layout); };
    const layout = () => {
      frame = 0;
      const pane = layer.getBoundingClientRect();
      const paper = surface?.getBoundingClientRect();
      if (!paper?.width || !pane.width || !layer.clientWidth) return;
      const scale = pane.width / layer.clientWidth;
      const pins = Array.from(layer.querySelectorAll('[data-reflow-wrap]'), node => node.getBoundingClientRect())
        .filter(rect => rect.width && rect.height)
        .map(rect => ({ left: rect.left - 14 * scale, right: rect.right + 14 * scale,
          top: rect.top - 8 * scale, bottom: rect.bottom + 8 * scale }))
        .filter(pin => pin.left < paper.right && pin.right > paper.left);

      wrapping = pins.length > 0;
      syncAnchor(document.activeElement);
      // In very narrow split panes use the open area above/below the picture
      // instead of squeezing the text down to a few characters per line.
      const gap = widestGap(paper.left, paper.right, pins.map(pin => ({ start: pin.left, end: pin.right })));
      const stacked = pins.length && gap.end - gap.start < 150 * scale;
      const space = stacked ? widestGap(pane.top, pane.bottom, pins.map(pin => ({ start: pin.top, end: pin.bottom }))) : null;
      const next = new Map<HTMLElement, number>();
      const changes: Array<() => void> = [];
      if (!space && pins.length) {
        for (const row of scroll.querySelectorAll<HTMLElement>('[data-reflow-virtual-item]')) {
          const rect = row.getBoundingClientRect();
          if (!pins.some(pin => intersects(rect, pin)) && !row.querySelector('[data-pin-flow]')) continue;
          for (const element of targets(row)) {
            const box = element.getBoundingClientRect();
            const lines = element.tagName === 'P';
            // A scaled-down image must not immediately lose its exclusion and grow back.
            const height = element.querySelector('img') ? Math.max(box.height, active.get(element) ?? 0) : box.height;
            const wrap = wrapInsets({ top: box.top, bottom: box.top + height, left: box.left, right: box.right }, pins, scale);
            if (!wrap) continue;
            if (lines && !(wrap.left && wrap.right)) {
              const obstacles = pins.filter(pin => intersects(box, pin)).map(pin => ({
                start: (pin.top - box.top) / scale, end: (pin.bottom - box.top) / scale,
                inset: Math.ceil((wrap.left ? pin.right - box.left : box.right - pin.left) / scale)
              }));
              const plan = paragraphShape(element, box.width / scale, Boolean(wrap.left), obstacles);
              if (plan) {
                wrap.shape = plan.shape;
                wrap.end = plan.height;
              }
            }
            if (lines && !wrap.shape && wrap.end > box.height / scale) {
              // A float taller than the last line would add blank space to short paragraphs.
              const range = document.createRange();
              range.selectNodeContents(element);
              const bottom = range.getBoundingClientRect().bottom;
              wrap.end = Math.min(wrap.end, Math.ceil((bottom - box.top) / scale));
              if (wrap.end <= wrap.start) continue;
            }
            next.set(element, height);
            changes.push(() => applyWrap(element, wrap, lines));
          }
        }
      }
      const top = space ? Math.round((space.start - pane.top) / scale) + 'px' : '';
      const height = space ? Math.max(48, Math.floor((space.end - space.start) / scale)) + 'px' : '';
      if (scroll.style.marginTop !== top) scroll.style.marginTop = top;
      if (scroll.style.height !== height) scroll.style.height = height;
      for (const element of active.keys()) if (!next.has(element)) clearWrap(element);
      for (const apply of changes) apply();
      active = next;
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(layer);
    if (surface) resize.observe(surface);
    const observer = new MutationObserver(records => {
      if (records.some(record => record.type !== 'attributes' ||
        (record.target as Element).matches('[data-reader-pin], [data-reflow-virtual-item]'))) schedule();
    });
    observer.observe(layer, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'data-reflow-wrap'] });
    observer.observe(scroll, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style'] });
    scroll.addEventListener('scroll', schedule, { passive: true });
    layout();
    return () => {
      resetAnchor();
      resize.disconnect();
      observer.disconnect();
      scroll.removeEventListener('scroll', schedule);
      cancelAnimationFrame(frame);
      for (const element of active.keys()) clearWrap(element);
      scroll.style.removeProperty('margin-top');
      scroll.style.removeProperty('height');
    };
  }, [layer, scrollRef, rows]);
}

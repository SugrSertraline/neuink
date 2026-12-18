import { useEffect, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { reflowSentence } from './reflowSentence';

type Target = { row: HTMLElement; range: Range; top: number };

export function ReflowSentenceAction({ root, translate }: {
  root: RefObject<HTMLDivElement>; translate: (range: Range) => void;
}) {
  const [target, setTarget] = useState<Target>();
  useEffect(() => {
    const viewport = root.current;
    if (!viewport) return;
    let timer: number | undefined;
    const reset = () => { window.clearTimeout(timer); setTarget(undefined); };
    const move = (event: PointerEvent) => {
      const element = event.target;
      if (!(element instanceof Element)) return;
      window.clearTimeout(timer);
      if (element.closest('[data-sentence-select]')) return;
      const row = element.closest<HTMLElement>('.reflow-segment');
      if (!row || event.buttons || event.pointerType === 'touch' || window.getSelection()?.isCollapsed === false ||
          element.closest('button, a, input, [data-hover-surface], [data-reflow-tools]')) return reset();
      if (!element.closest('p')) {
        setTarget(previous => previous?.row === row ? previous : undefined);
        return;
      }
      const { clientX: x, clientY: y } = event;
      timer = window.setTimeout(() => {
        const caret = document.caretRangeFromPoint?.(x, y);
        const range = caret && row.contains(caret.startContainer) ? reflowSentence(caret) : undefined;
        if (!range || !row.isConnected || window.getSelection()?.isCollapsed === false) return reset();
        const line = Array.from(range.getClientRects()).find(rect => rect.top <= y && y <= rect.bottom &&
          rect.left - 2 <= x && x <= rect.right + 2);
        if (!line) return reset();
        const bounds = row.getBoundingClientRect();
        const top = ((line.top + line.bottom) / 2 - bounds.top) * row.offsetHeight / bounds.height;
        setTarget({ row, range, top });
      }, 180);
    };
    const dismiss = (event: Event) => {
      if (!(event.target instanceof Element && event.target.closest('[data-sentence-select]'))) reset();
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') reset(); };
    viewport.addEventListener('pointermove', move);
    viewport.addEventListener('pointerleave', reset);
    viewport.addEventListener('scroll', reset);
    document.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', reset);
    return () => {
      window.clearTimeout(timer);
      viewport.removeEventListener('pointermove', move);
      viewport.removeEventListener('pointerleave', reset);
      viewport.removeEventListener('scroll', reset);
      document.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('keydown', escape);
      window.removeEventListener('blur', reset);
    };
  }, [root]);
  useEffect(() => {
    if (!target || typeof Highlight === 'undefined' || !CSS.highlights) return;
    const highlight = new Highlight(target.range);
    CSS.highlights.set('reflow-sentence', highlight);
    return () => {
      if (CSS.highlights.get('reflow-sentence') === highlight) CSS.highlights.delete('reflow-sentence');
    };
  }, [target]);
  if (!target) return null;
  return createPortal(<Button type="button" size="icon-xs" variant="outline" data-sentence-select="" data-reading-selection-toolbar=""
    aria-label="翻译此句" title="翻译此句" style={{ top: target.top }}
    className="absolute left-0 z-10 -translate-x-3/4 -mt-3 bg-background text-primary shadow-sm"
    onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
    onClick={event => { event.stopPropagation(); translate(target.range); setTarget(undefined); }}>译</Button>, target.row);
}

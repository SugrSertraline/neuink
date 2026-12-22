import { Languages } from 'lucide-react';
import { useEffect, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { useReaderHoverAction } from '../useReaderHoverAction';
import { reflowSentence } from './reflowSentence';

type Target = { row: HTMLElement; range: Range; top: number };

export function ReflowSentenceAction({ root, translate }: {
  root: RefObject<HTMLDivElement>; translate: (range: Range) => void;
}) {
  const { value: target, show: setTarget, keep, leave } = useReaderHoverAction<Target>();
  useEffect(() => {
    const viewport = root.current;
    if (!viewport) return;
    let timer: number | undefined;
    const reset = () => { window.clearTimeout(timer); setTarget(null); };
    const exit = () => { window.clearTimeout(timer); leave(); };
    const move = (event: PointerEvent) => {
      const element = event.target;
      if (!(element instanceof Element)) return;
      window.clearTimeout(timer);
      if (element.closest('[data-sentence-select]')) return keep();
      const row = element.closest<HTMLElement>('.reflow-segment');
      if (event.buttons || event.pointerType === 'touch' || window.getSelection()?.isCollapsed === false) return reset();
      if (!row || !element.closest('p') || element.closest('button, a, input, [data-hover-surface], [data-reflow-tools]')) return leave();
      const { clientX: x, clientY: y } = event;
      timer = window.setTimeout(() => {
        const caret = document.caretRangeFromPoint?.(x, y);
        const range = caret && row.contains(caret.startContainer) ? reflowSentence(caret) : undefined;
        if (!row.isConnected || window.getSelection()?.isCollapsed === false) return reset();
        if (!range) return leave();
        const line = Array.from(range.getClientRects()).find(rect => rect.top <= y && y <= rect.bottom &&
          rect.left - 2 <= x && x <= rect.right + 2);
        if (!line) return leave();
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
    viewport.addEventListener('pointerleave', exit);
    viewport.addEventListener('scroll', reset);
    document.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', reset);
    return () => {
      window.clearTimeout(timer);
      viewport.removeEventListener('pointermove', move);
      viewport.removeEventListener('pointerleave', exit);
      viewport.removeEventListener('scroll', reset);
      document.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('keydown', escape);
      window.removeEventListener('blur', reset);
    };
  }, [root, keep, leave, setTarget]);
  useEffect(() => {
    if (!target || typeof Highlight === 'undefined' || !CSS.highlights) return;
    const highlight = new Highlight(target.range);
    CSS.highlights.set('reflow-sentence', highlight);
    return () => {
      if (CSS.highlights.get('reflow-sentence') === highlight) CSS.highlights.delete('reflow-sentence');
    };
  }, [target]);
  if (!target) return null;
  return createPortal(<Button type="button" size="icon" variant="outline" data-sentence-select="" data-reading-selection-toolbar=""
    aria-label="翻译此句" title="翻译此句" style={{ top: target.top }}
    className="absolute left-0 z-10 -translate-x-3/4 -mt-4 bg-background text-primary shadow-sm"
    onPointerEnter={keep} onPointerLeave={leave} onFocus={keep} onBlur={leave}
    onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
    onClick={event => { event.stopPropagation(); translate(target.range); setTarget(null); }}><Languages size={16} aria-hidden="true" /></Button>, target.row);
}

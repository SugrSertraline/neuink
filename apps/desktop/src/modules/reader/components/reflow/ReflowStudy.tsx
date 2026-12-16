import { createContext, useContext, useEffect, useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { hoverInteractionBlocked, useHoverDismiss, useReaderPreviewVisible } from '@/components/ui/hover-interactions';
import { usePaperReferences } from '../navigation/PaperReferences';
import { matchPaperReferences } from '../navigation/paperReferenceIndex';
import type { ReflowSegmentGroup } from './buildReflowBlocks';

const SPOTLIGHT_DELAY_MS = 3000;
const HoverContext = createContext<((uid: string | null) => void) | null>(null);
const LitContext = createContext<Set<string> | null>(null);

/** This component is inside PaperReferencesProvider, so matching never builds a second reference index. */
export function ReflowSpotlight({ groups, children }: {
  groups: ReflowSegmentGroup[]; children: ReactNode;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  useHoverDismiss(() => setHovered(null), hovered !== null);
  const current = useReaderPreviewVisible(hovered, SPOTLIGHT_DELAY_MS) ? hovered : null;
  const references = usePaperReferences();
  const lit = useMemo(() => {
    if (!current) return null;
    const source = groups.find(group => group.body.uid === current);
    if (!source) return null;
    const ids = new Set([current]);
    if (references) for (const match of matchPaperReferences(source.body.text, references.index)) {
      for (const ref of match.targets) {
        if (ref.segmentUid && ['figure', 'table', 'math'].includes(ref.segment.segment_type)) ids.add(ref.segmentUid);
      }
    }
    return ids;
  }, [current, references, groups]);
  return <HoverContext.Provider value={setHovered}>
    <LitContext.Provider value={lit}>{children}</LitContext.Provider>
  </HoverContext.Provider>;
}

export function useParagraphTools(group: ReflowSegmentGroup, closePreview: () => void) {
  const hover = useContext(HoverContext);
  const lit = useContext(LitContext);
  const [hold, setHold] = useState<'key' | 'pointer' | null>(null);
  const canPeek = group.kind === 'text' && Boolean(group.body.text.trim());
  const track = (event: PointerEvent<HTMLElement>) => {
    const blocked = event.pointerType !== 'mouse' || event.buttons !== 0 || hold ||
      !(event.target instanceof Element) || !event.currentTarget.contains(event.target) ||
      event.target.closest('button, a, input, textarea, [contenteditable=true], [data-paper-reference]') ||
      hoverInteractionBlocked();
    hover?.(blocked ? null : group.body.uid);
  };
  const hoverHandlers = canPeek && group.body.segment_type === 'paragraph' && hover ? {
    onPointerEnter: track, onPointerMove: track, onPointerLeave: () => hover(null), onPointerCancel: () => hover(null)
  } : undefined;
  useEffect(() => {
    if (!hold) return;
    const stop = () => setHold(null);
    const keyUp = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() === 'o' || event.key === ' ' || event.key === 'Enter') stop();
    };
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stop);
    window.addEventListener('keyup', keyUp, true);
    return () => {
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', stop);
      window.removeEventListener('keyup', keyUp, true);
    };
  }, [hold]);
  const keyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || hoverInteractionBlocked()) return;
    const key = event.key.toLowerCase();
    if (key === 'o' && canPeek) {
      event.preventDefault();
      if (!event.repeat) { closePreview(); setHold('key'); }
    }
  };
  const buttons = <div className="reflow-segment-fold-tabs flex shrink-0 gap-0.5" onMouseMove={e => { e.stopPropagation(); closePreview(); }}>
    {canPeek && <Button size="icon-xs" variant="ghost" type="button" aria-label="按住查看原文" aria-pressed={Boolean(hold)}
      title="按住查看原文（段落聚焦后按住 O）" className="touch-none select-none"
      onPointerDown={e => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        closePreview(); setHold('pointer');
      }}
      onPointerUp={() => setHold(null)} onPointerCancel={() => setHold(null)} onLostPointerCapture={() => setHold(null)}
      onContextMenu={e => { e.preventDefault(); e.stopPropagation(); }}
      onKeyDown={e => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          if (!e.repeat) { closePreview(); setHold('key'); }
        }
      }} onBlur={() => setHold(null)}><Eye aria-hidden /></Button>}
  </div>;
  return { buttons, keyDown, peek: Boolean(hold), blur: () => { if (hold === 'key') setHold(null); },
    hoverHandlers, dim: Boolean(lit && !group.segments.some(s => lit.has(s.uid))) };
}

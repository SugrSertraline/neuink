import { Crosshair } from 'lucide-react';
import { useRef, useState, type PointerEvent } from 'react';
import { Button } from '@/components/ui/button';

/** Positions are viewport-relative. The lines intentionally make no claim about chart units. */
export function useImageGuides(columns: 1 | 2 = 1, focusViewport?: () => void) {
  const [enabled, setEnabled] = useState(false);
  const [anchor, setAnchor] = useState<{ x: string; y: string } | null>(null);
  const lines = useRef<HTMLDivElement>(null);
  const freeze = () => {
    if (!enabled || !lines.current) return;
    const style = lines.current.style;
    const x = style.getPropertyValue('--guide-x') || '50%';
    const y = style.getPropertyValue('--guide-y') || '50%';
    setAnchor(previous => previous ? null : { x, y });
  };
  const track = (event: PointerEvent<HTMLDivElement>) => {
    if (!enabled || !lines.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(0.999999, (event.clientX - rect.left) / rect.width)) * columns;
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    lines.current.style.setProperty('--guide-x', (x % 1) * 100 + '%');
    lines.current.style.setProperty('--guide-y', y * 100 + '%');
  };
  const handlers = {
    onPointerMoveCapture: track,
    onPointerDownCapture: (event: PointerEvent<HTMLDivElement>) => {
      track(event);
      if (enabled && event.pointerType === 'touch' && event.target instanceof HTMLImageElement) {
        event.preventDefault(); event.stopPropagation();
      }
    }
  };
  const overlay = enabled && <div ref={lines} className="pointer-events-none absolute inset-0 flex" aria-hidden data-image-guides>
    {Array.from({ length: columns }, (_, i) => <div key={i} className="relative flex-1 overflow-hidden">
      {anchor && <>
        <div className="absolute inset-y-0 border-l-2 border-dashed border-foreground/80" data-frozen-guide style={{ left: anchor.x }} />
        <div className="absolute inset-x-0 border-t-2 border-dashed border-foreground/80" style={{ top: anchor.y }} />
        <div className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground ring-2 ring-background" style={{ left: anchor.x, top: anchor.y }} />
      </>}
      <div className="absolute inset-y-0 w-px bg-primary ring-1 ring-background/80" style={{ left: 'var(--guide-x, 50%)' }} />
      <div className="absolute inset-x-0 h-px bg-primary ring-1 ring-background/80" style={{ top: 'var(--guide-y, 50%)' }} />
    </div>)}
  </div>;
  const toggle = <Button size="sm" aria-label="十字辅助线" title="十字辅助线 · 移动指针或单指滑动，按 F 固定参考线"
    aria-pressed={enabled} variant={enabled ? 'secondary' : 'ghost'} onClick={() => { setAnchor(null); setEnabled(value => !value); focusViewport?.(); }}>
    <Crosshair aria-hidden />辅助线
  </Button>;
  return { toggle, overlay, handlers, enabled, freeze, frozen: Boolean(anchor), clear: () => setAnchor(null) };
}

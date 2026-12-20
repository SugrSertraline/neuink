import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

type Point = { x: number; y: number };
type Drag = { pointer: number; client: Point; start: Point; scale: Point };
const MARGIN = 8;
const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));

export function useCardBasketPosition() {
  const host = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<Drag | null>(null);
  const [limits, setLimits] = useState<Point | null>(null);
  const [position, setPosition] = useState<Point | null>(null);

  useLayoutEffect(() => {
    const area = host.current;
    const box = panel.current;
    if (!area || !box) return;
    const measure = () => {
      const next = { x: area.clientWidth - box.offsetWidth, y: area.clientHeight - box.offsetHeight };
      setLimits(prev => prev && prev.x === next.x && prev.y === next.y ? prev : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const move = (next: Point) => {
    if (limits) setPosition({ x: clamp(next.x, limits.x), y: clamp(next.y, limits.y) });
  };
  const current = limits ? {
    x: clamp(position?.x ?? limits.x - MARGIN, limits.x),
    y: clamp(position?.y ?? limits.y - MARGIN, limits.y),
  } : null;
  const reset = () => setPosition(null);

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    const area = host.current;
    if (!area || !current || event.button !== 0 || drag.current) return;
    const rect = area.getBoundingClientRect();
    drag.current = { pointer: event.pointerId, start: current, client: { x: event.clientX, y: event.clientY },
      scale: { x: rect.width / area.clientWidth || 1, y: rect.height / area.clientHeight || 1 } };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const held = drag.current;
    if (held?.pointer !== event.pointerId) return;
    move({ x: held.start.x + (event.clientX - held.client.x) / held.scale.x,
      y: held.start.y + (event.clientY - held.client.y) / held.scale.y });
  };
  const finish = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!current) return;
    const steps: Record<string, Point> = {
      ArrowLeft: { x: -12, y: 0 }, ArrowRight: { x: 12, y: 0 },
      ArrowUp: { x: 0, y: -12 }, ArrowDown: { x: 0, y: 12 },
    };
    const step = steps[event.key];
    if (!step && event.key !== 'Home') return;
    event.preventDefault();
    event.stopPropagation();
    if (step) move({ x: current.x + step.x, y: current.y + step.y });
    else reset();
  };

  return { host, panel, reset, style: current ? { left: current.x, top: current.y } : undefined,
    handle: { onPointerDown, onPointerMove, onPointerUp: finish, onPointerCancel: finish, onLostPointerCapture: finish, onKeyDown } };
}

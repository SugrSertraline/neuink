import type { NodeProjection } from './relationSceneData';

type Box = { x: number; y: number; width: number; height: number };
type Side = 'left' | 'right' | 'above' | 'below';
type Placement = Box & { side: Side };

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.width + 3 && a.x + a.width + 3 > b.x &&
    a.y < b.y + b.height + 3 && a.y + a.height + 3 > b.y;
}

export function placeLabel(point: NodeProjection, width: number, height: number,
  bounds: { width: number; height: number }, occupied: Box[], preferLeft: boolean, pinned?: string): Placement | undefined {
  const x = point.x, y = point.y;
  const sides: Side[] = preferLeft ? ['left', 'right', 'above', 'below'] : ['right', 'left', 'above', 'below'];
  let fallback: Placement | undefined;
  for (const side of sides) {
    const box = { side, width, height,
      x: side === 'left' ? x - width - 13 : side === 'right' ? x + 13 : x - width / 2,
      y: side === 'above' ? y - height - 13 : side === 'below' ? y + 13 : y - height / 2 };
    if (box.x < 2 || box.x + width > bounds.width - 2 || box.y < 2 || box.y + height > bounds.height - 2) continue;
    if (pinned === side) return box;
    if (!occupied.some(other => overlaps(box, other))) {
      if (!pinned) return box;
      fallback ??= box;
    }
  }
  return fallback;
}

// Trim the shaft where it would pass under the label of either endpoint.
function inset(point: NodeProjection, dx: number, dy: number, label?: Box) {
  if (!label) return 12;
  const tx = dx ? ((dx > 0 ? label.x + label.width : label.x) - point.x) / dx : Infinity;
  const ty = dy ? ((dy > 0 ? label.y + label.height : label.y) - point.y) / dy : Infinity;
  const t = Math.min(tx, ty);
  const x = point.x + dx * t, y = point.y + dy * t;
  return x >= label.x - 1 && x <= label.x + label.width + 1 && y >= label.y - 1 && y <= label.y + label.height + 1
    ? Math.max(12, t + 4) : 12;
}

export function directionPath(from: NodeProjection, to: NodeProjection, labels: Map<string, Box>) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length < 36) return '';
  const dx = (to.x - from.x) / length, dy = (to.y - from.y) / length;
  const start = inset(from, dx, dy, labels.get(from.id)), end = inset(to, -dx, -dy, labels.get(to.id));
  if (length - start - end < 12) return '';
  const x = to.x - dx * end, y = to.y - dy * end;
  return `M${from.x + dx * start},${from.y + dy * start}L${x},${y}m${-8 * dx + 4 * dy},${-8 * dy - 4 * dx}L${x},${y}l${-8 * dx - 4 * dy},${-8 * dy + 4 * dx}`;
}

export function positionLabels(buttons: Map<string, HTMLButtonElement>, points: Map<string, NodeProjection>,
  bounds: { width: number; height: number }, planar: boolean, selected: string | null, hovered: string | null) {
  const limit = planar ? Math.max(76, Math.min(190, (bounds.width - (bounds.width >= 880 ? 340 : 0)) / 4.5 - 24)) : 192;
  const maxWidth = Math.min(limit, bounds.width - 32) + 'px';
  const priority = (id: string, button: HTMLButtonElement) => id === hovered ? 4 : id === selected ? 3
    : button.dataset.neighbor ? 2 : button.dataset.kind === 'tag' ? 1 : 0;
  // Batch DOM reads separately from style writes while rotating or zooming.
  for (const button of buttons.values()) if (button.style.maxWidth !== maxWidth) button.style.maxWidth = maxWidth;
  const ranked = Array.from(buttons, ([id, button]) => ({ id, button, point: points.get(id),
    width: button.offsetWidth || 140, height: button.offsetHeight || 28, rank: priority(id, button) }))
    .sort((a, b) => b.rank - a.rank);
  const occupied: Box[] = [];
  const labels = new Map<string, Box>();
  const center = points.get(selected ?? hovered ?? '')?.x ?? bounds.width / 2;
  if (!planar) for (const { point } of ranked) {
    if (point?.visible) occupied.push({ x: point.x - 7, y: point.y - 7, width: 14, height: 14 });
  }
  for (const { id, button, point, width, height } of ranked) {
    const axis = button.dataset.neighbor ? center : bounds.width / 2;
    const box = point?.visible && placeLabel(point, width, height, bounds, occupied, !planar && point.x < axis,
      id === hovered ? button.dataset.side : undefined);
    button.style.visibility = box ? 'visible' : 'hidden';
    if (!box || !point) continue;
    labels.set(id, box);
    occupied.push(box);
    button.dataset.side = box.side;
    button.style.transform = `translate(${Math.round(box.x)}px, ${Math.round(box.y)}px)`;
    button.style.opacity = String(point.depth);
  }
  return labels;
}

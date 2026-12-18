export type ConnectorRect = { left: number; top: number; right: number; bottom: number };

/** Join facing edges, never a remembered docking side. */
export function blockNoteConnector(note: ConnectorRect, block: ConnectorRect) {
  const nx = (note.left + note.right) / 2, ny = (note.top + note.bottom) / 2;
  const bx = (block.left + block.right) / 2, by = (block.top + block.bottom) / 2;
  let start: [number, number], end: [number, number], side: 'left' | 'right' | 'top' | 'bottom';
  if (note.left >= block.right) {
    side = 'left'; start = [note.left, ny]; end = [block.right, by];
  } else if (note.right <= block.left) {
    side = 'right'; start = [note.right, ny]; end = [block.left, by];
  } else if (note.top >= block.bottom) {
    side = 'top'; start = [nx, note.top]; end = [bx, block.bottom];
  } else if (note.bottom <= block.top) {
    side = 'bottom'; start = [nx, note.bottom]; end = [bx, block.top];
  } else return null;
  const horizontal = side === 'left' || side === 'right';
  // Route in the outgoing direction so the arrow and its stop mirror on either side.
  const along = horizontal ? 0 : 1, across = horizontal ? 1 : 0;
  const delta = end[along] - start[along];
  const gap = Math.abs(delta);
  // Free-floating cards can be dragged against a block. Never paint on top of its text.
  if (gap < 16) return null;
  const point = (distance: number, offset: number) => {
    const axis = start[along] + Math.sign(delta) * distance;
    return horizontal ? `${axis} ${offset}` : `${offset} ${axis}`;
  };
  const from = start[across], to = end[across];
  const tip = gap - Math.min(11, gap / 3);
  const turn = tip - Math.min(16, tip * 0.55);
  const stop = gap - Math.min(5, gap / 7);
  const extent = horizontal ? block.bottom - block.top : block.right - block.left;
  const half = extent / 2 - (extent > 20 ? 2 : 0);
  const bar = `M ${point(stop, to - half)} L ${point(stop, to + half)}`;
  // A broad bend for level anchors, a rounded dogleg for steep offsets. Finish
  // with a straight run so even a very steep curve cannot rotate the arrowhead.
  const level = Math.max(0, 1 - Math.abs(from - to) / 48);
  const arch = level * Math.min(36, turn * 0.36);
  const lift = Math.min(from, to) > arch + 4 ? -arch : arch;
  const mid = (from + to) / 2 + lift;
  // Keep the tangent through the middle of the bend instead of flattening it twice.
  const control = point(turn * (0.425 - level * 0.175), mid - (to - from) / 4);
  const path = `M ${point(0, from)} C ${point(turn * 0.35, from)}, ${control}, ${point(turn * 0.5, mid)}`
    + ` S ${point(turn * 0.65, to)}, ${point(turn, to)} L ${point(tip, to)}`;
  return { side, start, end, path, bar };
}

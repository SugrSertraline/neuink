export type ConnectorRect = { left: number; top: number; right: number; bottom: number };

/** Join facing edges, never a remembered docking side. Overlap needs no connector. */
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
  const middle = horizontal ? (start[0] + end[0]) / 2 : (start[1] + end[1]) / 2;
  // Aligned endpoints would otherwise flatten the cubic into a straight line.
  const bend = horizontal && Math.abs(ny - by) < 24
    ? (Math.min(ny, by) < 32 ? 1 : -1) * Math.min(24, Math.abs(end[0] - start[0]) * 0.35)
    : 0;
  return { side, start, end, path: horizontal
    ? `M ${start[0]} ${start[1]} C ${middle} ${start[1] + bend}, ${middle} ${end[1] + bend}, ${end[0]} ${end[1]}`
    : `M ${start[0]} ${start[1]} C ${start[0]} ${middle}, ${end[0]} ${middle}, ${end[0]} ${end[1]}` };
}

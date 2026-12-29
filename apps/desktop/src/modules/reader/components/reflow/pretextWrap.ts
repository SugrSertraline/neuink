import { layoutNextLineRange, prepare, type LayoutCursor, type PreparedText } from '@chenglou/pretext';

type Band = { start: number; end: number; inset: number };
type Metrics = { text: string; font: string; spacing: number; preserve: boolean; prepared: PreparedText };
const cache = new WeakMap<HTMLElement, Metrics>();

// Measure once per paragraph and font. Scrolling changes line widths, not glyph advances.
function measure(element: HTMLElement, style: CSSStyleDeclaration) {
  const text = element.textContent ?? '';
  const font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(' ');
  const spacing = Number.parseFloat(style.letterSpacing) || 0;
  const preserve = style.whiteSpace === 'pre-wrap';
  const last = cache.get(element);
  if (last && last.text === text && last.font === font && last.spacing === spacing && last.preserve === preserve) {
    return last.prepared;
  }
  const prepared = prepare(text, font, { whiteSpace: preserve ? 'pre-wrap' : 'normal', letterSpacing: spacing });
  cache.set(element, { text, font, spacing, preserve, prepared });
  return prepared;
}

// Stop at the bottom of the last obstacle. A short paragraph never reserves
// blank lines just because the picture continues into the following paragraph.
export function layoutWrapBands(prepared: PreparedText, width: number, lineHeight: number, obstacles: Band[]) {
  const limit = Math.max(...obstacles.map(band => band.end));
  const bands: Band[] = [];
  let cursor: LayoutCursor | undefined;
  for (let index = 0; index * lineHeight < limit; index++) {
    const start = index * lineHeight;
    const end = start + lineHeight;
    let inset = 0;
    for (const obstacle of obstacles) {
      if (start < obstacle.end && end > obstacle.start) inset = Math.max(inset, obstacle.inset);
    }
    const line = layoutNextLineRange(prepared, Math.max(1, width - inset), cursor);
    if (!line) break;
    cursor = line.end;
    if (!inset) continue;
    const previous = bands[bands.length - 1];
    if (previous && previous.inset === inset && Math.abs(previous.end - start) < 0.01) previous.end = end;
    else bands.push({ start, end, inset });
  }
  return bands;
}

// Paint Pretext's line bands as a CSS float. The actual text nodes remain intact
// for selection, find-in-paper, links and annotations.
export function paragraphShape(element: HTMLElement, width: number, left: boolean, obstacles: Band[]) {
  if (element.childElementCount || typeof CanvasRenderingContext2D === 'undefined') return null;
  const style = getComputedStyle(element);
  const lineHeight = Number.parseFloat(style.lineHeight);
  if (!(lineHeight > 0) || !Number.isFinite(lineHeight)) return null;
  const bands = layoutWrapBands(measure(element, style), width, lineHeight, obstacles);
  const last = bands[bands.length - 1];
  if (!last) return null;
  const edge = left ? '0' : '100%';
  const points = bands.flatMap(({ start, end, inset }) => {
    const x = left ? inset + 'px' : 'calc(100% - ' + inset + 'px)';
    // Keep a step on the intended line even at fractional zoom.
    const top = (start + 0.5) + 'px';
    const bottom = (end - 0.5) + 'px';
    return [edge + ' ' + top, x + ' ' + top, x + ' ' + bottom, edge + ' ' + bottom];
  });
  return { shape: 'polygon(' + points.join(', ') + ')', height: last.end - 0.5 };
}

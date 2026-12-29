import { useMemo } from 'react';
import type { rankPaperTerms } from './paperTerms';

type Terms = ReturnType<typeof rankPaperTerms>;
type Box = { x: number; y: number; w: number; h: number };
const outline = 'M110 306 C-12 306 -23 141 97 133 C109 65 182 39 243 69 C310 -38 478 0 489 100 C563 74 612 119 618 161 C721 163 721 306 618 306 Z';

// Sample the cloud silhouette at each edge of a word, reserving a gutter for focus rings.
function inside(x: number, y: number) {
  if (y < 16 || y > 297) return false;
  if (y > 217) return x >= 105 && x <= 615 ||
    ((x < 105 ? x - 105 : x - 615) / 72) ** 2 + ((y - 217) / 80) ** 2 < 1;
  return [[106, 217, 80, 74], [193, 166, 90, 96], [360, 155, 124, 139],
    [521, 184, 87, 82], [615, 232, 69, 61]].some(([cx, cy, rx, ry]) =>
      ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1);
}

export function placeTerms(terms: Terms) {
  const placed: (Box & { word: string; count: number; size: number })[] = [];
  const min = terms[terms.length - 1]?.count ?? 1;
  const max = terms[0]?.count ?? 1;
  const candidates: { x: number; y: number }[] = [];
  for (let y = 25; y < 296; y += 6) {
    for (let x = 30; x < 675; x += 8) if (inside(x, y)) candidates.push({ x, y });
  }
  const distance = ({ x, y }: { x: number; y: number }) => (x - 350) ** 2 + 4 * (y - 179) ** 2;
  candidates.sort((a, b) => distance(a) - distance(b));
  for (const { word, count } of terms) {
    const weight = max === min ? 0.22 : (count - min) / (max - min);
    const units = /[a-z]/i.test(word) ? word.length * .55 : word.length;
    for (let size = Math.min(14 + 53 * weight, 480 / units); size >= 13; size *= .88) {
      const w = units * size + 10, h = size * 1.12 + 5;
      const spot = candidates.find(({ x, y }) => {
        if (placed.some(b => Math.abs(x - b.x) * 2 < w + b.w && Math.abs(y - b.y) * 2 < h + b.h)) return false;
        for (const dy of [-h / 2, h / 2]) {
          for (let k = -2; k <= 2; k++) if (!inside(x + k * w / 4, y + dy)) return false;
        }
        return true;
      });
      if (spot) { placed.push({ ...spot, w, h, word, count, size }); break; }
    }
  }
  return placed;
}

// Keep the preview legible at sidebar widths without packing the full set of terms.
export function CloudPreview({ terms }: { terms: Terms }) {
  const slots = [
    [350, 175, 455, 100], [348, 83, 216, 53], [350, 258, 260, 62],
    [121, 242, 158, 43], [575, 242, 150, 43],
  ];
  return <span aria-hidden="true" className="@container block w-full">
    <svg viewBox="0 0 712 320" className="mx-auto block !h-auto !w-full max-w-[9rem]">
      <path d={outline} fill="var(--chart-1)" fillOpacity=".1" stroke="var(--chart-1)" strokeOpacity=".25" strokeWidth="4" />
      {terms.slice(0, slots.length).map(({ word }, i) => {
        const [x, y, width, size] = slots[i];
        const units = /[a-z]/i.test(word) ? word.length * .56 : word.length;
        const font = Math.min(size, width / units);
        if (i && font < 38) return null;
        return <text key={word} x={x} y={y + font * .32} textAnchor="middle"
          className={i > 2 ? 'hidden @min-[8rem]:block' : undefined}
          style={{ fontFamily: 'var(--font-word-cloud)' }}
          textLength={units * font} lengthAdjust="spacingAndGlyphs" fontSize={font} fontWeight={i ? 500 : 700}
          fill={`color-mix(in srgb, var(--chart-${i % 4 + 1}) 72%, var(--foreground))`}>{word}</text>;
      })}
    </svg>
  </span>;
}

export function CloudPlot({ terms, selected, onSelect }: {
  terms: Terms; selected?: string; onSelect?: (word: string) => void;
}) {
  const words = useMemo(() => placeTerms(terms), [terms]);
  return <svg viewBox="0 0 712 320" aria-hidden={!onSelect || undefined}
    className={onSelect ? 'mx-auto w-full max-w-[44rem]' : 'h-12 w-full'}>
    <path d={outline} fill="var(--chart-1)" fillOpacity=".065" stroke="var(--chart-1)" strokeOpacity=".16" />
    {words.map(({ word, x, y, w, h, size, count }, i) => {
      const toggle = () => onSelect?.(selected === word ? '' : word);
      return <g key={word} transform={`translate(${x} ${y})`} role={onSelect ? 'button' : undefined}
        aria-label={word} aria-pressed={onSelect ? selected === word : undefined} tabIndex={onSelect ? 0 : undefined}
        className={onSelect ? 'group cursor-pointer outline-none' : undefined}
        onClick={onSelect ? toggle : undefined} onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
        }}>
        <title>{word} · {count} 次</title>
        <rect x={-w / 2} y={-h / 2} width={w} height={h} rx="5"
          className="fill-transparent group-hover:fill-primary/10 group-focus-visible:stroke-ring group-aria-pressed:fill-primary/15" />
        <text textAnchor="middle" y={size * .32} textLength={w - 10} lengthAdjust="spacingAndGlyphs"
          style={{ fontFamily: 'var(--font-word-cloud)' }}
          fontSize={size} fontWeight={size > 30 ? 700 : 400}
          fill={`color-mix(in srgb, var(--chart-${i % 4 + 1}) 65%, var(--foreground))`}>{word}</text>
      </g>;
    })}
  </svg>;
}

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { plotAxis, type PlotRow } from './plotModel';

const tick = (value: number) => String(Number(value.toPrecision(9)));
const colors = ['var(--chart-1)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-2)'];

type Mark = { cx: number; cy: number; name: string };
type Box = { x: number; y: number; width: number; height: number };
function placeLabels(marks: Mark[], left: number, right: number, bottom: number) {
  const boxes: Box[] = marks.map(({ cx, cy }) => ({ x: cx - 8, y: cy - 8, width: 16, height: 16 }));
  return marks.map(({ name, cx, cy }) => {
    const width = Array.from(name).reduce((n, ch) => n + (/[^\x00-\xff]/.test(ch) ? 12 : 7), 0);
    const spot = [[cx + 12, cy - 9], [cx - width - 12, cy - 9],
      [cx - width / 2, cy - 30], [cx - width / 2, cy + 12]].find(([x, y]) =>
      x >= left && x + width <= right && y > 0 && y + 18 < bottom + 9 &&
      boxes.every(box => x > box.x + box.width || x + width < box.x || y > box.y + box.height || y + 18 < box.y));
    if (!spot) return null;
    const [x, y] = spot;
    boxes.push({ x, y, width, height: 18 });
    return { x: x + width / 2, y: y + 13 };
  });
}

export function ExperimentPlot({ rows, horizontal, vertical, line, detail, summary }: {
  rows: PlotRow[]; horizontal: string; vertical: string; line: boolean; detail: boolean; summary: ReactNode;
}) {
  const [active, setActive] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(420);
  const gradient = useId().replace(/:/g, '');
  useLayoutEffect(() => {
    if (!root.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(Math.max(192, Math.round(entry.contentRect.width)));
    });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  const xAxis = plotAxis(rows.map(row => row.x));
  const yAxis = plotAxis(rows.map(row => row.y));
  const left = Math.max(...yAxis.ticks.map(t => tick(t).length)) * 7 + 24;
  const right = width - Math.max(22, tick(xAxis.ticks[xAxis.ticks.length - 1]).length * 4);
  const bottom = detail ? 213 : 158;
  const px = (n: number) => left + (right - left) * xAxis.ratio(n);
  const py = (n: number) => bottom - (bottom - 22) * yAxis.ratio(n);
  const marks = rows.map(({ x, y }) => ({ cx: px(x.value), cy: py(y.value), name: line ? y.display : y.label }));
  const labels = rows.length <= 10 ? placeLabels(marks, left, right, bottom) : [];
  const hasError = rows.some(({ x, y }) => x.error || y.error);
  const color = (i: number) => line || rows.length > 4 ? colors[0] : colors[i];
  const path = marks.map(({ cx, cy }) => cx + ',' + cy).join(' ');
  const selected = active == null ? null : rows[active];
  const compactTicks = (right - left) / (xAxis.ticks.length - 1) < Math.max(...xAxis.ticks.map(t => tick(t).length)) * 7 + 12;
  return <div ref={root} data-experiment-plot="" className="min-w-0 select-text">
    <div className="mt-1.5 flex items-center justify-between gap-1 text-xs">
      <span className="min-w-0 truncate font-medium" title={vertical}>{vertical}</span>
      {selected ? <span className="min-w-0 truncate text-muted-foreground tabular-nums" title={selected.y.label}>
        {!line && selected.y.label + ' · '}{selected.x.display} / {selected.y.display}
      </span> : summary}
    </div>
    <svg role="img" aria-label={horizontal + ' / ' + vertical + (line ? ' 折线图' : ' 散点图')}
      viewBox={'0 0 ' + width + ' ' + (bottom + 30)} className="block w-full overflow-visible text-[11px] tabular-nums">
      {yAxis.ticks.map((v, i) => <g key={i}>
        <line x1={left} x2={right} y1={py(v)} y2={py(v)} className="stroke-border" strokeDasharray={i ? '3 4' : undefined} />
        <text x={left - 12} y={py(v) + 4} textAnchor="end" className="fill-muted-foreground">{tick(v)}</text>
      </g>)}
      {xAxis.ticks.map((v, i) => compactTicks && i !== 0 && i !== xAxis.ticks.length - 1 ? null : <g key={i}>
        <line x1={px(v)} x2={px(v)} y1={bottom} y2={bottom + 5} className="stroke-border" />
        <text x={px(v)} y={bottom + 20} textAnchor="middle" className="fill-muted-foreground">{tick(v)}</text>
      </g>)}
      {line && <>
        <defs><linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={colors[0]} stopOpacity=".13" />
          <stop offset="100%" stopColor={colors[0]} stopOpacity="0" />
        </linearGradient></defs>
        <polygon fill={'url(#' + gradient + ')'} points={marks[0].cx + ',' + bottom + ' ' + path + ' ' + marks[marks.length - 1].cx + ',' + bottom} />
        <polyline data-experiment-mark="" fill="none" stroke={colors[0]} strokeWidth={2.25} strokeLinejoin="round" points={path} />
      </>}
      {rows.map(({ x, y }, i) => {
        const { cx, cy, name } = marks[i];
        const highlight = i === active;
        const label = labels[i];
        const radius = line ? (rows.length > 30 ? 2 : 4) : (rows.length > 60 ? 3 : 6);
        return <g key={y.label} onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)}
          className={cn('transition-opacity', active !== null && !highlight && 'opacity-40')}>
          <title>{y.label + ' · ' + x.display + ' / ' + y.display}</title>
          {highlight && <path d={'M' + left + ',' + cy + 'H' + cx + 'V' + bottom} fill="none" stroke={color(i)} strokeDasharray="3 4" opacity=".55" />}
          {x.error ? <line x1={px(x.value - x.error)} x2={px(x.value + x.error)} y1={cy} y2={cy} className="stroke-foreground" /> : null}
          {y.error ? <line x1={cx} x2={cx} y1={py(y.value - y.error)} y2={py(y.value + y.error)} className="stroke-foreground" /> : null}
          <circle data-experiment-mark="" cx={cx} cy={cy} r={radius + 5} fill={color(i)} opacity={highlight ? .22 : line || rows.length > 30 ? 0 : .1} />
          <circle data-experiment-mark="" cx={cx} cy={cy} r={highlight ? radius + 1 : radius}
            fill={color(i)} className="stroke-background" strokeWidth={1.5} />
          {label && <text {...label} textAnchor="middle" paintOrder="stroke" strokeWidth="3"
            className="fill-foreground stroke-background text-xs font-medium">{name}</text>}
        </g>;
      })}
    </svg>
    <div className="text-center text-xs font-medium [overflow-wrap:anywhere]">{horizontal}</div>
    {hasError && <p className="mt-1 text-xs text-muted-foreground">误差线对应表中标注的 ± 范围</p>}
    {detail && <div className="mt-4 overflow-hidden rounded-md border">
      <Table className="table-fixed text-xs tabular-nums [overflow-wrap:anywhere] [&_td]:whitespace-normal [&_th]:whitespace-normal" aria-label="图表数据">
        <TableHeader className="bg-muted/60">
          <TableRow>{!line && <TableHead className="h-8 w-2/5">分组</TableHead>}
            <TableHead className="h-8 text-right">{horizontal}</TableHead>
            <TableHead className="h-8 text-right">{vertical}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{rows.map(({ x, y }, i) => <TableRow key={y.label} className={cn(active === i && 'bg-muted')}
          onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)}>
          {!line && <TableCell><div className="flex items-center gap-2">
            <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color(i) }} />{y.label}
          </div></TableCell>}
          <TableCell className="text-right">{x.display}</TableCell><TableCell className="text-right">{y.display}</TableCell>
        </TableRow>)}</TableBody>
      </Table>
    </div>}
  </div>;
}

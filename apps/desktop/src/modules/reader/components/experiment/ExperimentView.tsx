import { useState } from 'react';
import { ChartBar, ChartLine, ChartScatter, TableProperties } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { experimentScale, type ExperimentMetric } from './experimentData';
import { lineRows, pairRows, suggestedPlot, type PlotKind, type ChartChoice } from './plotModel';
import { ChartAssistant } from './ChartAssistant';
import { GroupComparison } from './GroupComparison';
import { columnTitle, type GroupOrder } from './tableGrouping';
import { ExperimentPlot } from './ExperimentPlot';

function caption(metric: ExperimentMetric) {
  return metric.unit && !metric.name.includes(metric.unit) ? metric.name + ' (' + metric.unit + ')' : metric.name;
}

function MetricPicker({ label, options, value, change }: {
  label: string; options: ExperimentMetric[]; value: ExperimentMetric; change: (metric: ExperimentMetric) => void;
}) {
  return <Select value={value.name} onValueChange={name => change(options.find(item => item.name === name) ?? value)}>
    <SelectTrigger aria-label={label} size="sm" className="min-w-0 flex-1 gap-1 px-2">
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span><SelectValue />
    </SelectTrigger>
    <SelectContent>{options.map(item => <SelectItem value={item.name} key={item.name}>{caption(item)}</SelectItem>)}</SelectContent>
  </Select>;
}

const toggleStyle = 'h-6 gap-1 px-2 text-xs text-muted-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm';

export function ExperimentView({ metrics, detail = false, open = true }: { metrics: ExperimentMetric[]; detail?: boolean; open?: boolean }) {
  const [choice, setChoice] = useState<ChartChoice>();
  const [all, setAll] = useState(false);

  if (!open || !metrics.length) return null;
  const initial = suggestedPlot(metrics);
  const y = metrics.find(m => m.name === choice?.y) ?? initial.y;
  const grouping = y.grouping;
  const by = grouping?.groups.find(i => i === choice?.by) ?? grouping?.groups[0];
  const order = choice?.order ?? 'desc';
  const x = metrics.find(m => m !== y && m.name === choice?.x) ?? (initial.x !== y ? initial.x : undefined) ?? metrics.find(m => m !== y);
  const line = lineRows(y);
  const selected = choice?.kind ?? initial.kind;
  const kind = (selected === 'groups' && !grouping) || (selected === 'line' && !line) || (selected === 'scatter' && !x) ? 'bars' : selected;
  const rows = kind === 'line' ? line : kind === 'scatter' && x ? pairRows(x, y) : null;
  const count = rows?.length ?? y.points.length;
  const missing = y.points.length + y.missing - count;
  const changeY = (next: ExperimentMetric) => setChoice({
    ...choice, x: x === next ? y.name : x?.name, y: next.name, kind: kind === 'line' && !lineRows(next) ? 'bars' : kind,
  });
  const info = <span className="ml-auto shrink-0 text-xs text-muted-foreground" aria-live="polite">
    {count} 组数据{missing > 0 && ' · ' + missing + ' 组缺失'}
  </span>;
  return <div className="@container min-w-0 select-text text-xs">
    {(detail || kind === 'groups') && <div className="my-2 flex flex-wrap items-center gap-2">
      {detail && (line || x || grouping) ? <ToggleGroup size="sm" type="single" spacing={0} aria-label="图表类型" value={kind}
        onValueChange={value => { if (value) setChoice({ ...choice, x: x?.name, y: y.name, kind: value as PlotKind }); }}
        className="max-w-full flex-wrap rounded-md bg-muted p-0.5 @max-[250px]:[&_svg]:hidden">
        {grouping && <ToggleGroupItem className={toggleStyle} value="groups"><TableProperties aria-hidden />分组对比</ToggleGroupItem>}
        <ToggleGroupItem className={toggleStyle} value="bars"><ChartBar aria-hidden />条形图</ToggleGroupItem>
        {line && <ToggleGroupItem className={toggleStyle} value="line"><ChartLine aria-hidden />折线图</ToggleGroupItem>}
        {x && <ToggleGroupItem className={toggleStyle} value="scatter"><ChartScatter aria-hidden />散点图</ToggleGroupItem>}
      </ToggleGroup> : <span className="font-medium">{grouping ? '分组对比' : '对比条形图'}</span>}
      {kind !== 'groups' && info}
      {detail && (line || x || grouping) && <ChartAssistant metrics={metrics} choice={choice} change={setChoice} />}
    </div>}
    {(kind === 'groups' || (metrics.length > 1 && detail)) && <div className="mb-2 flex flex-wrap items-center gap-2 [&>button]:basis-36">
      {kind === 'groups' && grouping && by !== undefined && grouping.groups.length > 1 &&
        <Select value={String(by)} onValueChange={value => setChoice({ ...choice, kind, y: y.name, by: Number(value) })}>
          <SelectTrigger aria-label="分组依据" size="sm" className="min-w-0 flex-1 gap-1 px-2">
            <span className="shrink-0 text-xs text-muted-foreground">分组</span><SelectValue />
          </SelectTrigger>
          <SelectContent>{grouping.groups.map(i => <SelectItem key={i} value={String(i)}>{columnTitle(grouping.headers[i])}</SelectItem>)}</SelectContent>
        </Select>}
      {x && kind === 'scatter' && <MetricPicker label="横轴" options={metrics} value={x}
        change={next => setChoice({ kind, x: next.name, y: next === y ? x.name : y.name })} />}
      {metrics.length > 1 && <MetricPicker label={kind === 'scatter' || kind === 'line' ? '纵轴' : '对比指标'} options={metrics} value={y} change={changeY} />}
      {kind === 'groups' && <ToggleGroup type="single" aria-label="组内排序" size="sm" spacing={0}
        className="ml-auto max-w-full flex-wrap rounded-md bg-muted p-0.5" value={order}
        onValueChange={value => { if (value) setChoice({ ...choice, kind, y: y.name, order: value as GroupOrder }); }}>
        <ToggleGroupItem value="desc" className={toggleStyle}>降序</ToggleGroupItem>
        <ToggleGroupItem value="asc" className={toggleStyle}>升序</ToggleGroupItem>
        <ToggleGroupItem value="source" className={toggleStyle}>原表顺序</ToggleGroupItem>
      </ToggleGroup>}
    </div>}
    {kind === 'groups' && grouping && by !== undefined
      ? <GroupComparison source={grouping} metric={y} by={by} order={order} />
      : kind === 'bars' ? <>
      {(!detail || metrics.length === 1) && <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {metrics.length === 1 ? <span className="font-medium [overflow-wrap:anywhere]">{caption(y)}</span>
          : metrics.length <= 3 && metrics.every(m => m.name.length <= 16)
            ? <ToggleGroup aria-label="实验指标" type="single" size="sm" spacing={0}
                className="max-w-full flex-wrap bg-muted p-0.5" value={y.name}
                onValueChange={name => { const next = metrics.find(m => m.name === name); if (next) changeY(next); }}>
                {metrics.map(m => <ToggleGroupItem key={m.name} value={m.name} className={toggleStyle}>{m.name}</ToggleGroupItem>)}
              </ToggleGroup>
            : <MetricPicker label="实验指标" options={metrics} value={y} change={changeY} />}
        {!detail && info}
      </div>}
      <Bars metric={y} all={detail || all} detail={detail} />
      {!detail && y.points.length > 8 && <Button type="button" size="xs" variant="ghost" className="mt-1"
        aria-expanded={all} onClick={() => setAll(value => !value)}>
        {all ? '收起更多数据' : '显示全部 ' + y.points.length + ' 组'}
      </Button>}
    </> : rows && rows.length >= 2
      ? <ExperimentPlot key={JSON.stringify([kind, x?.name, y.name])} rows={rows} detail={detail}
          horizontal={kind === 'line' ? y.labelName! : caption(x!)} vertical={caption(y)} line={kind === 'line'}
          summary={detail ? null : info} />
      : <p role="status" className="text-sm text-muted-foreground">两项指标的共同数据不足两组，请更换指标或查看条形图。</p>}
  </div>;
}

function Bars({ metric, all, detail }: { metric: ExperimentMetric; all: boolean; detail: boolean }) {
  const scale = experimentScale(metric);
  const zero = scale.position(0);
  const tick = (value: number) => Number(value.toPrecision(5)) + (metric.unit === '%' ? '%' : metric.unit ? ' ' + metric.unit : '');
  const rows = all ? metric.points : metric.points.slice(0, 8);
  return <div data-experiment-plot="" className="@container mt-2 grid min-w-0 cursor-text select-text grid-cols-[minmax(0,26%)_minmax(0,1fr)_fit-content(28%)] items-center gap-x-3 tabular-nums"
    role={detail ? 'table' : 'group'} aria-label={detail ? '图表数据' : caption(metric)}>
    {detail && <div role="row" className="col-span-full grid grid-cols-subgrid items-center rounded-sm bg-muted/60 py-2 font-medium">
      <span role="columnheader" className="pl-1 [overflow-wrap:anywhere]">{metric.labelName || '分组'}</span>
      <span aria-hidden />
      <span role="columnheader" className="pr-1 text-right [overflow-wrap:anywhere]">{caption(metric)}</span>
    </div>}
    {rows.map(({ label, display, value, error }) => {
      const end = scale.position(value);
      return <div key={label} role={detail ? 'row' : undefined} className="group col-span-full grid grid-cols-subgrid items-center rounded-sm hover:bg-muted/50 @max-[365px]:grid-cols-[minmax(0,1fr)_fit-content(35%)] @max-[365px]:pt-1">
        <span role={detail ? 'rowheader' : undefined} className="min-w-0 [overflow-wrap:anywhere] @max-[365px]:col-span-full" title={label}>{label}</span>
        <div aria-hidden data-experiment-bar="" className="relative flex h-8 items-center">
          {[0, 25, 50, 75, 100].map(step => <span key={step} className="absolute inset-y-0 border-l border-dashed border-border/70" style={{ left: step + '%' }} />)}
          <span className="absolute h-3.5 rounded-[3px] bg-[var(--chart-1)] opacity-80 group-hover:opacity-100"
            style={{ left: Math.min(end, zero) + '%', width: Math.abs(end - zero) + '%' }} />
          <span className="absolute inset-y-0 border-l border-foreground/35" style={{ left: zero + '%' }} />
          {error !== undefined && error > 0 && <span data-error-bar="" className="absolute flex h-2.5 items-center border-x border-foreground bg-background/70"
            style={{ left: scale.position(value - error) + '%', width: (scale.position(value + error) - scale.position(value - error)) + '%' }}>
            <span className="w-full border-t border-foreground" />
          </span>}
        </div>
        <span role={detail ? 'cell' : undefined} className="text-right font-medium [overflow-wrap:anywhere]">{display}</span>
      </div>;
    })}
    <div className="col-start-2 flex justify-between gap-1 border-t pt-1 text-[11px] text-muted-foreground [overflow-wrap:anywhere] @max-[365px]:col-span-full">
      <span>{tick(scale.min)}</span><span className="text-right">{tick(scale.max)}</span>
    </div>
  </div>;
}

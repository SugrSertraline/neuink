import { useId, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { experimentScale, type ExperimentMetric } from './experimentData';
import { columnTitle, groupRows, type GroupOrder, type GroupItem, type TableGrouping } from './tableGrouping';

const colors = ['var(--chart-1)', 'var(--chart-3)', 'var(--chart-2)', 'var(--chart-4)'];

const number = (value: number) => String(Number(value.toPrecision(3)));

export function GroupComparison({ metric, source, by, order }: {
  metric: ExperimentMetric; source: TableGrouping; by: number; order: GroupOrder;
}) {
  const { groups, label, context, fields } = groupRows(metric, source, by, order);
  const scale = experimentScale(metric);
  // Reserve one value column across both panes so digit count never changes the bar scale.
  const valueWidth = Math.max(4, ...metric.points.map(point => point.display.length)) + 'ch';
  const range = number(scale.min) + '–' + number(scale.max) + (metric.unit ? ' ' + metric.unit : '');
  return <div data-experiment-plot="" className="@container min-w-0 cursor-text select-text tabular-nums">
    <div className={cn('grid items-start gap-x-6 gap-y-5', groups.length > 1 && '@min-[744px]:grid-cols-2')}>
      {groups.map(({ title, items, missing, mean }, i) => {
        const color = colors[i % colors.length];
        return <section key={title} className="@container min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b py-2">
            <span aria-hidden className="h-3.5 w-1 rounded-full" style={{ background: color }} />
            <strong title={title} className="text-sm font-semibold [overflow-wrap:anywhere]">{columnTitle(title)}</strong>
            <span className="text-xs text-muted-foreground">{items.length} 项{missing > 0 && ' · 缺 ' + missing + ' 项'}</span>
            {mean !== null && <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground" title="虚线标出组内已报告数值的算术平均值">
              <span aria-hidden className="h-3 border-l border-dashed border-foreground/60" />均值
              <span className="font-semibold text-foreground">{number(mean)}{metric.unit}</span>
            </span>}
          </div>
          <Table aria-label={columnTitle(title) + ' · ' + columnTitle(metric.name)} className="table-fixed text-xs leading-5">
            <TableHeader><TableRow className="border-none bg-muted/60 [&>th]:h-7 [&>th]:px-1 [&>th]:text-muted-foreground">
              <TableHead className="w-[31%] whitespace-normal [overflow-wrap:anywhere] @max-[355px]:w-[42%]">{label}</TableHead>
              {context.map((index, i) => <TableHead key={index}
                className={cn('whitespace-normal [overflow-wrap:anywhere]', i ? 'w-[12%] text-right @max-[290px]:hidden' : 'w-[18%] @max-[355px]:hidden')}>
                {columnTitle(source.headers[index])}
              </TableHead>)}
              <TableHead className="text-right whitespace-normal [overflow-wrap:anywhere]" title={metric.name}>
                {columnTitle(metric.name)}<span className="ml-1 text-[11px] font-normal @max-[260px]:hidden">{range}</span>
              </TableHead>
            </TableRow></TableHeader>
            <TableBody>{items.map(item => <ComparisonRow key={item.key} item={item} color={color}
              mean={mean} scale={scale} valueWidth={valueWidth} context={context} fields={fields} headers={source.headers} />)}</TableBody>
          </Table>
        </section>;
      })}
    </div>
  </div>;
}

function ComparisonRow({ item, color, mean, scale, context, fields, headers, valueWidth }: {
  item: GroupItem; color: string; mean: number | null; scale: ReturnType<typeof experimentScale>;
  context: number[]; fields: number[]; headers: string[]; valueWidth: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const fieldsId = useId();
  const score = item.score;
  const zero = scale.position(0);
  return <>
    <TableRow className="group border-border/45 [&>td]:px-1 [&>td]:py-1">
      <th scope="row" className="text-left font-medium">
        <div className="flex items-center">
          {fields.length > 0 && <Button type="button" variant="ghost" size="icon-xs"
            className="size-6 shrink-0 text-muted-foreground" aria-expanded={expanded} aria-controls={expanded ? fieldsId : undefined}
            aria-label={(expanded ? '收起' : '查看') + item.name + '原表字段'} onClick={() => setExpanded(value => !value)}>
            <ChevronRight aria-hidden className={cn('size-3.5 motion-safe:transition-transform', expanded && 'rotate-90')} />
          </Button>}
          <span className="min-w-0 [overflow-wrap:anywhere]">{item.name}</span>
        </div>
      </th>
      {context.map((index, i) => <TableCell key={index} className={cn('whitespace-normal [overflow-wrap:anywhere]',
        i ? 'text-right @max-[290px]:hidden' : 'text-muted-foreground @max-[355px]:hidden')}>
        {item.row[index].replace(/^(\d+)\s*min$/i, '$1 min') || '—'}
      </TableCell>)}
      <TableCell>
        {score ? <div className="flex items-center gap-1.5 pl-2">
          <div data-experiment-bar="" aria-hidden className="relative flex h-5 min-w-0 flex-1 items-center">
            <span className="absolute h-2 w-full rounded-sm bg-muted" />
            <span className="absolute h-2 rounded-sm opacity-90 group-hover:opacity-100"
              style={{ left: Math.min(zero, scale.position(score.value)) + '%',
                width: Math.abs(scale.position(score.value) - zero) + '%', background: color }} />
            {zero !== 0 && <span className="absolute inset-y-0 border-l border-foreground/50" style={{ left: zero + '%' }} />}
            {score.error !== undefined && score.error > 0 && <span data-error-bar="" className="absolute flex h-2.5 items-center border-x border-foreground bg-background/70"
              style={{ left: scale.position(score.value - score.error) + '%',
                width: (scale.position(score.value + score.error) - scale.position(score.value - score.error)) + '%' }}>
              <span className="w-full border-t border-foreground" />
            </span>}
            {mean !== null && <span className="absolute -inset-y-1 border-l border-dashed border-foreground/50"
              style={{ left: scale.position(mean) + '%' }} />}
          </div>
          <span style={{ width: valueWidth }} className="shrink-0 max-w-[60%] text-right font-semibold whitespace-normal [overflow-wrap:anywhere]">{score.display}</span>
        </div> : <span className="block text-right text-muted-foreground">缺失</span>}
      </TableCell>
    </TableRow>
    {expanded && <TableRow id={fieldsId} className="bg-muted/40">
      <TableCell colSpan={2 + context.length} className="whitespace-normal">
        <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 gap-y-0.5 [overflow-wrap:anywhere]">
          {fields.map(index => <div key={index} className="contents">
            <dt className="text-muted-foreground">{headers[index]}</dt><dd>{item.row[index] || '—'}</dd>
          </div>)}
        </dl>
      </TableCell>
    </TableRow>}
  </>;
}

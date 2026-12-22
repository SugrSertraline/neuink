import { useId, useMemo, useState } from 'react';
import { ChartNoAxesCombined, ChevronDown, ChevronUp, Table2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { SourceSegment } from '@/shared/types/domain';
import { experimentMetrics, type ExperimentMetric } from './experimentData';
import { ExperimentView } from './ExperimentView';

export function ExperimentChart({ segment, compact = false }: { segment: SourceSegment; compact?: boolean }) {
  const metrics = useMemo(() => experimentMetrics(segment), [segment.markdown, segment.text, segment.segment_type, segment.raw_type, segment.block_role]);
  if (!metrics.length) return null;
  return <Comparison key={segment.uid} metrics={metrics} compact={compact} />;
}

function Comparison({ metrics, compact }: { metrics: ExperimentMetric[]; compact: boolean }) {
  const [open, setOpen] = useState(!compact);
  const [detail, setDetail] = useState(false);
  const id = useId();
  return <section aria-label="实验图表" data-experiment-chart=""
    className={compact
      ? '@container w-full max-w-4xl rounded-md bg-popover px-3 py-1 text-xs text-popover-foreground shadow-sm'
      : '@container min-w-0 rounded-lg border bg-background px-3 py-2 text-xs text-foreground'}
    onClick={event => event.stopPropagation()} onMouseMove={event => event.stopPropagation()}>
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      <Button type="button" size="xs" variant="ghost" className="-ml-1 shrink-0 gap-1.5 font-medium"
        aria-controls={id} aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <ChartNoAxesCombined className="size-3.5 text-primary" aria-hidden />
        实验对比
        {open ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
      </Button>
      {!open && <span className="text-muted-foreground">{metrics.length} 项指标</span>}
      {open && <Button type="button" variant="ghost" size="xs" className="ml-auto -mr-1 text-muted-foreground"
        aria-expanded={detail} aria-controls={id} onClick={() => setDetail(value => !value)}>
        <Table2 className="@max-[240px]:hidden" aria-hidden />{detail ? '收起对照' : '展开对照'}
      </Button>}
    </div>
    <div hidden={!open} id={id}>
      <ExperimentView metrics={metrics} detail={detail} open={open} />
    </div>
  </section>;
}

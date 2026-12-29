import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChartNoAxesCombined } from 'lucide-react';
import { ViewportOverlay } from '@/components/ui/viewport-overlay';
import { cn } from '@/lib/utils';
import { pdfBlockDrag, type PdfBlockDragItem } from '@/shared/lib/pdfBlockDrag';
import type { ExperimentMetric } from './experimentData';
import { useExperimentPanel } from './ExperimentPanel';

export function ExperimentDrop({ item, metrics }: { item: PdfBlockDragItem; metrics: ExperimentMetric[] }) {
  const open = useExperimentPanel();
  const target = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  useLayoutEffect(() => {
    const element = target.current;
    if (!element || !open) return;
    const unregister = pdfBlockDrag.register({
      element,
      accepts: source => source.entryId === item.entryId && source.workspaceRoot === item.workspaceRoot && source.segment === item.segment,
      onDrop: () => open({ metrics, page: item.segment.page_idx + 1 }),
    });
    const update = () => setActive(pdfBlockDrag.isTargetActive(element));
    const unsubscribe = pdfBlockDrag.subscribe(update);
    update();
    return () => { unregister(); unsubscribe(); };
  }, [open, item, metrics]);
  if (!open) return null;
  return createPortal(<ViewportOverlay enabled>
    <div ref={target} data-experiment-drop="" data-active={active} role="status"
      className={cn('absolute right-3 top-1/2 flex h-[min(13rem,48%)] w-[min(11rem,42%)] -translate-y-1/2 select-none flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed bg-popover px-3 text-center text-popover-foreground shadow-lg',
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-primary/60')}>
      <ChartNoAxesCombined aria-hidden className={cn('size-7', !active && 'text-primary')} />
      <strong className="text-sm font-semibold">数据可视化</strong>
      <span className={cn('text-xs', !active && 'text-muted-foreground')}>{active ? '松开生成图表' : '拖到这里生成图表'}</span>
      <span className="text-xs opacity-80">第 {item.segment.page_idx + 1} 页 · {metrics.length} 项指标</span>
    </div>
  </ViewportOverlay>, document.body);
}

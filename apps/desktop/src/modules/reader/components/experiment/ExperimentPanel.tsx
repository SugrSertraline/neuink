import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { ExperimentMetric } from './experimentData';
import { ExperimentView } from './ExperimentView';

export type ExperimentSource = { metrics: ExperimentMetric[]; page: number; trigger?: HTMLElement | null };
const PanelContext = createContext<((source: ExperimentSource) => void) | null>(null);
export const useExperimentPanel = () => useContext(PanelContext);

// Keep the result outside virtualized pages, but scoped to this reader and paper.
export function ExperimentPanelProvider({ children }: { children: ReactNode }) {
  const [source, setSource] = useState<ExperimentSource | null>(null);
  useEffect(() => {
    if (!source) return;
    const close = () => setSource(null);
    window.addEventListener('neuink:reader-surface-change', close);
    return () => window.removeEventListener('neuink:reader-surface-change', close);
  }, [source]);
  return <PanelContext.Provider value={setSource}>
    {children}
    {source && <FloatingChart source={source} close={() => setSource(null)} />}
  </PanelContext.Provider>;
}

function FloatingChart({ source, close }: { source: ExperimentSource; close: () => void }) {
  const grouping = source.metrics[0]?.grouping;
  const [left] = useState(() => {
    const rect = source.trigger?.closest('[id^="reflow-segment-"]')?.getBoundingClientRect();
    return rect && rect.left >= 536 && window.innerWidth - rect.right < 536;
  });
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent layout="bounded" closeLabel="关闭数据可视化"
      overlayClassName="bg-foreground/5 supports-backdrop-filter:backdrop-blur-none"
      className={'top-[max(0.75rem,calc(50%-19rem))] translate-y-0 h-auto max-h-[min(38rem,calc(100%-1.5rem))] w-[calc(100%-1.5rem)] translate-x-0 gap-0 p-0 shadow-xl ' +
        (grouping ? 'max-w-[55rem] sm:max-w-[55rem] ' : 'max-w-[32rem] sm:max-w-[32rem] ') +
        (left ? 'left-3' : 'right-3 left-auto')}
      onCloseAutoFocus={event => {
        if (source.trigger?.isConnected) {
          event.preventDefault();
          source.trigger.focus({ preventScroll: true });
        }
      }}>
      <DialogHeader className="flex-row flex-wrap items-center gap-x-3 border-b px-4 py-3.5 pr-12">
        <DialogTitle className="text-sm font-semibold">数据可视化</DialogTitle>
        <DialogDescription className="text-xs">第 {source.page} 页 · {grouping ? grouping.rows.length + ' 项 · ' : ''}{source.metrics.length + ' 项指标'}</DialogDescription>
      </DialogHeader>
      <DialogBody className="flex-auto px-4 py-3 [scrollbar-gutter:auto]">
        <ExperimentView metrics={source.metrics} detail />
      </DialogBody>
    </DialogContent>
  </Dialog>;
}

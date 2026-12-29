import type { ReactNode } from 'react';
import { CheckCircle2, CircleAlert, Clock3 } from 'lucide-react';
import { DialogBody } from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';

export const taskDialogClass = 'max-w-[64rem] gap-3 sm:max-w-[64rem] [container-type:size]';
export const taskFiltersClass = 'grid shrink-0 gap-2 rounded-md border p-2';
export const taskFilterRowClass = 'flex flex-wrap items-center gap-1.5 border-b pb-2';

// At high UI zoom the list and filters scroll together. At normal sizes only the rows scroll.
export function ReaderTaskBody({ children }: { children: ReactNode }) {
  return <DialogBody className="flex flex-col gap-3 [scrollbar-gutter:auto] @max-[43rem]/dialog:gap-2">{children}</DialogBody>;
}

export const taskFooterClass = 'flex-row flex-wrap justify-end gap-2 py-3';

export function ReaderTaskProgress({ label, value, title, children }: {
  label: string; value: number; title: ReactNode; children?: ReactNode;
}) {
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  return <div className="grid shrink-0 gap-2 rounded-md border border-primary/20 bg-primary/5 px-3 py-2 @max-[43rem]/dialog:gap-1" role="status" aria-live="polite">
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Clock3 aria-hidden className="shrink-0 text-primary" size={15} />
      <span className="min-w-0 flex-1">{title}</span>
      <span className="text-xs font-medium tabular-nums text-foreground">{percent}%</span>
    </div>
    <Progress value={percent} aria-label={label} />
    {children}
  </div>;
}

export function ReaderTaskTable({ label, selectAll, type, empty, children }: {
  label: string; selectAll: ReactNode; type: string; empty?: ReactNode; children: ReactNode;
}) {
  return <div tabIndex={0} aria-label={label} className={cn(
    'min-h-0 flex-1 overflow-auto overscroll-contain rounded-md border [scrollbar-gutter:stable]',
    '[@container_dialog_(height<34rem)]:flex-none [@container_dialog_(height<34rem)]:overflow-visible',
    '@max-[43rem]/dialog:flex-none @max-[43rem]/dialog:overflow-visible',
  )}>
    {empty ? <p className="px-3 py-8 text-center text-sm text-muted-foreground">{empty}</p> :
      <div className="min-w-[27rem] text-sm" role="table" aria-label={label}>
        <ReaderTaskRow header>
          <span role="columnheader">{selectAll}</span>
          <span role="columnheader">页码</span>
          <span role="columnheader">{type}</span>
          <span role="columnheader">内容</span>
          <span className="text-right" role="columnheader">状态 / 操作</span>
        </ReaderTaskRow>
        {children}
      </div>}
  </div>;
}

export function ReaderTaskRow({ header, children }: { header?: boolean; children: ReactNode }) {
  return <div role="row" className={cn(
    'grid grid-cols-[1.5rem_4.5rem_5rem_minmax(0,1fr)_8rem] items-center gap-2 border-b px-3 py-2',
    header ? 'sticky top-0 z-[1] bg-muted text-xs font-semibold' : 'last:border-b-0 hover:bg-muted/50',
  )}>{children}</div>;
}

export function ReaderTaskStatus({ children, tone = 'pending', error }: {
  children: ReactNode; tone?: 'done' | 'error' | 'active' | 'pending'; error?: string;
}) {
  const Icon = tone === 'done' ? CheckCircle2 : tone === 'error' ? CircleAlert : Clock3;
  return <span title={error} aria-label={error ? `失败：${error}` : undefined} className={cn('flex items-center gap-1 text-xs',
    tone === 'done' ? 'text-success' : tone === 'error' ? 'text-destructive' : tone === 'active' ? 'text-primary' : 'text-muted-foreground')}>
    <Icon aria-hidden size={13} />{children}
  </span>;
}

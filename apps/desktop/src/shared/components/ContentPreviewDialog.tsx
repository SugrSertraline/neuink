import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

/** Keep long or private details out of the parent layout until explicitly requested. */
export function ContentPreviewDialog({ label, title, children, className, open, onOpenChange }: {
  label: string;
  title?: string;
  children: ReactNode;
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogTrigger asChild>
      <Button type="button" size="xs" variant="outline"
        className={cn('h-auto min-h-6 max-w-full whitespace-normal break-all text-left', className)}
        onClick={event => event.stopPropagation()}>{label}</Button>
    </DialogTrigger>
    <DialogContent layout="bounded" aria-describedby={undefined} className="h-auto max-h-[min(42rem,calc(100%-2rem))] sm:max-w-2xl"
      onClick={event => event.stopPropagation()}>
      <DialogHeader><DialogTitle className="line-clamp-2 break-words" title={title ?? label}>{title ?? label}</DialogTitle></DialogHeader>
      <DialogBody className="flex-auto text-sm leading-relaxed [overflow-wrap:anywhere]">{children}</DialogBody>
    </DialogContent>
  </Dialog>;
}

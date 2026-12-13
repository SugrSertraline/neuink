import { useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type Props = {
  open: boolean;
  title: string;
  description: ReactNode;
  subject?: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  disabled?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => unknown;
};

// The caller owns visibility and decides when the operation succeeded.
export function DestructiveActionDialog({ open, title, description, subject, confirmLabel, cancelLabel = '取消',
  busy, disabled, error, onCancel, onConfirm }: Props) {
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  const running = useRef(false);
  const locked = busy || submitting;
  const cancel = () => {
    if (busy || running.current) return;
    setFailed(false);
    onCancel();
  };
  const confirm = async () => {
    if (busy || running.current || disabled) return;
    running.current = true;
    setSubmitting(true);
    setFailed(false);
    try {
      await onConfirm();
    } catch {
      setFailed(true);
    } finally {
      running.current = false;
      setSubmitting(false);
    }
  };

  return <Dialog open={open} onOpenChange={next => { if (!next) cancel(); }}>
    <DialogContent closeDisabled={locked} className="flex max-h-[calc(100%-2rem)] min-w-0 flex-col sm:max-w-md">
      <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain [overflow-wrap:anywhere]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {subject && <p className="rounded-md border bg-muted/35 px-3 py-2 text-sm font-medium">{subject}</p>}
        {(error || failed) && <p role="alert" className="text-xs text-destructive">{error || '操作未完成，请检查后重试。'}</p>}
      </div>
      <DialogFooter className="shrink-0">
        <Button type="button" variant="outline" disabled={locked} onClick={cancel}>{cancelLabel}</Button>
        <Button type="button" variant="destructive" aria-busy={locked} disabled={locked || disabled}
          onClick={() => void confirm()}>{submitting ? '处理中…' : confirmLabel}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

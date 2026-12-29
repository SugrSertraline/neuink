import { useCallback, useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { NotificationIcon } from './NotificationIcon';

import { Button } from '@/components/ui/button';
import { linkNotification, recentPlainNotification, rememberNotification, removeNotification } from '../lib/notificationHistory';
import { Toaster } from '@/components/ui/sonner';

import {
  ToastContext,
  type ToastContextValue,
  type ToastInput
} from '../hooks/useToast';

const TOAST_DURATION_MS = 3600;

export function ToastProvider({ children }: { children: ReactNode }) {
  const dismiss = useCallback((toastId: string) => {
    removeNotification(toastId);
  }, []);

  const notify = useCallback(
    ({
      action,
      navigation,
      description,
      durationMs = TOAST_DURATION_MS,
      onDismiss,
      onExpire,
      showProgress = false,
      title,
      tone = 'default'
    }: ToastInput) => {
      const plain = !navigation && !action && !onDismiss && !onExpire && !showProgress && Number.isFinite(durationMs);
      if (plain) {
        const existing = recentPlainNotification({ title, description, tone });
        if (existing) return existing;
      }
      const id = crypto.randomUUID();
      let finished = false;
      const unlink = linkNotification(id, () => {
        if (finished) return;
        finished = true;
        toast.dismiss(id);
        onDismiss?.();
      }, action, plain);
      rememberNotification(id, { title, description, tone, navigation });
      const dismissNotification = () => removeNotification(id);
      const expire = () => {
        if (finished) return;
        finished = true;
        unlink();
        onExpire?.();
      };
      toast.custom(
        () => (
          <div className="relative flex w-[min(22rem,calc(100vw-2rem))] min-w-0 items-start gap-2.5 overflow-hidden rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg">
            <NotificationIcon tone={tone} />
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <div className="line-clamp-3 text-sm font-medium leading-5">{title}</div>
              {description && <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{description}</p>}
              {action && <div className="mt-2 flex flex-wrap items-center gap-2 [&_button]:h-7 [&_button]:text-xs">{action}</div>}
            </div>
            <Button aria-label="关闭通知" title="关闭通知" className="-mr-1 -mt-0.5 shrink-0 text-muted-foreground"
              size="icon-xs" type="button" variant="ghost" onClick={dismissNotification}>
              <X size={14} aria-hidden="true" />
            </Button>
            {showProgress && Number.isFinite(durationMs) && <div className="absolute inset-x-0 bottom-0">
              <ToastCountdown durationMs={durationMs}
                indicatorClassName={tone === 'danger' ? 'bg-destructive' : tone === 'success' ? 'bg-success' : 'bg-primary'} />
            </div>}
          </div>
        ),
        {
          duration: durationMs,
          id,
          onAutoClose: expire,
          onDismiss: dismissNotification,
          unstyled: true
        }
      );

      return id;
    },
    []
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      dismiss,
      notify
    }),
    [dismiss, notify]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <Toaster
        closeButton={false}
        position="bottom-right"
        offset={{ bottom: 40, right: 16 }}
        expand
        visibleToasts={3}
        gap={8}
      />
    </ToastContext.Provider>
  );
}

function ToastCountdown({
  durationMs,
  indicatorClassName
}: {
  durationMs: number;
  indicatorClassName?: string;
}) {
  return (
    <div className="h-1 w-full overflow-hidden bg-muted">
      <div
        className={[
          'h-full w-full origin-left animate-[neuink-toast-countdown_var(--toast-duration)_linear_forwards]',
          indicatorClassName ?? ''
        ].join(' ')}
        style={{
          '--toast-duration': `${durationMs}ms`
        } as CSSProperties}
      />
    </div>
  );
}

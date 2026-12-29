import { useContext } from 'react';
import { ToastContext } from './useToast';

/** Use only after a one-shot action succeeds. The caller owns errors, partial results and drafts. */
export function useDialogCompletion(onOpenChange: (open: boolean) => void) {
  const toast = useContext(ToastContext);
  return (title: string, description?: string, tone: 'success' | 'info' = 'success') => {
    onOpenChange(false);
    toast?.notify({ tone, title, ...(description ? { description } : {}) });
  };
}

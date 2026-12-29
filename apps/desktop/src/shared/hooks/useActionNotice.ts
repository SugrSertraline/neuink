import { useCallback, useContext } from 'react';
import { ToastContext, type ToastTone } from './useToast';

/** Send operation results to the session dock, keeping standalone panels usable without it.
 * Input validation, choices and progress still belong to the originating control. */
export function useActionNotice(showInline: (message: string) => void) {
  const toast = useContext(ToastContext);
  return useCallback((title: string, tone: ToastTone = 'success', description?: string) => {
    if (!toast) {
      showInline(description ? `${title} · ${description}` : title);
      return;
    }
    showInline('');
    if (title) toast.notify({ title, tone, description });
  }, [toast, showInline]);
}

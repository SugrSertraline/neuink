import { createContext, useContext, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/shared/hooks/useToast';
import type { Annotation, AnnotationId } from '@/shared/types/domain';

type Delete = (id: AnnotationId) => void;
export const AnnotationDeleteContext = createContext<Delete | null>(null);
export const useAnnotationDelete = () => useContext(AnnotationDeleteContext);

export function QuickAnnotationDelete({ annotation, disabled }: { annotation: Annotation; disabled?: boolean }) {
  const remove = useAnnotationDelete();
  if (!remove) return null;
  const label = annotation.content.trim() || !annotation.text_selection ? '删除批注' : '删除高亮';
  return <Button variant="ghost" size="icon-xs" type="button" disabled={disabled} aria-label={label}
    title={label + '（可撤销）'} className="shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
    onClick={event => { event.stopPropagation(); remove(annotation.annotation_id); }}>
    <Trash2 size={13} aria-hidden />
  </Button>;
}

type Options = {
  entryId: string;
  annotations: Annotation[];
  onDeleteAnnotation: (entryId: string, id: AnnotationId) => Promise<Annotation[]>;
  setAnnotations: (next: Annotation[]) => void;
  onDeleted?: (id: AnnotationId, next: Annotation[]) => void;
};

// Hide immediately. The notification owns the undo window, so closing an
// editor does not commit a delete and undo never needs to recreate an ID.
export function useAnnotationRemoval({ entryId, annotations, onDeleteAnnotation, setAnnotations, onDeleted }: Options) {
  const { notify, dismiss } = useToast();
  const pending = useRef(new Set<string>());
  const [revision, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const queue = useRef(Promise.resolve());
  const current = useRef({ entryId, onDeleted });
  current.current = { entryId, onDeleted };
  const visible = useMemo(() => pending.current.size
    ? annotations.filter(item => !pending.current.has(JSON.stringify([entryId, item.annotation_id])))
    : annotations, [annotations, entryId, revision]);

  const scheduleDelete: Delete = id => {
    const key = JSON.stringify([entryId, id]);
    if (pending.current.has(key)) return;
    pending.current.add(key);
    refresh(n => n + 1);
    const item = annotations.find(annotation => annotation.annotation_id === id);
    const release = () => {
      if (pending.current.delete(key)) refresh(n => n + 1);
    };
    let settled = false;
    const undo = () => {
      if (settled) return;
      settled = true;
      release();
    };
    const toastId = notify({
      title: item?.text_selection && !item.content.trim() ? '高亮即将删除' : '批注即将删除',
      description: (item?.content.trim() || item?.text_selection?.text || '').slice(0, 64),
      action: <Button size="xs" type="button" variant="outline"
        onClick={() => { undo(); dismiss(toastId); }}>撤销</Button>,
      durationMs: 5200, showProgress: true, onDismiss: undo,
      onExpire: () => {
        if (settled) return;
        settled = true;
        // Each mutation returns a full snapshot. Apply rapid deletions in order.
        queue.current = queue.current.then(async () => {
          setBusy(true);
          try {
            const next = await onDeleteAnnotation(entryId, id);
            if (current.current.entryId === entryId) {
              setAnnotations(next);
              current.current.onDeleted?.(id, next);
            }
          } catch (error) {
            notify({ tone: 'danger', title: '删除批注失败', description: error instanceof Error ? error.message : String(error) });
          } finally {
            release();
            setBusy(false);
          }
        });
      },
    });
  };
  return { scheduleDelete, visible, busy };
}

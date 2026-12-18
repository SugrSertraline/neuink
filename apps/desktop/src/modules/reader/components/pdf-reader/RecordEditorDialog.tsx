import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { UnsavedSegmentChangesDialog } from './UnsavedSegmentChangesDialog';

type Props = {
  title: string;
  dirty: boolean;
  busy: boolean;
  saveDisabledReason?: string;
  onClose: () => void;
  onDiscard: () => void;
  onSave: () => Promise<boolean>;
  children: ReactNode;
};

export function RecordEditorDialog({ title, dirty, busy, saveDisabledReason, onClose, onDiscard, onSave, children }: Props) {
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  const [trigger] = useState(() => document.activeElement);
  const saving = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Rich text and annotation inputs may mount after draft recovery.
    const frame = requestAnimationFrame(() => {
      const root = body.current;
      if (root && !root.contains(document.activeElement)) {
        root.querySelector<HTMLElement>('textarea:not(:disabled), [contenteditable=true]')?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const close = () => {
    if (busy || saving.current) return;
    if (dirty) setConfirm(true);
    else onClose();
  };
  const save = async () => {
    if (saving.current || busy || !dirty || saveDisabledReason) return;
    saving.current = true;
    setFailed(false);
    setConfirm(false);
    try {
      if (!await onSave()) setFailed(true);
    } catch {
      setFailed(true);
    } finally { saving.current = false; }
  };
  return <Dialog open onOpenChange={open => { if (!open && !confirm) close(); }}>
    <DialogContent layout="bounded" closeDisabled={busy} aria-describedby={undefined}
      className="max-w-[46rem] gap-0 bg-card p-0 shadow-xl sm:max-w-[46rem]"
      onOpenAutoFocus={event => {
        const input = (event.currentTarget as HTMLElement).querySelector<HTMLElement>('textarea, [contenteditable=true]');
        if (input) { event.preventDefault(); input.focus({ preventScroll: true }); }
      }}
      onCloseAutoFocus={event => {
        if (trigger instanceof HTMLElement && trigger.isConnected) {
          event.preventDefault();
          trigger.focus({ preventScroll: true });
        }
      }}
      onKeyDown={event => {
        event.stopPropagation();
        if (confirm || event.nativeEvent.isComposing || event.defaultPrevented) return;
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          void save();
        }
      }}>
      <DialogTitle className="sr-only">{title}</DialogTitle>
      <DialogBody className="overflow-hidden [scrollbar-gutter:auto]"><div className="h-full min-h-0" ref={body}>{children}</div></DialogBody>
      <div className="flex shrink-0 items-center justify-end gap-3 border-t border-border px-4 py-2">
        {saveDisabledReason || failed
          ? <span role="alert" className="mr-auto text-xs text-destructive">{saveDisabledReason ?? '保存未完成，编辑内容已保留'}</span>
          : <span className="mr-auto hidden text-xs text-muted-foreground @sm/dialog:inline">Ctrl + S 保存</span>}
        {dirty && <Button size="sm" variant="outline" disabled={busy} onClick={close}>取消编辑</Button>}
        <Button size="sm" aria-keyshortcuts="Control+S Meta+S" disabled={busy || !dirty || Boolean(saveDisabledReason)} onClick={() => void save()}>{busy ? '保存中…' : '保存'}</Button>
      </div>
      <UnsavedSegmentChangesDialog open={confirm} busy={busy} saveDisabledReason={saveDisabledReason} onCancel={() => setConfirm(false)}
        onDiscard={onDiscard} onSave={() => void save()} />
    </DialogContent>
  </Dialog>;
}

import { useEffect, useRef, useState } from 'react';
import { BookOpen, FileText, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import { readReadingState } from '@/shared/ipc/workspaceApi';
import { subscribeReadingStateUpdated } from '@/shared/lib/readingStateEvents';
import type { EntryReadingState, ReadingMode } from '@/shared/types/domain';
import { useTabVisible } from './RetainedReaderTab';

// Read only this paper. A newer reader event always wins over the initial disk snapshot.
function useReadingPosition(root: string | null, entry: LibraryEntry) {
  const visible = useTabVisible();
  const [position, setPosition] = useState<EntryReadingState | null>(null);
  useEffect(() => {
    if (!root || !visible) return;
    let updated = false;
    const stop = subscribeReadingStateUpdated(state => {
      if (state.entry_id !== entry.id) return;
      updated = true;
      setPosition(state);
    });
    void readReadingState(root, entry.id).then(state => {
      if (!updated && state?.entry_id === entry.id) setPosition(state);
    }).catch(() => { /* Original PDF remains usable without a reading history. */ });
    return () => { updated = true; stop(); };
  }, [root, entry.id, entry.pdfContentHash, visible]);
  if (position?.entry_id !== entry.id || position.current_page_idx === null || position.current_page_idx < 0 ||
      position.current_page_idx >= position.page_count) return null;
  return position;
}

type Parse = (id: string) => Promise<void> | void;
export function EntryReadingAction({ root, entry, onOpen, onStart, onRetry }: {
  root: string | null; entry: LibraryEntry; onOpen: (mode: ReadingMode) => void;
  onStart?: Parse; onRetry?: Parse;
}) {
  const position = useReadingPosition(root, entry);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const retry = entry.status === 'Failed';
  const parse = retry ? onRetry : entry.status === 'Not started' || entry.status === 'Canceled' ? onStart : undefined;
  const processing = ['Queued', 'Uploading', 'Parsing'].includes(entry.status);
  const mode = entry.status === 'Parsed' && position?.mode === 'reflow' ? 'reflow' : 'pdf';
  const page = position ? position.current_page_idx! + 1 : 0;
  const submit = async () => {
    if (lock.current || !parse) return;
    lock.current = true; setBusy(true); setError('');
    try { await parse(entry.id); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { lock.current = false; setBusy(false); }
  };
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-3">
      {parse && <Button size="sm" disabled={busy} onClick={() => void submit()}>
        {busy ? <Loader2 className="animate-spin" /> : retry ? <RotateCcw /> : <FileText />}
        {retry ? '重试解析' : '开始解析'}
      </Button>}
      <Button size="sm" variant={parse ? 'outline' : 'default'} onClick={() => onOpen(mode)}>
        {position ? <BookOpen /> : <FileText />}{position ? '继续阅读' : '打开 PDF'}
      </Button>
      {position && <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Progress aria-label="上次阅读位置" className="w-20" value={page / position.page_count * 100} />
        <span>上次读到第 {page} 页，共 {position.page_count} 页{mode === 'reflow' ? ' · 重排视图' : ''}</span>
      </div>}
      {processing && <span role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" />
        {entry.status === 'Queued' ? '等待解析' : entry.status === 'Uploading' ? '正在上传' : '正在解析'}
        {entry.progress > 0 && entry.progress < 100 ? ` ${Math.round(entry.progress)}%` : ''}
      </span>}
    </div>
    {(error || (entry.status === 'Failed' && entry.parseMessage)) && <p role="alert" className="break-all text-xs text-destructive">{error || entry.parseMessage}</p>}
  </div>;
}

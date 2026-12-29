import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { ToastContext } from '@/shared/hooks/useToast';
import { sourceQuoteMatch } from './sourceQuoteMatch';
import { readSegmentContent } from '@/shared/ipc/assistantApi';
import type { CardSource } from '@/shared/ipc/ideationApi';
import type { SourceLinkOpenTarget } from '@/modules/notes/editor/SourceLinkNode';

/** Keep a snapshot visible even when the source has been reparsed or removed. */
export function SourceEvidence({ root, entryId, source, onOpen, available = true, expanded = false }: {
  root: string; entryId: string; source: CardSource; onOpen?: (target: SourceLinkOpenTarget) => void; available?: boolean; expanded?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const toast = useContext(ToastContext);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  useLayoutEffect(() => {
    setBusy(false); setError(null); setNotice(null);
    return () => { request.current++; };
  }, [root, entryId, source.segment_uid, source.page_idx, source.quote, available]);
  const open = async () => {
    if (!onOpen || busy || !available) return;
    const token = ++request.current;
    setBusy(true); setError(null); setNotice(null);
    try {
      const current = await readSegmentContent({ root, entryId, segmentUid: source.segment_uid });
      if (request.current !== token) return;
      const match = sourceQuoteMatch(current.text, source.quote);
      if (match === 'missing') throw new Error('来源内容已变化，请重新整理并核对原文。');
      if (match === 'multiple') {
        const message = '该摘录在段落中出现多处，已定位到所在段落。';
        if (toast) toast.notify({ title: message, tone: 'info' });
        else setNotice(message);
      }
      onOpen({ sourceEntryId: entryId, page: current.page_idx + 1, segmentUid: current.segment_uid });
    } catch (caught) {
      if (request.current === token) setError(caught instanceof Error ? caught.message : '来源片段不可用，请打开论文核对。');
    } finally { if (request.current === token) setBusy(false); }
  };
  return <div className="mt-2 text-xs"><p className={expanded ? 'whitespace-pre-wrap break-words text-muted-foreground' : 'line-clamp-3 text-muted-foreground'}>{source.quote || '无原文摘录'}</p>
    <button className="underline" disabled={!onOpen || !available || busy} onClick={() => void open()}>{busy ? '正在核对来源…' : `核对原文 · 第 ${source.page_idx + 1} 页`}</button>
    {notice && <p role="status" className="text-muted-foreground">{notice}</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </div>;
}

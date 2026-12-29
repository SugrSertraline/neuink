import { CloudPlot, CloudPreview } from './CloudPlot';
import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { readPdfReader } from '@/shared/ipc/workspaceApi';
import type { EntryReadingState } from '@/shared/types/domain';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import { formatLocalDate } from '@/modules/reader/components/libraryReading';
import type { TermCounts, rankPaperTerms } from './paperTerms';

type Terms = ReturnType<typeof rankPaperTerms>;
const cache = new Map<string, TermCounts>();
const ranges = [1, 7, 30];

export function PaperWordCloud({ root, active, date, entries, states, onOpenEntry, preview, onExpand }: {
  preview: boolean; onExpand: () => void;
  root: string; active: boolean; date: string; entries: LibraryEntry[];
  states: Record<string, EntryReadingState>; onOpenEntry: (id: string) => void;
}) {
  const [days, setDays] = useState(7);
  const [retry, setRetry] = useState(0);
  const [selected, select] = useState('');
  const [result, setResult] = useState<{ key: string; terms: Terms; failed: number }>();
  const papers = useMemo(() => {
    const start = new Date(date + 'T12:00:00');
    start.setDate(start.getDate() - days + 1);
    const since = formatLocalDate(start);
    return entries.filter(entry => entry.status === 'Parsed' && !!entry.pdfFileName &&
      Object.entries(states[entry.id]?.daily_active_ms ?? {}).some(([day, ms]) => day >= since && day <= date && ms > 0));
  }, [entries, states, days, date]);
  const key = JSON.stringify(papers.map(p => [p.id, p.pdfContentHash, p.updatedAt]));
  useEffect(() => {
    if (!active || key === '[]') return;
    const docs: [string, string | null, string][] = JSON.parse(key);
    let stopped = false;
    let worker: Worker | undefined;
    const run = async () => {
      const thread = new Worker(new URL('./paperTerms.worker.ts', import.meta.url), { type: 'module' });
      worker = thread;
      const send = <T,>(data: unknown) => new Promise<T>((resolve, reject) => {
        thread.onmessage = e => resolve(e.data);
        thread.onerror = reject;
        thread.postMessage(data);
      });
      let failed = 0;
      for (const doc of docs) {
        if (stopped) return;
        const [id] = doc;
        const cacheKey = JSON.stringify([root, ...doc]);
        const cached = cache.get(cacheKey);
        if (cached) { await send({ id, counts: cached }); continue; }
        // Read serially and send only parsed PDF passages to the local worker.
        const reader = await readPdfReader(root, id, true).catch(() => null);
        if (stopped) return;
        if (!reader) { failed++; continue; }
        const passages = reader.segments.filter(s => s.segment_type === 'paragraph' || s.segment_type === 'heading')
          .map(({ segment_type, text, markdown }) => ({ segment_type, text, markdown }));
        const counts = await send<TermCounts>({ id, passages });
        if (stopped) return;
        cache.set(cacheKey, counts);
        if (cache.size > 48) cache.delete(cache.keys().next().value!);
      }
      const terms = await send<Terms>(null);
      if (!stopped) setResult({ key, terms, failed });
    };
    const timer = setTimeout(() => {
      void run().catch(() => {
        if (!stopped) setResult({ key, terms: [], failed: docs.length });
      }).finally(() => worker?.terminate());
    }, 250);
    return () => { stopped = true; clearTimeout(timer); worker?.terminate(); };
  }, [active, root, key, retry]);
  const current = result?.key === key ? result : undefined;
  const terms = current?.terms ?? [];
  const detail = terms.find(item => item.word === selected);
  if (preview) return <Button variant="plain" aria-label="放大查看论文词云" onClick={onExpand}
    className="reading-chart-preview relative block h-full w-full min-w-0 whitespace-normal rounded-lg p-2 text-left text-foreground hover:bg-muted/60 @min-[600px]/trends:p-3">
    <span className="reading-chart-title mb-2 block text-xs font-medium">论文词云</span>
    {terms.length ? <CloudPreview terms={terms} /> : <span className="flex h-12 items-center justify-center text-xs text-muted-foreground">
      {!papers.length ? '暂无论文' : !current ? '统计中…' : current.failed ? '查看详情' : '暂无高频词'}
    </span>}
  </Button>;
  return <div className="min-w-0 space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="reading-chart-title text-sm font-medium">论文词云</h3>
      <div role="group" aria-label="词云统计范围" className="flex max-w-full flex-wrap rounded-md bg-muted p-0.5">
        {ranges.map(n => <Button key={n} data-cloud-range size="xs" type="button" variant="ghost" aria-pressed={days === n}
          className="aria-pressed:bg-background aria-pressed:shadow-sm" onClick={() => { setDays(n); select(''); }}>
          {n === 1 ? '当日' : '近 ' + n + ' 天'}
        </Button>)}
      </div>
    </div>
    <div className="py-1 text-xs text-muted-foreground">
      {!papers.length ? <p>这段时间没有读过已解析的 PDF。</p> :
        !current ? <p role="status" className="flex items-center gap-2"><Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />正在统计 PDF 正文词频…</p> : <>
          {current.failed > 0 && <p role="alert" className="text-destructive">{current.failed} 篇未能统计
            <Button size="xs" variant="ghost" onClick={() => { setResult(undefined); setRetry(n => n + 1); }}>重试</Button></p>}
          {terms.length ? <>
            <p>读过的 {papers.length - current.failed} 篇 PDF · 全文词频越高，字号越大 · 点击查看来源</p>
            <CloudPlot terms={terms} selected={selected} onSelect={select} />
            {detail && <div className="space-y-1 border-t pt-2">
              <p className="font-medium text-foreground">{detail.word} · {detail.count} 次 · {detail.sources.length} 篇</p>
              <div className="max-h-40 overflow-y-auto overscroll-contain">
                {detail.sources.map(({ id, hits }) => <Button key={id} size="sm" variant="ghost"
                  className="flex w-full justify-between text-xs" onClick={() => onOpenEntry(id)}>
                  <span className="truncate">{papers.find(p => p.id === id)?.title}</span><span>{hits} 次</span>
                </Button>)}
              </div>
            </div>}
          </> : current.failed < papers.length && <p>正文中还没有可显示的重复词。</p>}
        </>}
    </div>
  </div>;
}

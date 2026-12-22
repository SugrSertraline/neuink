import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cloudAccount } from '@/shared/ipc/cloudAccountApi';

type Item = { id: string; kind: string; title: string; parent_title: string; revision: number; deleted: boolean;
  fields: Record<string, string>; resources: { name: string; hash: string; size: number }[] };
type Contents = { revision: number; items: Item[]; attachment_bytes: number; attachment_count: number };
const labels: Record<string, string> = { entry: '论文', note: '笔记', annotation: '批注', tag: '标签', segment_note: '片段笔记',
  card: '研究摘录', board: '研究资料', translation: '译文', fold: '阅读详略', parse_snapshot: '阅读快照' };
const bytes = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`;

const PAGE_SIZE = 50;

/** Read the server snapshot only while this library pane is open. */
export function LibraryCloudContents({ root, onBack }: { root: string; onBack: () => void }) {
  const [data, setData] = useState<Contents | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Item | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let closed = false;
    setData(null); setSelected(null); setError(''); setPage(0);
    queueMicrotask(async () => {
      if (closed) return;
      try {
        const snapshot = await cloudAccount<Contents>({ action: 'sync_cloud_contents', root });
        if (!closed) setData(snapshot);
      } catch (e) {
        if (closed) return;
        const message = typeof e === 'string' && e ? e : '读取失败，请检查网络和账户同步设置。';
        setError(/请先绑定资料库|请先登录/.test(message) ? '请在“设置 → 账户与同步”登录并绑定当前资料库后重试。' : message);
      }
    });
    return () => { closed = true; };
  }, [root, attempt]);
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [kind, page, query]);
  const counts = useMemo(() => {
    const count = new Map<string, number>();
    for (const item of data?.items ?? []) {
      const key = item.deleted ? 'deleted' : item.kind;
      count.set(key, (count.get(key) ?? 0) + 1);
    }
    return count;
  }, [data]);
  const rows = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return (data?.items ?? []).filter(item =>
      (kind === 'deleted' ? item.deleted : !item.deleted && (kind === 'all' || item.kind === kind)) &&
      (!search || [item.title, item.parent_title, item.id].some(value => value?.toLocaleLowerCase().includes(search))));
  }, [data, query, kind]);
  const pageRows = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  return <section aria-label="云端内容" className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-card text-sm"
    onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !selected && !query && event.currentTarget.contains(event.target as Node)) {
        event.stopPropagation(); onBack();
      }
    }}>
    <header data-material="workspace-heading" className="flex shrink-0 flex-wrap items-center gap-3 border-b px-3 py-2">
      <Button type="button" autoFocus size="sm" variant="outline" onClick={onBack}><ArrowLeft aria-hidden size={14} />返回条目库</Button>
      <h1 className="font-semibold">云端内容</h1>
      <span className="text-xs text-muted-foreground">只读 · 不会更改本地资料</span>
      {data && <span className="ml-auto text-xs tabular-nums text-muted-foreground">附件 {data.attachment_count} 个 · {bytes(data.attachment_bytes)}</span>}
    </header>
    {error ? <div role="alert" className="flex flex-wrap items-center gap-2 p-4">
      <span className="break-words text-destructive">{error}</span>
      <Button size="sm" variant="outline" onClick={() => { setError(''); setAttempt(value => value + 1); }}>重试</Button>
    </div> : !data ? <p role="status" className="flex items-center gap-2 p-4 text-muted-foreground">
      <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />正在读取云端清单…
    </p> : <>
      <div data-material="workspace-toolbar" className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
        <SearchInput label="搜索云端内容" placeholder="搜索标题、所属论文或标识" className="min-w-36 max-w-80 flex-1"
          value={query} onValueChange={value => { setQuery(value); setPage(0); }} />
        <Select value={kind} onValueChange={value => { setKind(value); setPage(0); }}>
          <SelectTrigger aria-label="云端内容类型" className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent viewportAligned>
            <SelectItem value="all">全部内容</SelectItem>
            {Object.entries(labels).map(([value, label]) => counts.has(value) &&
              <SelectItem key={value} value={value}>{label}（{counts.get(value)}）</SelectItem>)}
            {counts.has('deleted') && <SelectItem value="deleted">已删除记录（{counts.get('deleted')}）</SelectItem>}
          </SelectContent>
        </Select>
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">{rows.length} 项</span>
      </div>
      <div ref={scroll} className="min-h-0 flex-1 overflow-auto overscroll-contain [&>[data-slot=table-container]]:overflow-visible" tabIndex={0} aria-label="云端清单">
        {!rows.length ? <p className="py-8 text-center text-muted-foreground">{query.trim() ? '没有匹配的云端内容' : '云端资料库暂无内容'}</p> :
          <Table className="w-full table-fixed">
            <TableHeader className="sticky top-0 z-[1] bg-muted">
              <TableRow><TableHead>名称 / 所属论文</TableHead><TableHead className="w-28 text-center">类型</TableHead>
                <TableHead className="w-20 text-center">附件</TableHead></TableRow>
            </TableHeader>
            <TableBody>{pageRows.map(item => <TableRow key={item.id}>
              <TableCell>
                <Button variant="link" size="sm" className="h-auto max-w-full justify-start px-0 text-foreground"
                  title={item.title} aria-label={`查看 ${item.title || item.id}`} onClick={() => setSelected(item)}>
                  <span className="truncate">{item.title || item.id}</span>
                </Button>
                {item.parent_title && item.title !== item.parent_title && <p className="truncate text-xs text-muted-foreground" title={item.parent_title}>{item.parent_title}</p>}
              </TableCell>
              <TableCell className="text-center text-xs">{item.deleted ? '已删除 · ' : ''}{labels[item.kind] ?? item.kind}</TableCell>
              <TableCell className="text-center tabular-nums">{item.resources.length || '—'}</TableCell>
            </TableRow>)}</TableBody>
          </Table>}
      </div>
      {rows.length > PAGE_SIZE && <footer className="flex shrink-0 items-center justify-end gap-2 border-t px-3 py-2">
        <span className="text-xs tabular-nums">第 {page + 1} / {Math.ceil(rows.length / PAGE_SIZE)} 页</span>
        <Button size="sm" variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>上一页</Button>
        <Button size="sm" variant="outline" disabled={(page + 1) * PAGE_SIZE >= rows.length} onClick={() => setPage(page + 1)}>下一页</Button>
      </footer>}
      <Dialog open={!!selected} onOpenChange={value => { if (!value) setSelected(null); }}>
      {selected && <DialogContent layout="bounded" closeLabel="关闭详情" className="h-auto max-h-[calc(100%-2rem)]">
        <DialogHeader><DialogTitle className="break-all">{selected.title || selected.id}</DialogTitle><DialogDescription>云端保存的元信息与附件清单，只读查看。</DialogDescription></DialogHeader>
        <DialogBody className="space-y-2 text-sm">
        <p className="break-all text-xs text-muted-foreground">{labels[selected.kind] ?? selected.kind} · 云端版本 {selected.revision} · {selected.id}</p>
        {selected.deleted && <p>此内容已在云端删除。这里展示删除记录，不代表仍可下载原文件。</p>}
        {Object.entries(selected.fields).map(([name, value]) => <div key={name}><p className="text-xs text-muted-foreground">{name}</p><p className="whitespace-pre-wrap break-words">{value}</p></div>)}
        {selected.resources.length > 0 && <><h4 className="font-medium">云端附件清单</h4>{selected.resources.map(file => <p key={file.name} className="break-all text-xs">{file.name} · {bytes(file.size)}</p>)}</>}
        {!selected.deleted && !selected.resources.length && <p className="text-xs text-muted-foreground">此项没有独立附件。</p>}
        </DialogBody>
      </DialogContent>}
      </Dialog>
    </>}
  </section>;
}

import { open } from '@tauri-apps/plugin-dialog';
import { ChevronDown, CopyPlus, Download, FilePlus2, FolderOpen, Loader2, Replace, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useToast } from '@/shared/hooks/useToast';
import type { LibraryEntry } from './LibrarySidebar';

export type EntryPdfHandlers = {
  onFetchPdf?: (entryId: string) => Promise<void> | void;
  onAttachPdf?: (entryId: string, path: string) => Promise<void> | void;
  onCreatePdfVersion?: (entryId: string, path: string) => Promise<void> | void;
  onImportMineruClientResult?: (entryId: string, path: string) => Promise<unknown> | unknown;
  onReparsePdf?: (entryId: string) => Promise<void> | void;
  /** Replaces the reading PDF after the caller verifies it against the MinerU origin. */
  onReplaceReadingPdf?: (entryId: string, path: string) => Promise<unknown> | unknown;
};

export function EntryPdfActions({ entry, onFetchPdf, onAttachPdf, onCreatePdfVersion, onImportMineruClientResult, onReparsePdf, onReplaceReadingPdf }: EntryPdfHandlers & { entry: LibraryEntry }) {
  const { notify } = useToast();
  const [action, setAction] = useState<'fetch' | 'pdf' | 'import' | 'replace' | 'reparse' | null>(null);
  const [dialog, setDialog] = useState<'import' | 'replace' | 'reparse' | null>(null);
  const [path, setPath] = useState('');
  const [error, setError] = useState('');
  const busy = useRef(false);
  const live = useRef(true);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const parsed = entry.status === 'Parsed';
  const latestStatus = useRef(entry.status);
  useEffect(() => { latestStatus.current = entry.status; }, [entry.status]);
  const processing = ['Queued', 'Uploading', 'Parsing'].includes(entry.status);
  const canReplace = parsed && entry.pdfContentHash && onReplaceReadingPdf;
  const canReparse = parsed && onReparsePdf;
  const canImport = !processing && onImportMineruClientResult;

  function show(next: typeof dialog, file = '') {
    setError('');
    setPath(file);
    setDialog(next);
  }
  async function run(kind: NonNullable<typeof action>, task: () => Promise<unknown>) {
    if (busy.current) return;
    busy.current = true;
    setAction(kind);
    setError('');
    try { await task(); }
    catch (e) { if (live.current) setError(e instanceof Error ? e.message : String(e)); }
    finally { busy.current = false; if (live.current) setAction(null); }
  }
  function choosePdf(replace = false) {
    void run(replace ? 'replace' : 'pdf', async () => {
      const selected = await open({ multiple: false, directory: false, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (typeof selected !== 'string' || !live.current) return;
      if (replace) show('replace', selected);
      else if (entry.pdfFileName) await onCreatePdfVersion?.(entry.id, selected);
      else await onAttachPdf?.(entry.id, selected);
    });
  }
  async function importResult(selected: string) {
    if (!canImport) return;
    await canImport(entry.id, selected);
    if (live.current) {
      notify({ title: '已导入解析结果', tone: 'success' });
      show(null);
    }
  }
  function chooseResult(directory: boolean) {
    void run('import', async () => {
      const selected = await open(directory ? { multiple: false, directory: true } : {
        multiple: false, directory: false, filters: [{ name: 'MinerU 客户端结果', extensions: ['zip', 'rar'] }],
      });
      if (typeof selected !== 'string' || !live.current) return;
      setPath(selected);
      // The queue may have finished while the native picker was open.
      if (entry.status === 'Not started' && latestStatus.current === 'Not started') await importResult(selected);
    });
  }
  function confirm() {
    if (!dialog) return;
    void run(dialog, async () => {
      if (dialog === 'reparse' && canReparse) {
        await canReparse(entry.id);
        if (live.current) notify({ title: '已加入解析队列', description: '可在条目库的解析队列中查看进度。' });
      } else if (dialog === 'replace' && canReplace && path) {
        await canReplace(entry.id, path);
        if (live.current) notify({ title: '已替换阅读 PDF', description: '解析结果与阅读进度已保留，阅读器会加载新 PDF。', tone: 'success' });
      } else if (dialog === 'import' && path) return importResult(path);
      else return;
      if (live.current) show(null);
    });
  }
  const loading = action !== null;
  const warning = error && <p role="alert" className="max-w-full text-sm text-destructive [overflow-wrap:anywhere]">{error}</p>;
  if (!entry.pdfFileName) return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {onFetchPdf && <Button size="sm" disabled={loading} onClick={() => void run('fetch', async () => onFetchPdf(entry.id))}>
        {action === 'fetch' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
        {action === 'fetch' ? '正在获取 PDF…' : '获取 PDF'}
      </Button>}
      {onAttachPdf && <Button variant={onFetchPdf ? 'outline' : 'default'} size="sm" disabled={loading} onClick={() => choosePdf()}>
        {action === 'pdf' ? <Loader2 size={14} className="animate-spin" /> : <FilePlus2 size={14} />}上传 PDF
      </Button>}
    </div>
    {action === 'fetch' && <p role="status" className="text-xs text-muted-foreground">正在查找可下载的原文，可切换页面，在任务列表中查看结果。</p>}
    {warning}
  </div>;

  const applicable = dialog === 'replace' ? canReplace : dialog === 'reparse' ? canReparse : canImport;
  const hasMenu = canReplace || canReparse || canImport || onCreatePdfVersion;
  const needsFile = dialog === 'import' && !path;
  return <div className="min-w-0 space-y-2">
    {hasMenu && <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button ref={trigger} variant="outline" size="xs" disabled={loading}>
          {loading && <Loader2 size={13} className="animate-spin" />}管理文件<ChevronDown size={13} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" viewportAligned>
        {canReparse && <DropdownMenuItem onSelect={() => show('reparse')}><RotateCcw />重新解析 PDF</DropdownMenuItem>}
        {canImport && <DropdownMenuItem onSelect={() => show('import')}><FolderOpen />导入已有解析结果</DropdownMenuItem>}
        {canReplace && <DropdownMenuItem onSelect={() => choosePdf(true)}><Replace />替换阅读 PDF</DropdownMenuItem>}
        {onCreatePdfVersion && <DropdownMenuItem onSelect={() => choosePdf()}><CopyPlus />用新版 PDF 新建条目</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>}
    {!dialog && warning}
    <Dialog open={dialog !== null} onOpenChange={value => { if (!value && !busy.current) show(null); }}>
      <DialogContent className="max-w-md" closeDisabled={loading} onCloseAutoFocus={event => {
        if (trigger.current) { event.preventDefault(); trigger.current.focus(); }
      }}>
        <DialogHeader>
          <DialogTitle>{dialog === 'reparse' ? '确认重新解析' : dialog === 'replace' ? '替换阅读 PDF' : '导入已有解析结果'}</DialogTitle>
          <DialogDescription>{dialog === 'reparse' ? '将重新调用解析服务并覆盖现有解析结果，原有片段及其关联可能发生变化。'
            : dialog === 'replace' ? '将替换当前阅读原件，保留 MinerU 解析、笔记和阅读进度。'
            : parsed ? '导入同一篇论文的 MinerU 结果将覆盖当前解析，原有片段及其关联可能发生变化。PDF 文件保持不变。'
            : '选择同一篇论文的 MinerU 解析结果。PDF 文件保持不变。'}</DialogDescription>
        </DialogHeader>
        {path && <div className="flex items-center gap-2">
          <p className="min-w-0 break-all text-sm" title={path}>已选择：{path.split(/[\\/]/).pop()}</p>
          {dialog === 'import' && applicable && <Button size="xs" variant="ghost" disabled={loading} onClick={() => show('import')}>重选</Button>}
        </div>}
        {!applicable && !loading && <p role="alert" className="text-sm text-destructive">条目的解析状态已变化，请关闭后重新选择操作。</p>}
        {needsFile && applicable && <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={loading} onClick={() => chooseResult(false)}><FilePlus2 />选择 ZIP / RAR</Button>
          <Button variant="outline" size="sm" disabled={loading} onClick={() => chooseResult(true)}><FolderOpen />选择文件夹</Button>
        </div>}
        {warning}
        <DialogFooter>
          <Button variant="outline" disabled={loading} onClick={() => show(null)}>取消</Button>
          {!needsFile && <Button disabled={loading || !applicable} variant={dialog === 'reparse' || (dialog === 'import' && parsed) ? 'destructive' : 'default'} onClick={confirm}>
            {loading && <Loader2 size={14} className="animate-spin" />}
            {dialog === 'replace' ? '确认替换' : dialog === 'reparse' ? '确认重新解析' : parsed ? '确认覆盖并导入' : '导入解析结果'}
          </Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}

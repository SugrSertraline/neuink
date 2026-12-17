import { useEffect, useMemo, useState } from 'react';
import { ClipboardCopy } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import type { SourceSegment } from '@/shared/types/domain';
import { normalizeBbox } from './readerUtils';
import { pdfVisualText, visualTableText } from './visualText';

export function VisualTextDialog({ segment, pdf, requestPdf, pdfError, retryPdf, onClose }: {
  segment: SourceSegment; pdf: PDFDocumentProxy | null; onClose: () => void;
  requestPdf?: () => void; pdfError?: string | null; retryPdf?: () => void;
}) {
  const table = useMemo(() => visualTableText(segment), [segment]);
  const [headers, ...rows] = useMemo(() => table ? table.split('\n').map(line => line.split('\t')) : [], [table]);
  const [result, setResult] = useState<{ text: string; failed?: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState<'ok' | 'error' | null>(null);
  useEffect(() => {
    window.addEventListener('neuink:reader-surface-change', onClose);
    return () => window.removeEventListener('neuink:reader-surface-change', onClose);
  }, [onClose]);
  useEffect(() => {
    if (table) return;
    setResult(null);
    if (!normalizeBbox(segment.bbox)) { setResult({ text: '' }); return; }
    if (!pdf) {
      if (pdfError || !requestPdf) setResult({ text: '', failed: true });
      else requestPdf();
      return;
    }
    let active = true;
    pdfVisualText(pdf, segment).then(text => {
      if (active) setResult({ text });
    }, () => { if (active) setResult({ text: '', failed: true }); });
    return () => { active = false; };
  }, [pdf, segment, table, requestPdf, pdfError, attempt]);
  const text = table || result?.text;
  const copy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied('ok');
    } catch {
      setCopied('error');
    }
  };
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent layout="bounded" className="h-[min(26rem,calc(100%-2rem))]"
      onClick={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}
      onMouseMove={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      <DialogHeader>
        <DialogTitle>图中文字</DialogTitle>
        <DialogDescription>第 {segment.page_idx + 1} 页 · {table
          ? '来自解析表格，复制后可粘贴到电子表格。'
          : '来自 PDF 文字层，排版和顺序请与原图核对。'}</DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col">
        {headers ? <Table aria-label="可复制的图中文字" tabIndex={0} className="select-text tabular-nums">
          <TableHeader className="sticky top-0 bg-muted">
            <TableRow>{headers.map((cell, index) => <TableHead key={index} scope="col">{cell}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>{rows.map((row, index) => <TableRow key={index}>
            {row.map((cell, column) => <TableCell key={column}>{cell}</TableCell>)}
          </TableRow>)}</TableBody>
        </Table> : text ? <Textarea readOnly aria-label="可复制的图中文字" value={text} wrap="off"
          className="min-h-0 flex-1 resize-none select-text whitespace-pre font-mono text-sm leading-relaxed [tab-size:8]" />
          : <div className="m-auto space-y-2 text-center text-sm text-muted-foreground">
            <p role="status">{!result ? '正在读取图中文字…' : result.failed ? '无法读取原 PDF 的文字层。'
              : '没有找到可提取的文字。纯图片中的文字需要先进行 OCR 识别。'}</p>
            {result?.failed && (pdf || retryPdf) && <Button variant="outline" size="sm"
              onClick={() => { if (!pdf) retryPdf?.(); setAttempt(value => value + 1); }}>重试</Button>}
          </div>}
      </DialogBody>
      {text && <DialogFooter className="items-center">
        <span role="status" className="mr-auto text-xs text-muted-foreground">{copied === 'ok' ? '已复制全部文字' :
          copied === 'error' ? '复制失败，请选中文字后按 Ctrl+C。' : '可划选部分文字，按 Ctrl+C 复制'}</span>
        <Button size="sm" type="button" onClick={copy}><ClipboardCopy aria-hidden />复制全部</Button>
      </DialogFooter>}
    </DialogContent>
  </Dialog>;
}

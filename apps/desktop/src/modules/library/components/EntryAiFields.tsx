import { useEffect, useRef, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { FieldDefinition } from '@/shared/ipc/fieldDefinitionsApi';
import { completeEntryFields, type FieldSuggestion } from './aiFieldCompletion';
import { displayFieldValue } from './venueRatings';
import { useDialogCompletion } from '@/shared/hooks/useDialogCompletion';

/** Dialog owns generation/selection; parent owns the editable draft and all persistence. */
export function EntryAiFields({ root, entryId, definitions, disabled, onApply }: {
  root: string | null; entryId: string; definitions: FieldDefinition[]; disabled?: boolean;
  onApply: (suggestions: FieldSuggestion[]) => number;
}) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const complete = useDialogCompletion(setOpen);
  const [rows, setRows] = useState<FieldSuggestion[]>([]), [selected, setSelected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState(''), [error, setError] = useState('');
  const [model, setModel] = useState('');
  const request = useRef<AbortController | null>(null);
  const stop = () => { request.current?.abort(); request.current = null; setBusy(false); };
  useEffect(() => { setOpen(false); setRows([]); stop(); return () => request.current?.abort(); }, [root, entryId]);
  const generate = async () => {
    if (!root || busy) return;
    const controller = new AbortController(); request.current = controller;
    setBusy(true); setModel(''); setError(''); setRows([]); setNotice('');
    try {
      const result = await completeEntryFields(root, entryId, definitions, controller.signal, setModel);
      if (controller.signal.aborted) return;
      setRows(result.suggestions); setSelected(new Set(result.suggestions.map(s => s.name)));
      setNotice(result.suggestions.length ? result.notice : '没有取得带依据的候选属性。请确认论文已解析，或使用在线查找属性。');
    } catch { if (!controller.signal.aborted) setError('AI 属性补全未完成，请检查属性补全模型与网络配置后重试。'); }
    finally { if (request.current === controller) { request.current = null; setBusy(false); } }
  };
  return <><Button size="sm" variant="outline" disabled={disabled || !root} onClick={() => { setRows([]); setNotice(''); setError(''); setModel(''); setOpen(true); }}><Sparkles size={14} />AI 补全属性</Button>
    <Dialog open={open} onOpenChange={value => { if (!value) stop(); setOpen(value); }}><DialogContent layout="bounded" className="max-w-2xl">
      <DialogHeader><DialogTitle>AI 补全论文属性</DialogTitle><DialogDescription>将论文正文片段发送给属性补全模型；等级核查使用已配置的联网检索。候选值需核对，只填空白项，保存条目后才写入。CCF 等级与 JCR 分区是不同评价体系，不能互相换算。</DialogDescription></DialogHeader>
      <DialogBody className="space-y-3">
        <Button disabled={busy || disabled} onClick={() => void generate()}>{busy ? <><Loader2 size={14} className="animate-spin" />正在提取并核查…</> : '生成候选属性'}</Button>
        {model && <p className="break-words text-xs text-muted-foreground">本次使用 · {model}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="text-xs text-muted-foreground">{notice}</p>}
        {rows.map(row => <div key={row.name} className="space-y-1 border-b border-border py-2 text-sm">
          <label className="flex items-center gap-2"><Checkbox checked={selected.has(row.name)} onCheckedChange={value => setSelected(previous => { const next = new Set(previous); if (value) next.add(row.name); else next.delete(row.name); return next; })} />{row.name}：{displayFieldValue(row.value)}{row.year ? `（评价年份 ${row.year}）` : ''}</label>
          <p className="break-words text-xs text-muted-foreground">依据：{row.quote}</p><p className="break-all text-xs text-muted-foreground">来源：{row.source}</p>
        </div>)}
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={() => { stop(); setOpen(false); }}>{busy ? '取消生成' : '关闭'}</Button>
        <Button disabled={busy || disabled || !selected.size || !rows.length} onClick={() => {
          const count = onApply(rows.filter(row => selected.has(row.name)));
          if (count) complete(`已填入 ${count} 项草稿属性`, '请检查后保存条目。');
          else setNotice('没有可填充的空白项，已有值保持不变。');
        }}>填入选中属性</Button>
      </DialogFooter>
    </DialogContent></Dialog></>;
}


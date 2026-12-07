import { registerSegmentEditorCloseHandler, setSegmentEditorDirty } from '@/modules/reader/components/segmentEditorDirtyRegistry';
import { useEffect, useState } from 'react';
import type { CardKind, PaperCard } from '@/shared/ipc/ideationApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { compactCardLabels } from './cardPresentation';
import { cardTemplateText } from './cardTemplates';

export function PaperCardEditor({ card, isNew, busy, readOnly = false, error, onSave, onClose, selectionPreview }: {
  card: PaperCard; isNew: boolean; busy: boolean; readOnly?: boolean; error: string;
  onSave: (card: PaperCard, addToBasket?: boolean) => void; onClose: () => void;
  selectionPreview?: { canSave: boolean; quote: string; onCloseAutoFocus?: (event: Event) => void };
}) {
  const [title, setTitle] = useState(card.title), [body, setBody] = useState(card.body), [kind, setKind] = useState(card.kind);
  const dirty = title !== card.title || body !== card.body || kind !== card.kind;
  useEffect(() => {
    const owner = `paper-card:${card.entry_id}:${card.id}`;
    setSegmentEditorDirty('ideation', owner, dirty);
    const unregister = registerSegmentEditorCloseHandler('ideation', owner, { save: async () => false, discard: onClose });
    return () => { unregister(); setSegmentEditorDirty('ideation', owner, false); };
  }, [card.id, card.entry_id, dirty, onClose]);
  const close = () => { if (!busy) onClose(); };
  const saveDisabled = busy || readOnly || selectionPreview?.canSave === false || !title.trim() || !body.trim();
  const submit = (addToBasket = false) => {
    const content = body.trim();
    const label = kind === 'method' ? '抽象方法' : '抽象机制';
    onSave({
      ...card, title: title.trim(), kind,
      body: (kind === 'method' || kind === 'component') && !body.includes('**') ? `**${label}**：${content}` : content,
    }, addToBasket);
  };
  return <Dialog open onOpenChange={open => { if (!open) close(); }}><DialogContent layout="bounded" onCloseAutoFocus={selectionPreview?.onCloseAutoFocus} onPointerDownOutside={event => event.preventDefault()}>
    <DialogHeader><DialogTitle>{selectionPreview && card.origin === 'ai_reviewed' ? '核对提取的卡片' : isNew ? '新建论文卡片' : '编辑论文卡片'}</DialogTitle><DialogDescription>{selectionPreview ? '编辑卡片内容，确认后保存到论文卡片。' : '一张卡片只表达一个方法或观点。原文实例放在内容后面，已有来源会保留。'}</DialogDescription></DialogHeader>
    <DialogBody className="space-y-4">
      <label className="block space-y-2"><span>卡片名称</span><Input aria-label="卡片名称" value={title} maxLength={150} disabled={busy || readOnly} onChange={e => setTitle(e.target.value)} placeholder="例如：迁移教师知识降低推理成本" /></label>
      <Select value={kind} disabled={busy || readOnly} onValueChange={value => setKind(value as CardKind)}><SelectTrigger aria-label="卡片类型"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(compactCardLabels).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select>
      <div className="flex items-center justify-between"><span>卡片内容</span><Button size="sm" variant="ghost" disabled={busy || readOnly || Boolean(body.trim())} onClick={() => setBody(cardTemplateText(kind))}>填入模板</Button></div>
      <Textarea aria-label="卡片内容" value={body} maxLength={20000} disabled={busy || readOnly} className="min-h-64" onChange={e => setBody(e.target.value)} placeholder="先写抽象方法，再补充核心步骤、适用边界与原文实例。" />
      {selectionPreview && <blockquote className="whitespace-pre-wrap break-words border-l-2 pl-3 text-sm text-muted-foreground" aria-label="来源摘录">{selectionPreview.quote}</blockquote>}
      {selectionPreview && !selectionPreview.canSave && <p role="status" className="text-xs text-muted-foreground">卡片库尚不可用。</p>}
      {readOnly && <p role="status" className="text-xs text-muted-foreground">此论文正在扫描，扫描结束后可编辑草稿。</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </DialogBody>
    <DialogFooter className="flex-wrap">
      <Button variant="outline" disabled={busy} onClick={close}>取消</Button>
      {selectionPreview && <Button variant="outline" disabled={saveDisabled} onClick={() => submit(true)}>保存并加入篮子</Button>}
      <Button disabled={saveDisabled} onClick={() => submit()}>{busy ? '保存中…' : selectionPreview ? '确认保存' : '保存卡片'}</Button>
    </DialogFooter>
  </DialogContent></Dialog>;
}

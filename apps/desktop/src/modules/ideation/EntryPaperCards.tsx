import { Plus } from 'lucide-react';
import type { SourceLinkOpenTarget } from '@/modules/notes/editor/SourceLinkNode';
import { SourceEvidence } from './SourceEvidence';
import { PaperCardGroups } from './PaperCardGroups';
import { SearchInput } from '@/components/ui/search-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PaperCardEditor } from './PaperCardEditor';
import { changeDraftCard, clearDraftShadows, draftCleanupNotice, removePaperCard, reviewPaperCard, savePaperCardChange, upsertPaperCard } from './paperCardOperations';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { SourceSnapshotPreview } from '@/shared/components/SourceSnapshotPreview';
import { readIdeationDraft, type IdeationDraftSnapshot, type PaperCard } from '@/shared/ipc/ideationApi';
import { useIdeationContext } from './IdeationContext';
import { compactCardLabels } from './cardPresentation';
import { sameIdeationData } from './sameIdeationData';
import { cardErrorMessages } from './generateCards';
import { BasketCardButton } from './BasketCardButton';

type EntryPaperCardsProps = { entryId: string; parsed: boolean; compact?: boolean; onOpenSource?: (target: SourceLinkOpenTarget) => void };

export function EntryPaperCards(props: EntryPaperCardsProps) {
  const context = useIdeationContext();
  return context ? <PaperCards key={`${context.workspaceRoot}:${props.entryId}`} {...props} /> : null;
}
function PaperCards({ entryId, parsed, compact, onOpenSource }: EntryPaperCardsProps) {
  const context = useIdeationContext()!, root = context.workspaceRoot;
  const [snapshot, setSnapshot] = useState<IdeationDraftSnapshot | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<PaperCard | null>(null);
  const [query, setQuery] = useState(''), [filter, setFilter] = useState('all');
  const [editor, setEditor] = useState<{ card: PaperCard; isNew: boolean } | null>(null);
  const [deleting, setDeleting] = useState<PaperCard | null>(null);
  const [mutating, setMutating] = useState(false), [mutationError, setMutationError] = useState('');
  const [notice, setNotice] = useState('');
  const mutation = useRef(false);
  const revision = context.background.summaries?.find(item => item.entry_id === entryId)?.revision;
  const draftVersion = context.background.draftVersions[entryId];
  useEffect(() => {
    let live = true;
    setError('');
    void readIdeationDraft(root, entryId).then(value => { if (live) setSnapshot(value); })
      .catch(() => { if (live) setError('论文卡片读取失败，请重试。'); });
    return () => { live = false; };
  }, [root, entryId, revision, draftVersion, reload]);
  const draftReadError = context.background.draftErrors.some(item => item.entry_id === entryId);
  const accepted = (context.collection?.cards ?? []).filter(card => card.entry_id === entryId);
  const acceptedIds = new Set(accepted.map(card => card.id));
  const draft = snapshot?.draft;
  const cards = [...accepted, ...(draft?.status === 'ready' ? draft.cards.filter(card => card.entry_id === entryId && !acceptedIds.has(card.id)) : [])];
  const confirmedIds = new Set(accepted.filter(card => card.origin !== 'ai_draft').map(card => card.id));
  const claimIds = new Set(cards.filter(card => card.origin === 'ai_reviewed' && !acceptedIds.has(card.id)).map(card => card.id));
  const visible = cards.filter(card => (filter === 'all' || card.kind === filter) && `${card.title} ${card.body}`.toLowerCase().includes(query.trim().toLowerCase()));
  const rescan = Boolean(draft) || cards.length > 0;
  const backgroundBusy = context.background.activeId === entryId;
  const scanResult = context.background.scanResults[entryId];
  const draftLocked = (card: PaperCard) => backgroundBusy && !acceptedIds.has(card.id) && !claimIds.has(card.id);
  const beginMutation = () => {
    if (mutation.current || !context.getCollection()) return false;
    mutation.current = true;
    setMutating(true); setMutationError(''); setNotice('');
    return true;
  };
  const endMutation = () => { mutation.current = false; setMutating(false); };
  const clearShadow = async (card: PaperCard) => {
    await clearDraftShadows(context.background.updateDraft, entryId, new Set([card.id]));
    // The catalog refresh can finish after another draft write. Remove only this shadow locally.
    setSnapshot(current => current?.draft?.cards.some(item => item.id === card.id)
      ? { ...current, draft: changeDraftCard(current.draft, card.id, null) }
      : current);
  };
  const changeCard = async (card: PaperCard, remove: boolean) => {
    if (draftLocked(card) || !beginMutation()) return;
    try {
      const inCollection = context.getCollection()?.cards.some(item => item.id === card.id);
      if (inCollection || editor?.isNew || (!remove && claimIds.has(card.id))) {
        // Clear the shadow before deleting the authority, so a cleanup failure leaves it visible once.
        if (remove) await clearShadow(card);
        await savePaperCardChange(context.updateCollection, context.save, current => remove
          ? removePaperCard(current, card.id) : upsertPaperCard(current, {
            ...card, origin: current.cards.find(item => item.id === card.id)?.origin ?? card.origin,
          }));
        if (!remove && claimIds.has(card.id)) {
          try { await clearShadow(card); }
          catch { setNotice(draftCleanupNotice); }
        }
      } else {
        await context.background.updateDraft(entryId, ({ draft }) => {
          const original = remove ? card : editor?.card;
          if (!draft || !sameIdeationData(draft.cards.find(item => item.id === card.id), original)) throw new Error('草稿已更改');
          return changeDraftCard(draft, card.id, remove ? null : card);
        });
      }
      setEditor(null); setDeleting(null); setSelected(null);
    } catch { setMutationError('保存失败或数据已被其他窗口修改。当前编辑保留，请重试；读取冲突时先关闭后重新读取。'); }
    finally { endMutation(); }
  };
  const confirmCard = async (card: PaperCard) => {
    if (!beginMutation()) return;
    try {
      await savePaperCardChange(context.updateCollection, context.save, current => reviewPaperCard(current, card));
      const reviewed = context.getCollection()?.cards.find(item => item.id === card.id);
      setSelected(current => current?.id === card.id ? reviewed ?? null : current);
      try { await clearShadow(card); }
      catch { setNotice(draftCleanupNotice); }
    } catch { setMutationError('确认保存失败，请重试；卡片内容保留。'); }
    finally { endMutation(); }
  };
  return <section className="min-w-0 space-y-4" aria-label="论文卡片">
    {!context.collection && context.error && <p role="alert" className="text-xs text-destructive">
      卡片库读取失败。<Button size="sm" variant="ghost" onClick={context.retryLoad}>重新读取卡片库</Button>
    </p>}
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">论文卡片 · {cards.length}</h3><div className="flex items-center gap-2"><Button size="sm" disabled={!context.collection || mutating} onClick={() => { setMutationError(''); setEditor({ isNew: true, card: { id: crypto.randomUUID(), entry_id: entryId, kind: 'method', title: '', body: '', sources: [] } }); }}><Plus className="size-3.5" />新建卡片</Button><Button size="sm" variant="outline" disabled={!parsed || !context.collection || !snapshot || context.background.activeId !== null || mutating || Boolean(editor) || Boolean(deleting)} onClick={() => void context.background.startPaperScan(entryId)}>{rescan ? '重新扫描' : '开始生成'}</Button></div></div>
    <p className="text-xs text-muted-foreground">仅此论文 · {confirmedIds.size} 张已确认 · {cards.length - confirmedIds.size - claimIds.size} 张待核对{claimIds.size > 0 && ` · ${claimIds.size} 张已核对待入库`}</p>
    <p className="text-xs text-muted-foreground">{rescan ? '重新扫描仅刷新未确认草稿，已入库卡片不受影响。' : '点击开始生成会将解析正文发送给已配置的模型。'}</p>
    {!parsed && <p className="text-xs text-muted-foreground">解析论文后可整理卡片，已有内容仍可查看。</p>}
    {(!snapshot && !error) && <p role="status" className="text-xs">正在读取论文卡片…</p>}
    {backgroundBusy && <div role="status" className="flex items-center gap-2 text-xs">{context.background.progress}<Button size="sm" variant="ghost" disabled={context.background.phase === 'saving'} onClick={() => context.background.stopPaperScan(entryId)}>停止</Button></div>}
    {scanResult && <p role={scanResult.error ? 'alert' : 'status'} className={scanResult.error ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{scanResult.message}</p>}
    {error && <div role="alert" className="text-xs text-destructive">{error}<Button size="sm" variant="ghost" onClick={() => setReload(value => value + 1)}>重新读取</Button></div>}
    {!error && draftReadError && <p role="status" className="text-xs text-warning">此论文的草稿读取失败。原文件已保留，已入库卡片仍可查看。</p>}
    {draft?.status === 'failed' && <p className="text-xs text-destructive">上次整理失败：{cardErrorMessages[draft.error_code ?? 'model']}</p>}
    {draft?.partial && <p className="text-xs text-muted-foreground">草稿仅完成部分整理，请核对覆盖范围。</p>}
    {snapshot && !cards.length && !backgroundBusy && !scanResult && <p className="text-xs text-muted-foreground">这篇论文暂无卡片。整理后可在这里核对抽象内容与原文实例。</p>}
    <div className="flex flex-wrap items-center gap-2"><SearchInput label="搜索论文卡片" placeholder="搜索名称与内容" value={query} onValueChange={setQuery} /><Select value={filter} onValueChange={setFilter}><SelectTrigger className="w-32" aria-label="筛选卡片类型"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">全部类型</SelectItem>{Object.entries(compactCardLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select><span className="text-xs text-muted-foreground">{visible.length} 张</span></div>
    {cards.length > 0 && !visible.length && <p className="py-8 text-center text-sm text-muted-foreground">没有匹配的卡片，试试其他关键词或类型。</p>}
    <PaperCardGroups key={`${query}:${filter}`} cards={visible} acceptedIds={confirmedIds} claimIds={claimIds} onConfirm={card => void confirmCard(card)} disabled={mutating || !context.collection} editLocked={draftLocked}
      renderBasketAction={card => acceptedIds.has(card.id) ? <BasketCardButton cardId={card.id} /> : null}
      inlineDetails={compact ? { root, onOpenSource } : undefined}
      onView={setSelected} onEdit={card => { setMutationError(''); setEditor({ card, isNew: false }); }}
      onDelete={card => { setMutationError(''); setDeleting(card); }} />
    {notice && !selected && <p role="status" className="text-xs text-warning">{notice}</p>}
    {mutationError && !selected && !editor && !deleting && <p role="alert" className="text-xs text-destructive">{mutationError}</p>}
    {editor && <PaperCardEditor key={editor.card.id} card={editor.card} isNew={editor.isNew} busy={mutating} readOnly={!editor.isNew && draftLocked(editor.card)} error={mutationError} onSave={card => void changeCard(card, false)} onClose={() => setEditor(null)} />}
    <Dialog open={Boolean(deleting)} onOpenChange={open => { if (!open && !mutating) setDeleting(null); }}><DialogContent><DialogHeader><DialogTitle>删除这张卡片？</DialogTitle><DialogDescription>将删除“{deleting?.title}”。{context.collection?.placements.filter(node => node.card_id === deleting?.id).length || 0} 个画布节点及其连线也会移除。论文和其他卡片保留。</DialogDescription></DialogHeader>{mutationError && <p role="alert" className="text-xs text-destructive">{mutationError}</p>}<DialogFooter><Button variant="outline" disabled={mutating} onClick={() => setDeleting(null)}>取消</Button><Button variant="destructive" disabled={mutating || Boolean(deleting && draftLocked(deleting))} onClick={() => deleting && void changeCard(deleting, true)}>{mutating ? '删除中…' : '确认删除'}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={Boolean(selected)} onOpenChange={open => { if (!open) setSelected(null); }}><DialogContent layout="bounded"><DialogHeader><DialogTitle>{selected?.title ?? '论文卡片'}</DialogTitle><DialogDescription>此论文的卡片内容与来源摘录；模型归纳需要核对。</DialogDescription></DialogHeader><DialogBody className="space-y-3">{selected && <><SourceSnapshotPreview markdown={selected.body} normalization="none" />{selected.sources?.map((source, index) => <div key={`${source.segment_uid}:${index}`} className="border-t pt-2">
      <SourceEvidence root={root} entryId={entryId} source={source} expanded onOpen={onOpenSource ? target => {
        setSelected(null);
        onOpenSource(target);
      } : undefined} />
    </div>)}</>}</DialogBody><DialogFooter>{notice && <p role="status" className="text-xs text-warning">{notice}</p>}{mutationError && <p role="alert" className="text-xs text-destructive">{mutationError}</p>}{selected && !confirmedIds.has(selected.id) && <Button disabled={mutating || !context.collection} onClick={() => void confirmCard(selected)}>{mutating ? '保存中…' : claimIds.has(selected.id) ? '认领入库' : '确认已核对'}</Button>}</DialogFooter></DialogContent></Dialog>
  </section>;
}

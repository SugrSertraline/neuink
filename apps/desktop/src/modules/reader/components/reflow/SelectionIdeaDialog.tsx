import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useIdeationContext } from '@/modules/ideation/IdeationContext';
import { placeBranchCard } from '@/modules/ideation/ideationBranches';
import { updateBoardGraph } from '@/modules/ideation/ideationBoards';
import { worksheetSections } from '@/modules/ideation/researchWorksheet';
import type { CardKind } from '@/shared/ipc/ideationApi';
import { useToast } from '@/shared/hooks/useToast';
import type { IdeaSelection } from './ReflowSelectionActions';

export function SelectionIdeaDialog({ selection: { segment, text }, entryId, entryTitle, close }: {
  selection: IdeaSelection; entryId: string; entryTitle: string; close: () => void;
}) {
  const store = useIdeationContext();
  const { notify } = useToast();
  const boards = store?.collection?.boards?.filter(board => !board.deleted_at) ?? [];
  const [target, setTarget] = useState(store?.activeBoard?.id || boards[0]?.id || 'new-board');
  const [name, setName] = useState((entryTitle + ' · 阅读构思').slice(0, 120));
  const [title, setTitle] = useState(text.replace(/\s+/g, ' ').slice(0, 48));
  const [body, setBody] = useState(text);
  const [kind, setKind] = useState<CardKind>('idea');
  const create = target === 'new-board';
  const destination = boards.find(board => board.id === target);
  const ready = store?.collection && !store.error && title.trim() && body.trim() && body.length <= 12000 &&
    (create ? name.trim() : destination);
  const save = () => {
    if (!store || !ready) return;
    const id = create ? crypto.randomUUID() : target;
    const now = new Date().toISOString();
    store.updateCollection(current => {
      const next = create ? { ...current, boards: [...current.boards ?? [], {
        id, title: name.trim(), description: '', created_at: now, updated_at: now
      }] } : current;
      return updateBoardGraph(next, id, graph => placeBranchCard(graph, {
        id: 'local-idea-' + crypto.randomUUID(), entry_id: entryId, kind,
        title: title.trim(), body: body.trim(),
        sources: [{ segment_uid: segment.uid, page_idx: segment.page_idx, quote: text.slice(0, 4000) }]
      }, graph.placements.length % 6 * 340, Math.min(9800, Math.floor(graph.placements.length / 6) * 300)));
    });
    notify({ title: '已加入构思', description: destination?.title ?? name.trim() });
    close();
  };
  return <Dialog open onOpenChange={open => { if (!open) close(); }}><DialogContent layout="bounded">
    <DialogHeader><DialogTitle>加入研究构思</DialogTitle>
      <DialogDescription>{entryTitle} · 第 {segment.page_idx + 1} 页，保留选区出处。</DialogDescription></DialogHeader>
    <DialogBody className="space-y-3 text-sm">
      {store?.error ? <p role="alert" className="text-destructive">{store.error}</p> : !store?.collection ?
        <p role="status">正在读取研究构思…</p> : <>
        <Select value={target} onValueChange={setTarget}>
          <SelectTrigger aria-label="目标构思" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{boards.map(board => <SelectItem key={board.id} value={board.id}>{board.title}</SelectItem>)}
            <SelectItem value="new-board">新建构思</SelectItem></SelectContent>
        </Select>
        {create && <label className="block">构思名称<Input maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>}
        <div role="group" aria-label="卡片类型" className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-xs text-muted-foreground">存为</span>
          {[{ kind: 'idea', label: '灵感' } as const, ...worksheetSections].map(item =>
            <Button key={item.kind} type="button" size="xs" variant={kind === item.kind ? 'secondary' : 'outline'}
              aria-pressed={kind === item.kind} onClick={() => setKind(item.kind)}>{item.label}</Button>)}
        </div>
        <label className="block">卡片标题<Input value={title} maxLength={160} onChange={e => setTitle(e.target.value)} /></label>
        <label className="block">构思内容<Textarea className="min-h-36" value={body} maxLength={12000} onChange={e => setBody(e.target.value)} /></label>
        {body.length > 12000 && <p role="alert">请将内容精简到 12000 字以内。</p>}
      </>}
    </DialogBody>
    <DialogFooter><Button variant="outline" onClick={close}>取消</Button><Button disabled={!ready} onClick={save}>保存到构思</Button></DialogFooter>
  </DialogContent></Dialog>;
}

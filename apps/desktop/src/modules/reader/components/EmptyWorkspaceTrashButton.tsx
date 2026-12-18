import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useDialogCompletion } from '@/shared/hooks/useDialogCompletion';
import { listTrashItems } from '@/shared/ipc/workspaceApi';
import { readNoteCatalog, notifyNotesChanged } from '@/shared/ipc/noteCatalogApi';
import { listTagArchives, purgeTagArchive, notifyTagArchivesChanged } from '@/shared/ipc/tagReadingApi';
import { purgeTagNote } from '@/shared/ipc/noteOwnerApi';
import { hasAnyUnsavedMarkdownNotes } from '@/modules/notes/editor/noteDirtyRegistry';
import { useNoteAction } from '@/modules/notes/useNoteAction';
import { planEmptyTrash, runTrashPurge, type TrashPurgeTask } from './emptyWorkspaceTrash';

// This control owns confirmation/progress. The existing trash view owns list scrolling;
// Dialog provides focus trapping and Escape, disabled only while an operation is running.
type Props = {
  root: string | null; externalIds: ReadonlySet<string>;
  onPurgeEntry: (id: string) => Promise<void> | void;
  onPurgeItem: (entryId: string, id: string) => Promise<void> | void;
};

type Plan = ReturnType<typeof planEmptyTrash>;
const countTasks = (plan: Plan) => plan.entries.length + plan.records.length + plan.archives.length + plan.tagNotes.length;
const retained = (plan: Plan) => plan.protectedCount ? `已保留 ${plan.protectedCount} 个来源管理条目及其记录。` : undefined;

export function EmptyWorkspaceTrashButton(props: Props) {
  return <TrashSession key={props.root} {...props} />;
}

function TrashSession({ root, externalIds, onPurgeEntry, onPurgeItem }: Props) {
  const [open, setOpen] = useState(false);
  const complete = useDialogCompletion(setOpen);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [result, setResult] = useState<{ succeeded: number; failures: string[]; retry: Set<string>; skipped: number } | null>(null);
  const [done, setDone] = useState(0);
  const action = useNoteAction('library', root);
  const total = plan ? countTasks(plan) : 0;
  const snapshot = async (workspace: string) => {
    const [items, archives, catalog] = await Promise.all([listTrashItems(workspace), listTagArchives(workspace), readNoteCatalog(workspace)]);
    if (catalog.errors.length) throw new Error('部分笔记无法读取，请检查后重试。');
    return planEmptyTrash(items, archives, catalog.notes, externalIds);
  };
  const load = () => {
    setOpen(true); setPlan(null); setResult(null); setDone(0);
    void action.run(async current => {
      if (!root) return;
      const next = await snapshot(root);
      if (!current()) return;
      if (!countTasks(next)) complete('没有可清空的内容', retained(next), 'info');
      else setPlan(next);
    });
  };
  const confirm = () => void action.run(async current => {
    if (!root || !plan || !total || (result && !result.retry.size)) return;
    setDone(0);
    // Revalidate failures against the original approval. Never include new or re-deleted items.
    const batch = result ? await snapshot(root) : plan;
    if (!current()) return;
    if (hasAnyUnsavedMarkdownNotes()) throw new Error('有笔记尚未保存，请先保存或明确放弃修改，再清空回收站。');
    const tasks: (TrashPurgeTask & { key: string })[] = [
      ...batch.entries.map(item => ({ key: JSON.stringify(['entry', item.entry_id, item.trash_id, item.deleted_at]),
        label: item.title, run: () => onPurgeEntry(item.entry_id) })),
      ...batch.records.map(item => ({ key: JSON.stringify(['record', item.entry_id, item.trash_id, item.deleted_at]),
        label: item.title, run: () => onPurgeItem(item.entry_id, item.trash_id) })),
      ...batch.tagNotes.map(note => ({ key: JSON.stringify(['note', note.target, note.revision, note.deleted_at]), label: note.title, run: async () => {
        if (note.error) throw new Error(note.error);
        if (note.target.owner.kind === 'tag_reading') await purgeTagNote(root, note.target.owner.tag_id, note.target.note_id, note.revision);
      } })),
      ...batch.archives.map(archive => ({ key: JSON.stringify(['archive', archive.archive_id, archive.deleted_at]),
        label: archive.root_tag.name, run: () => purgeTagArchive(root, archive.archive_id) }))
    ];
    const selected = result ? tasks.filter(task => result.retry.has(task.key)) : tasks;
    const outcome = await runTrashPurge(selected, current, setDone);
    if (!current()) return;
    if (outcome.succeeded) {
      notifyTagArchivesChanged(root);
      notifyNotesChanged(root);
    }
    const succeeded = (result?.succeeded ?? 0) + outcome.succeeded;
    const skipped = total - succeeded - outcome.failed.length;
    if (outcome.failures.length) {
      setResult({ succeeded, failures: outcome.failures, retry: new Set(outcome.failed.map(task => task.key)), skipped });
      return;
    }
    if (skipped) {
      complete(`已清理 ${succeeded} 项，跳过 ${skipped} 项`, '跳过的项目已变化或不再可清理。', 'info');
      return;
    }
    complete(`已清理 ${succeeded} 项`, retained(plan));
  });
  return <Dialog open={open} onOpenChange={value => {
    if (!action.busy) { if (value) load(); else setOpen(false); }
  }}>
      <DialogTrigger asChild><Button variant="destructive" disabled={!root || action.busy}><Trash2 size={14} aria-hidden="true" />清空回收站</Button></DialogTrigger>
      <DialogContent className="max-w-lg" closeDisabled={action.busy}><DialogHeader><DialogTitle>清空回收站</DialogTitle>
        <DialogDescription>永久删除回收站内的内容，不受当前搜索和分类筛选影响。此操作无法撤销。</DialogDescription>
      </DialogHeader>
        {plan && !result ? <div className="space-y-2 text-sm">
          <p>条目 {plan.entries.length} 个 · 独立记录 {plan.records.length} 条 · 标签组 {plan.archives.length} 组 · 独立标签笔记 {plan.tagNotes.length} 篇</p>
          <p className="text-muted-foreground">条目所含的 PDF、笔记、批注和解析结果，以及标签组所含的标签笔记和阅读进度，将一并删除。</p>
          {plan.protectedCount > 0 && <p className="text-muted-foreground">{plan.protectedCount} 个来源管理条目及其记录受保护，将保留。</p>}
        </div> : !plan && action.busy ? <p role="status">正在统计回收站…</p> : null}
        {action.busy && plan && <p role="status" className="text-sm">正在清空 {done}/{result?.retry.size ?? total}，请勿退出应用…</p>}
        {result && !action.busy && <div className="space-y-2 text-sm"><p role="status">已清理 {result.succeeded} 项{result.failures.length ? `，${result.failures.length} 项未完成` : ''}。</p>
          {result.skipped > 0 && <p>{result.skipped} 项已变化或不再可清理，已跳过。</p>}
          {result.failures.length > 0 && <ul role="alert" className="max-h-40 overflow-y-auto break-words text-xs text-destructive">{result.failures.map((message, index) => <li key={index}>{message}</li>)}</ul>}
        </div>}
        {action.error && <p role="alert" className="text-sm text-destructive">{action.error}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={action.busy} onClick={() => setOpen(false)}>{result ? '关闭' : '取消'}</Button>
          {!plan && action.error && <Button variant="outline" disabled={action.busy} onClick={load}>重试</Button>}
          {Boolean(result?.retry.size ?? total) && <Button variant="destructive" disabled={action.busy} onClick={confirm}>
            {action.busy ? '正在清空…' : result ? '重试失败项' : '确认清空'}
          </Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>;
}

import { useContext, useEffect, useId, useRef, useState } from 'react';
import { RecoveryEditorContext } from '@/shared/lib/recoveryEditorContext';
import { useFormRecovery } from '@/shared/hooks/useFormRecovery';
import { registerSegmentEditorCloseHandler, setSegmentEditorDirty } from '@/modules/reader/components/segmentEditorDirtyRegistry';
import { CloudDeletionGroup } from './CloudDeletionGroup';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cloudAccount, type CloudConflict } from '@/shared/ipc/cloudAccountApi';

import { CloudConflictComparison, conflictKind } from './CloudConflictComparison';

/** Comparison state belongs to this dialog; DialogBody owns all scrolling. */
export function CloudSyncConflicts({ root, disabled, running = false, onResolved, showTrigger = true }: { root: string; disabled: boolean; running?: boolean; onResolved: () => void; showTrigger?: boolean }) {
  const owner = useId();
  const recoveryDialog = useContext(RecoveryEditorContext);
  const [mergeToken, setMergeToken] = useState('');
  const [merge, setMerge] = useState<string | null>(null);
  const [mergeConfirm, setMergeConfirm] = useState(false);
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [detail, setDetail] = useState<CloudConflict | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<boolean | null>(null);
  const locked = disabled || running || busy;
  useEffect(() => {
    if (disabled || running) { setConfirm(null); setMergeConfirm(false); }
  }, [disabled, running]);
  useEffect(() => {
    if (recoveryDialog?.draft.ownerId !== 'cloud-conflict' || recoveryDialog.root !== root) return;
    let live = true;
    setOpen(true); setBusy(true); setError('');
    void (async () => {
      const parts: unknown = JSON.parse(recoveryDialog.draft.key);
      const key = Array.isArray(parts) ? parts[parts.length - 1] : null;
      if (typeof key !== 'string' || !key.startsWith('cloud-conflict:')) throw new Error('冲突草稿标识无效');
      const id = key.slice('cloud-conflict:'.length);
      const result = await cloudAccount<CloudConflict>({ action: 'sync_conflict_notes', root, id });
      if (live) { setIds([id]); setDetail(result); }
    })().catch(reason => { if (live) setError(String(reason)); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [recoveryDialog?.draft.key, root]);
  const recovery = useFormRecovery({ root, id: 'cloud-conflict:' + (detail?.remote.object_id ?? 'unselected'),
    ownerId: 'cloud-conflict', targetId: 'data-cloud-account', label: '同步冲突合并',
    value: { markdown: merge ?? '', token: mergeToken }, dirty: merge !== null, ready: !!detail,
    restore: value => { setMerge(value.markdown); setMergeToken(value.token); setConfirm(null); setMergeConfirm(false); } });
  const current = useRef({ merge, busy, recovery }); current.current = { merge, busy, recovery };
  const explicitSave = useRef<() => Promise<boolean>>(async () => false);
  useEffect(() => {
    const stop = registerSegmentEditorCloseHandler('settings', owner, {
      ...recovery.handlers, settingsTargetId: 'data-cloud-account', isBusy: () => current.current.busy,
      isDirty: () => current.current.merge !== null,
      saveRecovery: () => explicitSave.current(),
      save: async () => { setError('请先在冲突窗口确认保存合并正文，或保留草稿后退出。'); return false; },
      discard: () => { current.current.recovery.discard(); setMerge(null); setMergeConfirm(false); },
    });
    return () => { stop(); setSegmentEditorDirty('settings', owner, false); };
  }, [owner]);
  useEffect(() => { setSegmentEditorDirty('settings', owner, merge !== null); }, [owner, merge]);
  async function perform(action: () => Promise<void>) {
    setBusy(true); setError('');
    try { await action(); }
    catch (reason) { setError(typeof reason === 'string' ? reason : '冲突读取或处理失败，请重试'); }
    finally { setBusy(false); }
  }
  async function reload() {
    setDetail(null); setConfirm(null); setMerge(null); setMergeConfirm(false);
    setIds([]);
    const next = await cloudAccount<string[]>({ action: 'sync_conflicts', root });
    setIds(next);
    if (next.length) await selectConflict(next[0]);
  }
  async function selectConflict(id: string) {
    setConfirm(null); setMergeConfirm(false); setDetail(null);
    setDetail(await cloudAccount<CloudConflict>({ action: 'sync_conflict', root, id }));
  }
  explicitSave.current = async () => {
    if (!detail || merge === null || locked || recovery.blocked) return false;
    setBusy(true); setError('');
    try {
      await cloudAccount({ action: 'sync_merge_note', root, id: detail.remote.object_id, token: mergeToken, markdown: merge });
      recovery.discard(); onResolved(); await reload(); return true;
    } catch (reason) { setError(String(reason)); return false; }
    finally { setBusy(false); }
  };
  return <>
    {showTrigger && <Button size="sm" variant="outline" disabled={locked} onClick={() => { setOpen(true); void perform(reload); }}>查看及处理冲突</Button>}
    <Dialog open={open} onOpenChange={value => { if (!busy && (value || merge === null)) setOpen(value); }}>
      <DialogContent layout="bounded" className="h-auto max-h-[calc(100%-2rem)] sm:max-w-4xl">
        <DialogHeader><DialogTitle>同步冲突</DialogTitle><DialogDescription>左侧是本地版本，右侧是云端版本。选好后确认保存，下次同步时应用。</DialogDescription></DialogHeader>
        <DialogBody className="flex-auto space-y-3">
          {(disabled || running) && <p role="status" className="rounded-md bg-warning-surface px-3 py-2 text-xs text-warning">{running ? '正在同步，等同步结束后再处理冲突。当前比较和合并草稿已保留。' : '正在核对同步状态，暂时无法处理冲突。'}</p>}
          {recovery.notice}
          {busy && <p role="status">正在核对…</p>}
          {!busy && !ids.length && !error && <p>当前没有待处理冲突。</p>}
          {ids.length > 1 && <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="待处理冲突">
            {ids.map((id, index) => <Button key={id} size="sm" variant={detail?.remote.object_id === id ? 'secondary' : 'outline'}
              aria-pressed={detail?.remote.object_id === id} title={id} disabled={locked || merge !== null}
              onClick={() => void perform(() => selectConflict(id))}>{index + 1} · {conflictKind(id)}</Button>)}
          </div>}
          {detail && <>
            {detail.remote.object_id.startsWith('note:') && (!detail.notes?.[1] || !detail.notes?.[2]) && !detail.remote.deleted && detail.local !== null &&
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                部分正文尚未读取，可从云端获取后再比较。
                <Button variant="outline" size="sm" disabled={locked || merge !== null} onClick={() => void perform(async () => {
                  setConfirm(null);
                  setDetail(await cloudAccount<CloudConflict>({ action: 'sync_conflict_notes', root, id: detail.remote.object_id }));
                })}>读取双方笔记正文</Button>
              </div>}
            <CloudConflictComparison key={detail.remote.object_id + detail.token} detail={detail}
              disabled={locked || recovery.blocked} selected={confirm === null ? null : confirm ? 'left' : 'right'}
              draft={merge} onSelect={side => { setConfirm(side === 'left'); setError(''); }}
              onMerge={value => {
                if (merge === null) setMergeToken(detail.token);
                setMerge(value); setConfirm(null); setMergeConfirm(false); setError('');
              }} />
          </>}
          {detail && (detail.local === null || detail.remote.deleted) && <CloudDeletionGroup key={detail.remote.object_id + detail.token} root={root} id={detail.remote.object_id} disabled={locked || merge !== null} onResolved={() => { void perform(async () => { onResolved(); await reload(); }); }} />}
        </DialogBody>
          {mergeConfirm && <p role="alert">确认保存这份合并正文，并在下次同步发布？</p>}
          {confirm !== null && <p role="status" className="text-[13px] font-medium">{confirm ? '已选左侧。确认后将保留本地版本并替换云端版本。' : '已选右侧。确认后将用云端版本替换本地版本。'}</p>}
          {error && <p role="alert" className="line-clamp-3 break-all text-sm text-destructive">{error}</p>}
        <DialogFooter className="flex-wrap">
          {merge === null && confirm === null && <Button variant="outline" disabled={locked} onClick={() => void perform(reload)}>重新读取</Button>}
          {detail && confirm !== null && <><Button variant="outline" disabled={locked} onClick={() => setConfirm(null)}>返回比较</Button><Button disabled={locked || recovery.blocked} onClick={() => void perform(async () => {
            await cloudAccount({ action: 'sync_resolve', root, id: detail.remote.object_id, token: detail.token, keep_local: confirm });
            onResolved(); await reload();
          })}>{confirm ? '确认保存左侧' : '确认保存右侧'}</Button></>}
          {detail && merge !== null && <><Button variant="outline" disabled={busy} onClick={() => { recovery.discard(); setMerge(null); setMergeConfirm(false); }}>放弃合并编辑</Button><Button disabled={locked || recovery.blocked} onClick={() => {
            if (!mergeConfirm) { setMergeConfirm(true); return; }
            void perform(async () => {
              await cloudAccount({ action: 'sync_merge_note', root, id: detail.remote.object_id, token: mergeToken, markdown: merge });
              recovery.discard(); onResolved(); await reload();
            });
          }}>{mergeConfirm ? '确认保存合并正文' : '保存合并正文'}</Button></>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

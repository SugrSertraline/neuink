import { useCallback, useEffect, useRef, useState } from 'react';
import { displayWorkspacePath } from '@/shared/lib/workspacePath';
import { cloudSyncProgress } from '@/app/cloudSyncProgress';
import { Progress } from '@/components/ui/progress';
import { CloudRebaseline, type RebaselinePreview } from './CloudRebaseline';
import { CloudStorageCleanup } from './CloudStorageCleanup';
import { CloudSyncConflicts } from './CloudSyncConflicts';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { cloudAccount, type CloudBindingPreview, type CloudLibrary, type CloudSyncPreview, type CloudSyncState } from '@/shared/ipc/cloudAccountApi';

export function CloudSyncControls({ active, onStorageChanged }: { active: boolean; onStorageChanged?: () => void }) {
  const [state, setState] = useState<CloudSyncState | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [maintenance, setMaintenance] = useState(false);
  const [recovery, setRecovery] = useState<RebaselinePreview | null>(null);
  const [selected, setSelected] = useState('');
  const [cloudPreview, setCloudPreview] = useState<CloudBindingPreview | null>(null);
  const [preview, setPreview] = useState<CloudSyncPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [controlBusy, setControlBusy] = useState(false);
  const [readError, setReadError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState('');
  const alive = useRef(true);
  const generation = useRef(0);
  const currentRoot = useRef<string | null>(null);
  const statusRequest = useRef(0);
  const acceptState = useCallback((value: CloudSyncState) => {
    if (currentRoot.current && currentRoot.current !== value.root) {
      generation.current++;
      setConfirming(false);
      setMaintenance(false);
      setRecovery(null);
      setPreview(null);
      setCloudPreview(null);
      setSelected('');
      setBusy(false);
      setControlBusy(false);
      setError('');
    }
    setReadError('');
    if (!value.task.running || currentRoot.current !== value.root) setCancelling(false);
    currentRoot.current = value.root;
    setState(value);
  }, []);
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++; }; }, []);

  const refresh = useCallback(async () => {
    const request = ++statusRequest.current;
    const value = await cloudAccount<CloudSyncState>({ action: 'sync_status' });
    if (!alive.current || request !== statusRequest.current) throw new DOMException('状态已更新', 'AbortError');
    acceptState(value);
    return value;
  }, [acceptState]);
  useEffect(() => {
    if (!active) return;
    let valid = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const request = statusRequest.current;
      try {
        const value = await cloudAccount<CloudSyncState>({ action: 'sync_status' });
        if (valid && request === statusRequest.current) acceptState(value);
      } catch (reason) {
        if (valid && request === statusRequest.current) setReadError(typeof reason === 'string' ? reason : '无法读取同步状态');
      }
      if (valid) timer = setTimeout(() => void poll(), 1500);
    }
    void poll();
    return () => { valid = false; clearTimeout(timer); };
  }, [active, acceptState]);

  async function run(operation: () => Promise<void>) {
    if (busy) return;
    const owner = generation.current;
    setBusy(true); setError('');
    try { await operation(); }
    catch (reason) { if (reason instanceof DOMException && reason.name === 'AbortError') return; if (alive.current && owner === generation.current) setError(typeof reason === 'string' ? reason : '同步操作未完成，请重试'); }
    finally { if (alive.current && owner === generation.current) setBusy(false); }
  }

  const running = !!state?.task.running;
  const result = running ? null : state?.task.result;
  const conflictCount = state?.conflict_count ?? (running ? state?.task.progress?.conflicts : result?.conflicts) ?? 0;
  const display = cloudSyncProgress(state?.task.progress);
  const needsRetry = !!(state?.task.error || state?.schedule?.blocked || result?.failures.length || result?.uploads_blocked);
  const status = !state || readError ? '' : !state.binding ? '未开启' : state.task.running ? '正在同步'
    : state.control?.paused ? '已暂停' : conflictCount || state.conflict_error || result?.uploads_blocked || state.schedule?.blocked ? '待处理'
    : state.schedule?.retry_at ? '等待重试' : needsRetry ? '待处理' : result?.pending ? '等待同步' : '已开启';
  return <div id="data-cloud-sync" className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">当前资料库同步</h3>
      {state && <Button size="sm" variant="ghost" className="order-last ml-auto text-muted-foreground" onClick={() => setMaintenance(true)}>同步维护</Button>}
      {status && <span className="rounded bg-muted px-2 py-1 text-xs" role="status">{status}</span>}
    </div>
    {readError && <p role="alert" className="text-xs text-destructive">{readError}，正在自动重试。</p>}
    {!state ? !readError && <p role="status" className="text-xs text-muted-foreground">正在读取同步状态…</p> : <>
      <p className="break-all text-xs text-muted-foreground">{displayWorkspacePath(state.root)}</p>
      {!state.binding ? <>
        <p className="text-xs text-muted-foreground">先核对本地与云端的内容和空间用量，确认后才开始同步。</p>
        <Button size="sm" disabled={busy || !!readError} onClick={() => void run(async () => {
          setConfirming(true); setPreview(null); setCloudPreview(null);
          const current = await refresh();
          const revision = generation.current;
          const [items, inventory] = await Promise.all([
            cloudAccount<CloudLibrary>({ action: 'default_library' }),
            cloudAccount<CloudSyncPreview>({ action: 'sync_preview', root: current.root }),
          ]);
          const latest = await refresh();
          if (current.root !== latest.root || revision !== generation.current) throw '资料库已切换，请重新预览';
          if (alive.current) { setPreview(inventory); setSelected(items.id); }
          const value = await cloudAccount<CloudBindingPreview>({ action: 'sync_cloud_preview', root: current.root, library_id: items.id });
          if (alive.current && revision === generation.current && currentRoot.current === current.root) setCloudPreview(value);
        })}>开启同步</Button>
        <Dialog open={confirming} onOpenChange={value => { if (!busy) { setConfirming(value); if (!value) { setPreview(null); setCloudPreview(null); } } }}>
          <DialogContent layout="bounded" className="h-auto max-h-[calc(100%-2rem)]"><DialogHeader><DialogTitle>确认开启云端同步</DialogTitle><DialogDescription>请在东北大学校园网环境下开启和使用云端同步。核对当前资料库的同步内容和空间占用，确认后才开启自动同步。</DialogDescription></DialogHeader><DialogBody className="space-y-3">
          {busy && !cloudPreview && <p role="status" className="text-xs">正在核对同步范围与云端空间…</p>}
        {preview && <>
          <p className="text-xs">云端资料库：我的资料库（默认，不可改名）</p>
          <p className="text-xs leading-5">Zotero 等来源缓存不参与论文同步，只有明确导入的本地副本才参与。同步当前资料库中已支持的本地论文、阅读快照、笔记、批注、标签、译文、阅读详略和其他版本已确认的研究资料。云端已有内容将下载到本机，同名论文保留各自标识；同时修改的内容可能产生冲突。确认绑定后开启自动同步，可随时暂停。</p>
          <p className="text-xs leading-5">本地已验证 {preview.validated_entities} 个对象，已验证附件去重后 {(preview.validated_attachment_bytes / 1048576).toFixed(1)} MB。该值为本地估算，实际新增占用由服务器去重及历史内容决定。</p>
          {preview.entries.filter(entry => entry.issue).map(entry => <p key={entry.entry_id} className="break-words text-xs text-destructive">{entry.entry_id}：{entry.issue}</p>)}
          {cloudPreview && <div className="space-y-2 text-xs">
            <p>{cloudPreview.entities} 个可同步对象；新增附件 {(cloudPreview.new_attachment_bytes / 1048576).toFixed(2)} MB，云端已有附件 {(cloudPreview.existing_attachment_bytes / 1048576).toFixed(2)} MB。</p>
            <p>正文清单估算 {(cloudPreview.metadata_estimate_bytes / 1048576).toFixed(2)} MB；剩余可用 {(cloudPreview.available_bytes / 1048576).toFixed(2)} MB。正文最终按服务端格式计量，历史版本另计。</p>
            <p>云端有 {cloudPreview.overlapping_objects} 个相同标识的对象，需要比较版本；同名不同标识的论文不会合并。</p>
            {cloudPreview.omitted_scope.map(reason => <p key={reason} className="text-muted-foreground">{reason}</p>)}
            {!!cloudPreview.issues.length && <div className="space-y-1"><p className="font-medium">{cloudPreview.issues.length} 项未就绪内容</p><ul className="space-y-1">{cloudPreview.issues.map(([id, reason]) => <li key={id} className="break-words">{id}：{reason}</li>)}</ul></div>}
          </div>}
        </>}
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          </DialogBody>
          <DialogFooter>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => { setConfirming(false); setPreview(null); setCloudPreview(null); setError(''); }}>取消</Button>
          {cloudPreview && <Button size="sm" disabled={busy || !selected || !!readError} onClick={() => void run(async () => {
            if (!cloudPreview) return;
            await cloudAccount({ action: 'sync_bind', root: state.root, library_id: selected, token: cloudPreview.token });
            setConfirming(false); setPreview(null);
            await refresh();
          })}>{busy ? '正在开启…' : '确认并开启同步'}</Button>}
          </DialogFooter></DialogContent>
        </Dialog>
      </> : <>
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-[13px] font-medium">自动同步</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{state.control?.paused
              ? '暂停状态在重启后保留。打开开关即可恢复自动和手动同步。'
              : '本地变更稳定约 3 秒后自动同步到“我的资料库”。关闭后也会停止本次任务。'}</p>
          </div>
          <Switch aria-label="自动同步" checked={!state.control?.paused} disabled={controlBusy || !!readError} onCheckedChange={enabled => {
            const owner = generation.current;
            setControlBusy(true);
            setError('');
            void cloudAccount({ action: 'sync_pause', root: state.root, paused: !enabled })
              .then(() => refresh()).catch(reason => { if (alive.current && owner === generation.current) setError(typeof reason === 'string' ? reason : '暂停设置未保存'); })
              .finally(() => { if (alive.current && owner === generation.current) setControlBusy(false); });
          }} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!state.task.running && <Button size="sm" disabled={busy || controlBusy || !!readError || state.control?.paused} onClick={() => void run(async () => {
            try {
              const owner = generation.current;
              const root = state.root;
              const current = () => alive.current && owner === generation.current && currentRoot.current === root;
              let task = await cloudAccount<CloudSyncState['task']>({ action: 'sync_run', root });
              if (!current() || task.cancelled) return;
              if (task.error === '设备离线较久，增量记录已过期，请重新核对云端内容') {
                const baseline = await cloudAccount<RebaselinePreview>({ action: 'sync_rebaseline', root });
                if (!current()) return;
                if (!baseline.token) throw '核对结果缺失，请重新读取';
                // A retry may advance an expired cursor only for identical snapshots.
                if (baseline.epoch_changed !== false || baseline.conflicts !== 0 ||
                    baseline.local_retained !== 0 || baseline.remote_applied !== 0 ||
                    state.conflict_count !== 0 || state.conflict_error) {
                  setRecovery(baseline);
                  return;
                }
                await cloudAccount({ action: 'sync_rebaseline', root, token: baseline.token });
                if (!current()) return;
                task = await cloudAccount<CloudSyncState['task']>({ action: 'sync_run', root });
                if (!current() || task.cancelled) return;
              }
              // The status below owns persisted failures, conflicts and quota
              // messages. Copying them into action errors survives recovery.
              if (!task.error && !task.result) throw '同步结果缺失，请核对后重试';
            } finally {
              await refresh();
            }
          })}>{busy ? '正在同步…' : needsRetry ? '重试同步' : '立即同步'}</Button>}
          {state.task.running && <Button size="sm" variant="outline" disabled={cancelling} onClick={() => {
            const owner = generation.current;
            setCancelling(true); setError('');
            void cloudAccount({ action: 'sync_cancel', root: state.root })
              .catch(reason => {
                if (!alive.current || owner !== generation.current) return;
                setCancelling(false); setError(typeof reason === 'string' ? reason : '取消未完成');
              });
          }}>{cancelling ? '正在取消…' : '取消本次'}</Button>}
        </div>
      </>}
      {recovery && <CloudRebaseline key={state.root} root={state.root} disabled={running || busy || !!readError}
        recovery={{ preview: recovery, onClose: () => setRecovery(null) }}
        onChanged={() => { void refresh().catch(() => setError('状态刷新失败，请重试')); }} />}
      <Dialog open={maintenance} onOpenChange={setMaintenance}>
        <DialogContent layout="bounded" className="h-auto max-h-[calc(100%-2rem)]">
          <DialogHeader><DialogTitle>同步维护</DialogTitle><DialogDescription>日常同步无需维护。以下操作会先预览，确认后才生效。</DialogDescription></DialogHeader>
          <DialogBody className="space-y-4 text-sm">
            {state.binding && <div className="space-y-2">
              <p className="text-xs text-muted-foreground">设备长期离线或旧快照缺失时，重新比较本地与云端，保留未解决的冲突。</p>
              <CloudRebaseline key={state.root} root={state.root} disabled={state.task.running} onChanged={() => { void refresh().catch(() => setError('状态刷新失败，请重试')); }} />
            </div>}
            <div className="space-y-2 not-first:border-t not-first:pt-3">
              <p className="text-xs text-muted-foreground">空间不足时，可清理账户中不再使用的历史版本。当前资料不会删除。</p>
              <CloudStorageCleanup disabled={state.task.running} onCleaned={onStorageChanged} />
            </div>
            {state.task.running && <p className="text-xs text-muted-foreground">请等待本次同步完成。</p>}
          </DialogBody>
        </DialogContent>
      </Dialog>
      {!running && state.schedule?.blocked && <p role="status" className="text-xs">自动同步等待处理，请核对账号、配额或错误后重试。</p>}
      {!running && !!state.schedule?.retry_at && <p role="status" className="text-xs">网络暂不可用，将自动重试。</p>}
      {state.task.cancelled && <p role="status" className="text-xs">本次同步已取消，可以再次同步。</p>}
      {state.task.error && <p role="alert" className="text-xs text-destructive">{state.task.error}</p>}
      {running && <div className="space-y-1.5 text-xs">
        <p className="text-muted-foreground">{display.message}</p>
        {display.progress.total > 0 && <Progress aria-label="当前同步阶段进度" className="h-1.5" value={display.progress.percent} />}
      </div>}
      {state.conflict_error && <p role="alert" className="text-xs text-destructive">冲突状态读取失败：{state.conflict_error}</p>}
      {state.binding && <div className={conflictCount ? 'flex flex-wrap items-center gap-3 rounded-md border border-warning-border bg-warning-surface px-3 py-2.5' : ''}>
        {conflictCount > 0 && <div role="status" className="min-w-48 flex-1 text-xs leading-5">
          <p className="font-medium">{running ? `正在同步，已发现 ${conflictCount} 项冲突` : `当前有 ${conflictCount} 项同步冲突待处理`}</p>
          <p className="text-muted-foreground">{running ? '本地与云端版本均已保留，等同步结束后再处理。' : '本地与云端版本均已保留。逐项对比后再选择要保留的版本。'}</p>
        </div>}
        <CloudSyncConflicts key={state.root} root={state.root} showTrigger={!running && (conflictCount > 0 || !!state.conflict_error)}
          disabled={running || busy || !!readError} running={running}
          onResolved={() => { void refresh().catch(() => setError('状态刷新失败，请重试')); }} />
      </div>}
      {result && <div role="status" className="space-y-1 text-xs">
        {(result.failures.length > 0 || result.uploads_blocked) && <h4 className="font-medium">同步问题</h4>}
        {result.failures.some(([, reason]) => reason.includes('旧版本快照')) && <div className="space-y-1"><p>同步队列引用的旧快照已不可用。反复重试无法补回快照，请先核对云端版本；当前文件会保留，双方修改会作为冲突处理。</p><Button size="sm" variant="outline" onClick={() => setMaintenance(true)}>修复旧快照同步问题</Button></div>}
        {result.failures.some(([, reason]) => reason.includes('依赖尚未就绪')) && <p>依赖未就绪不属于版本冲突。请先确认相关来源条目、解析结果及标签可用，再点击“重试同步”；待同步内容已保留。</p>}
        {!!result.pending && <p>仍有 {result.pending} 项等待后续同步；删除前快照确认后才发布删除。</p>}
        {result.uploads_blocked && <p>配额不足，自动上传已暂停，云端下载继续。释放空间或增加配额后自动恢复，也可点击“重试同步”；本地内容和队列已保留。</p>}
        <p className="text-muted-foreground">上次结果 · 已发布 {result.published}，已接收 {result.received}，已落盘 {result.applied}，冲突 {result.conflicts}，失败 {result.failures.length}。</p>
        {result.failures.map(([id, message]) => <p key={id + message} className="break-all text-destructive">{id} · {message}</p>)}
      </div>}
    </>}
    {!confirming && error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </div>;
}

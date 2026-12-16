import { createElement, useContext, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { listen } from '@tauri-apps/api/event';
import { cloudAccount, type CloudSyncState } from '@/shared/ipc/cloudAccountApi';
import { getLocalBackgroundJobs, publishLocalBackgroundJob } from '@/shared/lib/localBackgroundJobs';
import { ToastContext } from '@/shared/hooks/useToast';
import { sameWorkspacePath } from '@/shared/lib/workspacePath';
import { cloudSyncProgress } from './cloudSyncProgress';

export function useCloudSync(root: string | null, ready: boolean, onOpenIssues?: (root: string) => void) {
  const toast = useContext(ToastContext);
  const currentRoot = useRef(root);
  currentRoot.current = root;
  const openIssues = useRef(onOpenIssues); openIssues.current = onOpenIssues;
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    let closed = false;
    let stop: (() => void) | undefined;
    const history = new Map<string, { latest: number; problem?: string; notice?: string }>();
    void listen<{ root: string; automatic: boolean; task: CloudSyncState['task'] }>('cloud-sync-task', event => {
      if (closed) return;
      const { root: target, task } = event.payload;
      const key = [...history.keys()].find(path => sameWorkspacePath(path, target)) ?? target;
      const prior = history.get(key);
      // Native task IDs increase within this process. A delayed completion
      // must not reinstate an error superseded by a newer run.
      const superseded = prior && task.id < prior.latest;
      if (!prior || task.id > prior.latest) history.set(key, { ...prior, latest: task.id });
      const id = 'cloud-task:' + task.id;
      const previous = getLocalBackgroundJobs().find(job => job.id === id);
      // Late progress must not bring a finished task back into the running list.
      if (previous && previous.status !== 'processing') return;
      // Still close a visible older job if its terminal event was delayed.
      if (superseded && (task.running || !previous)) return;
      const result = task.result;
      const missing = !task.running && !task.cancelled && !result && !task.error;
      const incomplete = missing || !!result?.uploads_blocked || !!task.error || !!result?.conflicts || !!result?.failures.length;
      const failures = [...(result?.failures ?? [])].sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y));
      const problems = [task.error, missing ? '未收到同步结果，请重新核对。' : null,
        result?.uploads_blocked ? '配额不足，自动上传已暂停，云端下载继续。' : null,
        result?.conflicts ? `${result.conflicts} 项版本冲突，请在同步问题区查看及处理冲突。` : null,
        ...failures.map(([object, reason]) => `${object} · ${reason}`),
      ].filter(Boolean).join('\n');
      const now = new Date().toISOString();
      const display = cloudSyncProgress(task.progress);
      publishLocalBackgroundJob({
        id, kind: 'sync', scope: { kind: 'workspace', root: target },
        status: task.running ? 'processing' : task.cancelled ? 'canceled' : incomplete ? 'failed' : 'succeeded',
        message: task.running ? display.message : task.cancelled ? '本次同步已取消'
          : incomplete ? problems : result?.pending ? '本轮已结束，仍有 ' + result.pending + ' 项等待后续同步' : '同步完成，发布 ' + (result?.published ?? 0) + '，落盘 ' + (result?.applied ?? 0),
        error: null, progress: display.progress,
        created_at: previous?.created_at ?? now, updated_at: now,
      });
      if (superseded || task.running || task.cancelled) return;
      if (incomplete && prior?.problem === problems) return;
      if (prior?.notice) toast?.dismiss(prior.notice);
      history.set(key, { latest: task.id });
      if (incomplete && currentRoot.current && sameWorkspacePath(currentRoot.current, target)) {
        const message = problems;
        const notice = toast?.notify({ title: '同步需要处理', description: message, tone: 'danger',
          navigation: { kind: 'cloud-sync', root: target },
          action: openIssues.current ? createElement(Button, { size: 'sm', variant: 'outline', onClick: () => openIssues.current?.(target) }, '立即处理') : undefined,
        });
        history.set(key, { latest: task.id, problem: message, notice });
      }
    }).then(unlisten => { if (closed) unlisten(); else stop = unlisten; })
      .catch(() => { if (!closed) toast?.notify({ title: '同步状态通知不可用，请在账户设置查看', tone: 'danger' }); });
    return () => { closed = true; stop?.(); };
  }, [toast]);

  useEffect(() => {
    if (!root || !ready || !('__TAURI_INTERNALS__' in window)) return;
    let closed = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout>;
    let watchTimer: ReturnType<typeof setTimeout>;
    let watching = false;
    let checkFailed = false;
    let checkNotice: string | undefined;
    // The server waits for a library revision change. Keep this independent of
    // local edits so a long poll never delays a saved note or translation.
    async function watch() {
      if (closed || watching) return;
      watching = true;
      let delay = 60000;
      try {
        const result = await cloudAccount<{ delay_ms?: number }>({ action: 'sync_watch', root: root! });
        delay = Math.max(1000, Math.min(60000, result?.delay_ms ?? 60000));
      } catch { /* The normal sync task owns error reporting and retry backoff. */ }
      finally {
        watching = false;
        if (!closed) watchTimer = setTimeout(() => void watch(), delay);
      }
    }
    async function tick() {
      if (closed || running) return;
      running = true;
      let delay = 1000;
      try {
        await cloudAccount({ action: 'sync_auto', root: root! });
        if (checkNotice) toast?.dismiss(checkNotice);
        checkNotice = undefined;
        checkFailed = false;
      } catch {
        delay = 60000;
        if (!closed && !checkFailed) checkNotice = toast?.notify({
          title: '自动同步检查未完成', tone: 'danger',
          description: '将在一分钟后重试。可在账户与同步中检查资料库状态。',
          navigation: { kind: 'cloud-sync', root: root! },
        });
        checkFailed = true;
      }
      finally {
        running = false;
        if (!closed) timer = setTimeout(() => void tick(), delay);
      }
    }
    const online = () => {
      void cloudAccount({ action: 'sync_wake', root }).then(() => {
        if (!closed) { clearTimeout(timer); clearTimeout(watchTimer); void tick(); void watch(); }
      }).catch(() => undefined);
    };
    window.addEventListener('online', online);
    const visible = () => { if (document.visibilityState === 'visible') online(); };
    document.addEventListener('visibilitychange', visible);
    void tick();
    void watch();
    return () => {
      if (checkNotice) toast?.dismiss(checkNotice);
      closed = true; clearTimeout(timer); clearTimeout(watchTimer);
      window.removeEventListener('online', online); document.removeEventListener('visibilitychange', visible);
    };
  }, [root, ready, toast]);
}

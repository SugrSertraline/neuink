import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { RecoveryEditorContext } from '@/shared/lib/recoveryEditorContext';
import { recoveryEditorHandlers, listUnsavedEditors } from '@/modules/reader/components/segmentEditorDirtyRegistry';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/shared/hooks/useToast';
import type { EditRecoveryDraft } from '@/shared/ipc/editRecoveryApi';
import { editRecoveryVersion, flushEditRecovery, forgetEditRecovery, loadEditRecovery, recoveryAvailable, recoveryState, releaseEditRecovery, subscribeEditRecovery } from '@/shared/lib/editRecovery';

export function RecoveryCenter({ root, renderEditor }: { root: string | null; renderEditor: (draft: EditRecoveryDraft) => ReactNode }) {
  const center = useRecoveryCenter(root, renderEditor);
  return center.dialog;
}

export function useRecoveryCenter(root: string | null, renderEditor: (draft: EditRecoveryDraft) => ReactNode) {
  useSyncExternalStore(subscribeEditRecovery, editRecoveryVersion, editRecoveryVersion);
  const { notify, dismiss } = useToast();
  const noticeId = useRef<string | null>(null);
  const [open, setOpen] = useState(false), [selected, setSelected] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<EditRecoveryDraft | null>(null);
  const [reference, setReference] = useState<{ root: string; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const editorElement = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Also blocks contenteditable input, which a disabled fieldset does not cover.
    if (busy) editorElement.current?.setAttribute('inert', '');
    else editorElement.current?.removeAttribute('inert');
  }, [busy, editing]);
  const previousHandlers = useRef(new Set<ReturnType<typeof recoveryEditorHandlers>[number]>());
  const onReady = useCallback((next: { root: string; key: string }) => {
    setReference(previous => previous?.root === next.root && previous.key === next.key ? previous : next);
  }, []);
  const editorContext = useMemo(() => root && editing ? { root, draft: editing, onReady } : null, [root, editing, onReady]);
  const notified = useRef(new Set<string>());
  const state = root && recoveryAvailable() ? recoveryState(root) : null;
  const drafts = state ? [...state.drafts.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : [];
  const current = drafts.find(item => item.key === selected) ?? drafts[0];
  useEffect(() => {
    if (!root || !state?.loaded) return;
    const obsolete = [...state.drafts.values()].filter(item => item.kind === 'entry' && (item.targetId === 'field-definitions' || item.targetId === 'metadata'));
    if (!obsolete.length) return;
    for (const item of obsolete) forgetEditRecovery(root, item.key);
    void flushEditRecovery(root).catch(() => {});
  }, [root, state?.loaded, editRecoveryVersion()]);

  useEffect(() => {
    // The original editor also has an explicit save/discard action (e.g. model verification).
    if (!busy && editing && reference && state?.loaded && !state.drafts.has(reference.key) && !state.drafts.has(editing.key)) {
      setEditing(null); setReference(null); setMessage('草稿已处理，可继续查看其他记录。');
    }
  }, [busy, editing, reference, state, drafts.length]);

  const show = () => { if (noticeId.current) dismiss(noticeId.current); setOpen(true); };
  useEffect(() => {
    setOpen(false); setConfirm(null); setSelected(null); setEditing(null); setReference(null); setError(null); setMessage(null);
    if (root && recoveryAvailable()) void loadEditRecovery(root).catch(() => {});
  }, [root]);
  useEffect(() => {
    if (!root || !state?.loaded || notified.current.has(root)) return;
    notified.current.add(root);
    if (state.restorable.size || state.unreadable) noticeId.current = notify({ title: '发现本地恢复草稿', durationMs: 15000,
      description: `${state.restorable.size} 项未保存内容可查看。草稿保留在当前文献库，正式内容没有改变。`,
      action: <Button size="sm" variant="outline" onClick={show}>查看草稿</Button> });
  }, [root, state?.loaded, notify]);
  const handlers = () => root && editing ? recoveryEditorHandlers(root, reference?.key ?? editing.key)
    .filter(handler => !previousHandlers.current.has(handler)) : [];
  // The dialog owns selection; each business editor owns its draft and save validation.
  // Back up before unmounting an editor, including Escape and explicit close.
  const leaveEditor = async () => {
    if (!root) return true;
    try {
      const targets = handlers();
      if (targets.some(handler => handler.isBusy?.())) throw new Error('正在保存，请稍候。');
      targets.forEach(handler => handler.checkpoint?.());
      await flushEditRecovery(root);
      if (editing) releaseEditRecovery(root, reference?.key ?? editing.key);
      setEditing(null); setReference(null); setError(null);
      return true;
    } catch (caught) { setError(String(caught)); return false; }
  };
  const close = async () => {
    if (busy) return;
    setBusy(true);
    try { if (await leaveEditor()) setOpen(false); } finally { setBusy(false); }
  };
  const select = async (draft: EditRecoveryDraft) => {
    if (busy || editing?.key === draft.key) return;
    setBusy(true);
    try {
      if (!await leaveEditor()) return;
      setSelected(draft.key); setConfirm(null); setMessage(null);
    } finally { setBusy(false); }
  };
  const edit = () => {
    if (!root || !current) return;
    const active = listUnsavedEditors().some(({ handler }) => {
      const ref = handler?.recovery?.(); return ref?.root === root && ref.key === current.key;
    });
    if (active) { setError('这份草稿仍在其他编辑器中修改。请先结束该处编辑，再在这里恢复，避免两处相互覆盖。'); return; }
    previousHandlers.current = new Set(recoveryEditorHandlers(root, current.key));
    setError(null); setMessage(null); setReference(null); setEditing({ ...current });
  };
  const save = async () => {
    if (!root || !editing || busy) return;
    setBusy(true); setError(null);
    try {
      const targets = handlers();
      if (!targets.length) throw new Error('编辑器尚未准备好，或原内容已不可用。请检查编辑区提示。');
      if (targets.some(handler => handler.isBusy?.())) throw new Error('正在保存，请稍候。');
      if (!reference) throw new Error('草稿尚未恢复成功，请先处理编辑区的恢复提示。');
      for (const handler of targets) {
        if (!await (handler.saveRecovery ?? handler.save)()) throw new Error('尚未保存，请检查编辑区的校验或冲突提示。');
      }
      forgetEditRecovery(root, reference?.key ?? editing.key);
      if (reference && reference.key !== editing.key) forgetEditRecovery(root, editing.key);
      await flushEditRecovery(root);
      notify({ title: '草稿已保存到正式内容', tone: 'success' }); setEditing(null); setReference(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!root || !current || busy) return;
    if (confirm !== current.key) { setConfirm(current.key); return; }
    setBusy(true);
    try { forgetEditRecovery(root, current.key); await flushEditRecovery(root); setConfirm(null); }
    catch { /* Storage error remains visible; canonical content is unchanged. */ }
    finally { setBusy(false); }
  };
  const preview = current ? String(current.payload.markdown ?? current.payload.text ?? current.payload.content ?? JSON.stringify(current.payload.value ?? current.payload, null, 2)) : '';
  const button = drafts.length || state?.error || state?.unreadable ? <Button variant="ghost" size="sm" onClick={show}>
    本地草稿 {drafts.length || ''}</Button> : null;
  const dialog = <Dialog open={open} onOpenChange={value => { if (value) setOpen(true); else void close(); }}>
    <DialogContent layout="bounded" className={editing ? "h-[calc(100%-2rem)] max-w-[72rem] sm:max-w-[72rem]" : "h-auto max-h-[calc(100%-2rem)]"} closeDisabled={busy} onInteractOutside={event => event.preventDefault()}>
      <DialogHeader><DialogTitle>本地恢复草稿</DialogTitle><DialogDescription>在此查看、编辑并保存恢复草稿，无需切换页面。确认保存前不会覆盖正式内容，关闭窗口会保留本地备份。</DialogDescription></DialogHeader>
      <DialogBody className={editing ? "flex flex-col overflow-hidden" : "max-h-[28rem]"}>
        {error ? <p role="alert" className="mb-2 shrink-0 text-destructive">{error}</p> : null}
        {message ? <p role="status" className="mb-2 text-muted-foreground">{message}</p> : null}
        {editing && editorContext ? <><div className="mb-2 shrink-0 text-xs text-muted-foreground">{editing.label} · {new Date(editing.updatedAt).toLocaleString()}</div><RecoveryEditorContext.Provider value={editorContext}><div ref={editorElement} aria-busy={busy} className="min-h-0 flex-1 overflow-hidden rounded-md border">{renderEditor(editing)}</div></RecoveryEditorContext.Provider></> : <>

        {state?.error ? <div role="alert" className="mb-2 text-destructive">{state.error}<Button variant="outline" size="sm" onClick={() => { if (root) void flushEditRecovery(root).catch(() => {}); }}>重试</Button></div> : null}
        {state?.unreadable ? <p role="alert" className="mb-2 text-destructive">有 {state.unreadable} 条恢复记录无法读取，原文件仍保留在文献库的 .neuink-recovery 目录。</p> : null}
        {!drafts.length ? <p className="py-8 text-center text-muted-foreground">没有待恢复的草稿。</p> : <>
          <ul className="divide-y rounded-md border">{drafts.map(draft => <li key={draft.key}>
            <button className={`w-full min-w-0 px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring ${current?.key === draft.key ? 'bg-accent text-accent-foreground' : 'hover:bg-muted'}`}
              disabled={busy} onClick={() => void select(draft)} aria-pressed={current?.key === draft.key}>
              <div className="truncate" title={draft.label}>{draft.label}</div>
              <div className="text-xs text-muted-foreground">{new Date(draft.updatedAt).toLocaleString()} · {state?.pending.has(draft.key) ? '备份待写入' : '本地已备份'}</div>
            </button></li>)}</ul>
          <label className="mt-3 block text-xs text-muted-foreground" htmlFor="recovery-content">草稿内容（只读，可复制）</label>
          {current?.secretRef || current?.secrets ? <p className="mt-1 text-xs text-muted-foreground">包含安全凭据。密钥单独保存在本机系统凭据库，此处不显示；恢复时需要原电脑和原账户。</p> : null}
          <textarea id="recovery-content" readOnly value={preview} className="mt-1 min-h-40 w-full resize-y rounded-md border bg-background p-2 text-sm outline-none focus:ring-2 focus:ring-ring" />
        </>}
        {confirm ? <p role="alert" className="mt-2 text-destructive">确认放弃这条本地恢复草稿？正式笔记不会改变。</p> : null}
        </> }
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" disabled={busy} onClick={() => void close()}>关闭并保留草稿</Button>
        {!editing ? <Button variant={confirm ? 'destructive' : 'outline'} disabled={busy || !current || !state?.restorable.has(current.key)} onClick={() => void remove()}>{confirm ? '确认放弃草稿' : '放弃草稿'}</Button> : <Button variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { await leaveEditor(); } finally { setBusy(false); } }}>返回草稿列表</Button>}
        <Button disabled={busy || (!current && !editing) || Boolean(editing && !reference)} onClick={() => { if (editing) void save(); else edit(); }}>{busy ? '正在处理…' : editing ? '确认保存' : '编辑并恢复'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
  return { button, dialog };
}

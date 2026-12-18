import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { EditRecoveryNotice } from '@/shared/components/EditRecoveryNotice';
import { useEditRecovery } from '@/shared/hooks/useEditRecovery';
import type { EditRecoveryDraft } from '@/shared/ipc/editRecoveryApi';
import { readDailyState, saveDailyState } from '@/shared/ipc/dailyApi';
import type { DailySnapshot, DailyState, DailyTodo } from '@/shared/types/daily';
import { useDaily } from '@/modules/daily/DailyContext';
import { registerSegmentEditorCloseHandler, setSegmentEditorDirty } from '@/modules/reader/components/segmentEditorDirtyRegistry';

type TodoDraft = { text: string; date: string; editing: DailyTodo | null; draftId: string };
/** Recovery owns a staging copy; the dashboard is refreshed only after explicit persistence. */
export function RecoveryDailyEditor({ root, draft }: { root: string; draft: EditRecoveryDraft }) {
  const dashboard = useDaily();
  const [snapshot, setSnapshot] = useState<DailySnapshot | null>(null);
  const [value, setValue] = useState<DailyState | TodoDraft | null>(null);
  const [baseline, setBaseline] = useState<DailySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const scope = 'recovery-daily:' + draft.key;
  useEffect(() => { let live = true; setError(null);
    void readDailyState(root).then(result => { if (live) setSnapshot(result); }).catch(reason => { if (live) setError(String(reason)); });
    return () => { live = false; };
  }, [root, attempt]);
  const recovery = useEditRecovery({ root, draft: { ...draft, payload: { value: draft.kind === 'daily-state' ? { draft: value, baseline } : value } },
    ready: Boolean(snapshot), dirty: Boolean(value), restore: saved => {
      const content = saved.payload.value;
      if (!content || typeof content !== 'object') throw new Error('无效草稿');
      if (draft.kind === 'daily-state') {
        const next = content as { draft: DailyState; baseline: DailySnapshot };
        if (!next.draft || JSON.stringify(next.baseline) !== JSON.stringify(snapshot)) throw new Error('看板已更新');
        setBaseline(next.baseline); setValue(next.draft);
      } else {
        const next = content as TodoDraft;
        if (typeof next.text !== 'string' || typeof next.date !== 'string' || typeof next.draftId !== 'string') throw new Error('无效待办草稿');
        if (next.editing && !snapshot?.state.todos.some(todo => todo.id === next.editing?.id && !todo.deleted)) throw new Error('待办已删除');
        if (!snapshot?.state.widgets.some(widget => widget.id === draft.ownerId)) throw new Error('原待办清单已删除');
        setBaseline(snapshot); setValue(next);
      }
    } });
  const current = useRef({ value, baseline, busy, recovery }); current.current = { value, baseline, busy, recovery };
  const save = async () => {
    const before = current.current;
    if (!before.value || !before.baseline || before.busy || before.recovery.pending) return false;
    let state: DailyState;
    if (draft.kind === 'daily-state') state = before.value as DailyState;
    else {
      const todo = before.value as TodoDraft;
      if (todo.editing && !todo.editing.text.trim()) { setError('待办内容不能为空。'); return false; }
      const widget = before.baseline.state.widgets.find(item => item.id === draft.ownerId);
      if (!widget) { setError('原待办清单已删除。'); return false; }
      let todos = before.baseline.state.todos.map(item => item.id === todo.editing?.id ? { ...todo.editing, text: todo.editing.text.trim() } : item);
      if (todo.text.trim()) {
        const added: DailyTodo = { id: todo.draftId, list_id: widget.list_id, text: todo.text.trim(), date: todo.date || null, completed: false, deleted: false };
        todos = todos.some(item => item.id === added.id) ? todos.map(item => item.id === added.id ? added : item) : [...todos, added];
      }
      state = { ...before.baseline.state, todos };
    }
    setBusy(true); setError(null);
    try { await saveDailyState(root, before.baseline, state); before.recovery.discard(); setValue(null); dashboard?.reload(); return true; }
    catch (reason) { setError(String(reason)); return false; }
    finally { setBusy(false); }
  };
  const saveRef = useRef(save); saveRef.current = save;
  useEffect(() => {
    const off = registerSegmentEditorCloseHandler(scope, 'draft', { save: () => saveRef.current(), discard: () => { current.current.recovery.discard(); setValue(null); },
      recovery: () => ({ root, key: draft.key }), isBusy: () => current.current.busy, isDirty: () => Boolean(current.current.value) });
    return () => { off(); setSegmentEditorDirty(scope, 'draft', false); };
  }, [root, draft.key, scope]);
  useEffect(() => setSegmentEditorDirty(scope, 'draft', Boolean(value) || busy), [scope, value, busy]);
  const todo = draft.kind === 'todo' ? value as TodoDraft | null : null;
  const daily = draft.kind === 'daily-state' ? value as DailyState | null : null;
  return <div className="h-full overflow-y-auto p-4 space-y-3">
    <EditRecoveryNotice recovery={recovery} />
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {!snapshot && <p role="status">{error ? <button onClick={() => setAttempt(n => n + 1)}>重试读取</button> : '正在读取看板…'}</p>}
    {todo && <fieldset disabled={busy} className="space-y-3">
      {todo.editing && <label className="block space-y-1">编辑待办<Input value={todo.editing.text} onChange={e => setValue({ ...todo, editing: { ...todo.editing!, text: e.target.value } })} /></label>}
      <label className="block space-y-1">新增待办<Textarea value={todo.text} onChange={e => setValue({ ...todo, text: e.target.value })} /></label>
      <label className="block space-y-1">计划日期<Input type="date" value={todo.editing?.date ?? todo.date} onChange={e => setValue(todo.editing ? { ...todo, editing: { ...todo.editing, date: e.target.value || null } } : { ...todo, date: e.target.value })} /></label>
    </fieldset>}
    {daily && <fieldset disabled={busy} className="space-y-3">
      {daily.lists.map((list, index) => <label key={list.id} className="block space-y-1">清单名称<Input value={list.title} onChange={e => setValue({ ...daily, lists: daily.lists.map((item, i) => i === index ? { ...item, title: e.target.value } : item) })} /></label>)}
      {daily.todos.filter(todo => !todo.deleted).map(todo => <label key={todo.id} className="block space-y-1">待办内容<Input value={todo.text} onChange={e => setValue({ ...daily, todos: daily.todos.map(item => item.id === todo.id ? { ...item, text: e.target.value } : item) })} /></label>)}
      {(['interests', 'exclusions'] as const).map(key => <label key={key} className="block space-y-1">{key === 'interests' ? '推荐兴趣（每行一项）' : '排除主题（每行一项）'}<Textarea value={daily.recommendation_preferences[key].join('\n')} onChange={e => setValue({ ...daily, recommendation_preferences: { ...daily.recommendation_preferences, [key]: e.target.value.split('\n') } })} /></label>)}
    </fieldset>}
  </div>;
}

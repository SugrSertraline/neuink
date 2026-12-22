// @vitest-environment jsdom
import { useEffect, useRef, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useRecoveryCenter } from './useRecoveryCenter';
import { useEditRecovery } from '@/shared/hooks/useEditRecovery';
import { recoveryState, flushEditRecovery } from '@/shared/lib/editRecovery';
import { registerSegmentEditorCloseHandler } from '@/modules/reader/components/segmentEditorDirtyRegistry';
import type { EditRecoveryDraft } from '@/shared/ipc/editRecoveryApi';
const api = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(async () => {}), remove: vi.fn(async () => {}), save: vi.fn(async (_text: string) => true), notify: vi.fn(), dismiss: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }));
vi.mock('@/shared/ipc/editRecoveryApi', () => ({ readEditRecovery: api.read, writeEditRecovery: api.write, removeEditRecovery: api.remove }));
vi.mock('@/shared/hooks/useToast', () => ({ useToast: () => ({ notify: api.notify, dismiss: api.dismiss }) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const draft: EditRecoveryDraft = { key: 'draft', kind: 'segment-note', ownerId: 'paper', targetId: 'block', scopeKey: 'segment-records:paper', label: '片段笔记', updatedAt: '2026-11-26T00:00:00Z', payload: { text: '备份正文' } };
function Editor({ root }: { root: string }) {
  const [text, setText] = useState('正式正文'), [saved, setSaved] = useState('正式正文');
  const recovery = useEditRecovery({ root, draft: { ...draft, payload: { text } }, dirty: text !== saved, restore: snapshot => setText(String(snapshot.payload.text)) });
  const latest = useRef({ text, saved, recovery }); latest.current = { text, saved, recovery };
  useEffect(() => registerSegmentEditorCloseHandler('recovery-test:' + root, 'editor', {
    discard: () => {}, recovery: () => ({ root, key: draft.key }),
    save: async () => { const ok = await api.save(latest.current.text); if (ok) setSaved(latest.current.text); return ok; },
  }), [root]);
  return <textarea aria-label="编辑正文" value={text} disabled={Boolean(recovery.pending)} onChange={event => setText(event.target.value)} />;
}
function Harness({ root }: { root: string }) {
  const center = useRecoveryCenter(root, () => <Editor root={root} />);
  return <>{center.button}{center.dialog}</>;
}
async function open(root: string) {
  api.read.mockResolvedValueOnce({ drafts: [draft], unreadable: 0 });
  render(<Harness root={root} />);
  fireEvent.click(await screen.findByText(/本地草稿 1/));
  expect(screen.queryByText('打开对应页面')).toBeNull();
  fireEvent.click(screen.getByText('编辑并恢复'));
  await waitFor(() => expect((screen.getByLabelText('编辑正文') as HTMLTextAreaElement).value).toBe('备份正文'));
  await waitFor(() => expect((screen.getByText('确认保存') as HTMLButtonElement).disabled).toBe(false));
}
it('edits and confirms only the selected recovery editor in the dialog', async () => {
  const root = 'dialog-save';
  const otherSave = vi.fn(async () => false);
  const stop = registerSegmentEditorCloseHandler('other:' + root, 'other', { discard: () => {}, recovery: () => ({ root, key: draft.key }), save: otherSave });
  try {
    await open(root);
    expect(api.save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('编辑正文'), { target: { value: '修改后的正文' } });
    fireEvent.click(screen.getByText('确认保存'));
    await waitFor(() => expect(api.notify).toHaveBeenCalledWith({ title: '草稿已保存到正式内容', tone: 'success' }));
    expect(api.save).toHaveBeenCalledWith('修改后的正文');
    expect(otherSave).not.toHaveBeenCalled();
    expect(recoveryState(root).drafts.size).toBe(0);
  } finally { stop(); }
});
it('retains the editable draft after a failed canonical save and supports retry', async () => {
  await open('dialog-failure');
  api.save.mockResolvedValueOnce(false);
  fireEvent.change(screen.getByLabelText('编辑正文'), { target: { value: '失败也保留' } });
  fireEvent.click(screen.getByText('确认保存'));
  await screen.findByText('尚未保存，请检查编辑区的校验或冲突提示。');
  await act(async () => flushEditRecovery('dialog-failure'));
  expect(recoveryState('dialog-failure').drafts.get(draft.key)?.payload.text).toBe('失败也保留');
  expect(api.remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('确认保存'));
  await waitFor(() => expect(api.notify).toHaveBeenCalledWith({ title: '草稿已保存到正式内容', tone: 'success' }));
});
it('backs up edits before closing and restores them when reopened without saving canonical content', async () => {
  await open('dialog-reopen');
  fireEvent.change(screen.getByLabelText('编辑正文'), { target: { value: '尚未确认的修改' } });
  fireEvent.click(screen.getByText('关闭并保留草稿'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.save).not.toHaveBeenCalled();
  expect(recoveryState('dialog-reopen').restorable.get(draft.key)?.payload.text).toBe('尚未确认的修改');
  fireEvent.click(screen.getByText(/本地草稿 1/));
  fireEvent.click(screen.getByText('编辑并恢复'));
  await waitFor(() => expect((screen.getByLabelText('编辑正文') as HTMLTextAreaElement).value).toBe('尚未确认的修改'));
});

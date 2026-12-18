// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RecoveryDailyEditor } from './RecoveryDailyEditor';
import { RecoveryEditorContext } from '@/shared/lib/recoveryEditorContext';
import { recoveryEditorHandlers } from '@/modules/reader/components/segmentEditorDirtyRegistry';
import type { EditRecoveryDraft } from '@/shared/ipc/editRecoveryApi';
import type { DailySnapshot } from '@/shared/types/daily';
const api = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn(), backup: vi.fn(async () => ({ drafts: [], unreadable: 0 })) }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }));
vi.mock('@/shared/ipc/dailyApi', () => ({ readDailyState: api.read, saveDailyState: api.save }));
vi.mock('@/shared/ipc/editRecoveryApi', () => ({ readEditRecovery: api.backup, writeEditRecovery: vi.fn(async () => {}), removeEditRecovery: vi.fn(async () => {}) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const snapshot: DailySnapshot = { revision: 'rev-1', state: { version: 1,
  widgets: [{ id: 'w', kind: 'todos', title: '待办', collapsed: false, expanded: true, note: null, list_id: 'l', selected_date_only: false, show_completed: false }],
  lists: [{ id: 'l', title: '原清单' }], todos: [], recommendation_preferences: { enabled: true, interests: [], exclusions: [] } } };
async function open(root: string, draft: EditRecoveryDraft) {
  api.read.mockResolvedValueOnce(snapshot); api.save.mockResolvedValueOnce(snapshot);
  const ready = vi.fn();
  render(<RecoveryEditorContext.Provider value={{ root, draft, onReady: ready }}><RecoveryDailyEditor root={root} draft={draft} /></RecoveryEditorContext.Provider>);
  await waitFor(() => expect(ready).toHaveBeenCalled());
}
it('stages editable dashboard values and saves with the original revision only on confirmation', async () => {
  const draft: EditRecoveryDraft = { key: 'daily', kind: 'daily-state', ownerId: 'daily', targetId: 'daily', scopeKey: 'daily-widgets/state', label: '看板草稿', updatedAt: '',
    payload: { value: { baseline: snapshot, draft: { ...snapshot.state, lists: [{ id: 'l', title: '恢复清单' }] } } } };
  await open('daily-dialog', draft);
  expect(screen.getByLabelText('清单名称')).toHaveProperty('value', '恢复清单');
  fireEvent.change(screen.getByLabelText('清单名称'), { target: { value: '编辑后清单' } });
  expect(api.save).not.toHaveBeenCalled();
  await act(async () => expect(await recoveryEditorHandlers('daily-dialog', 'daily')[0].save()).toBe(true));
  expect(api.save).toHaveBeenCalledWith('daily-dialog', snapshot, expect.objectContaining({ lists: [{ id: 'l', title: '编辑后清单' }] }));
});
it('preserves the todo identity when editing a recovered new todo', async () => {
  const draft: EditRecoveryDraft = { key: 'todo', kind: 'todo', ownerId: 'w', targetId: 'w', scopeKey: 'daily-widgets/w', label: '待办草稿', updatedAt: '',
    payload: { value: { text: '备份待办', date: '2026-11-26', editing: null, draftId: 'stable-id' } } };
  await open('todo-dialog', draft);
  fireEvent.change(screen.getByLabelText('新增待办'), { target: { value: '修改待办' } });
  expect(api.save).not.toHaveBeenCalled();
  await act(async () => expect(await recoveryEditorHandlers('todo-dialog', 'todo')[0].save()).toBe(true));
  expect(api.save).toHaveBeenCalledWith('todo-dialog', snapshot, expect.objectContaining({ todos: [expect.objectContaining({ id: 'stable-id', text: '修改待办', list_id: 'l' })] }));
});

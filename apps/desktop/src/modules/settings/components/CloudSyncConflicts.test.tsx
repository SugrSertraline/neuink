// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CloudSyncConflicts } from './CloudSyncConflicts';
const call=vi.hoisted(()=>vi.fn());
vi.mock('@/shared/ipc/cloudAccountApi',()=>({cloudAccount:call}));
afterEach(()=>{cleanup();call.mockReset();});
const comparison={base:{title:'Base'},local:{title:'Local'},remote:{object_id:'note:n',content:{title:'Remote'},revision:4},token:'comparison-token',notes:[{title:'Note',markdown:'Base'},{title:'Note',markdown:'Local'},{title:'Note',markdown:'Remote'}]};
it('requires confirmation and keeps stale comparisons visible on rejection',async()=>{
 call.mockImplementation(async request=>{if(request.action==='sync_conflicts')return ['note:n'];if(request.action==='sync_resolve')throw '冲突内容已更新，请重新核对双方修改';return comparison;});
 const onResolved=vi.fn();render(<CloudSyncConflicts root="library" disabled={false} onResolved={onResolved}/>);
 fireEvent.click(screen.getByRole('button',{name:'查看及处理冲突'}));
 fireEvent.click(await screen.findByRole('button',{name:'使用右侧'}));
 expect(call.mock.calls.some(([r])=>r.action==='sync_resolve')).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'确认保存右侧'}));
 await screen.findByText('冲突内容已更新，请重新核对双方修改');
 expect(call).toHaveBeenCalledWith({action:'sync_resolve',root:'library',id:'note:n',token:'comparison-token',keep_local:false});expect(onResolved).not.toHaveBeenCalled();
});
it('submits only explicitly confirmed merged text and protects unsaved merge on Escape',async()=>{
 let resolved=false;call.mockImplementation(async request=>{if(request.action==='sync_conflicts')return resolved?[]:['note:n'];if(request.action==='sync_merge_note'){resolved=true;return {ok:true};}return comparison;});
 const onResolved=vi.fn();render(<CloudSyncConflicts root="library" disabled={false} onResolved={onResolved}/>);
 fireEvent.click(screen.getByRole('button',{name:'查看及处理冲突'}));
 fireEvent.click(await screen.findByRole('button',{name:'手动合并'}));
 fireEvent.change(screen.getByRole('textbox',{name:'合并后的笔记正文'}),{target:{value:'Merged text'}});
 fireEvent.keyDown(screen.getByRole('dialog'),{key:'Escape'});expect(screen.getByRole('textbox',{name:'合并后的笔记正文'})).toHaveProperty('value','Merged text');
 fireEvent.click(screen.getByRole('button',{name:'保存合并正文'}));expect(call.mock.calls.some(([r])=>r.action==='sync_merge_note')).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'确认保存合并正文'}));
 await waitFor(()=>expect(onResolved).toHaveBeenCalledOnce());
 expect(call).toHaveBeenCalledWith({action:'sync_merge_note',root:'library',id:'note:n',token:'comparison-token',markdown:'Merged text'});
});

it('compares the first conflict immediately and locks an open confirmation when sync resumes', async () => {
  call.mockImplementation(async ({ action }) => action === 'sync_conflicts' ? ['note:n'] : comparison);
  const props = { root: 'library', onResolved: vi.fn() };
  const view = render(<CloudSyncConflicts {...props} disabled={false} />);
  fireEvent.click(screen.getByRole('button', { name: '查看及处理冲突' }));
  await screen.findByText('本地版本');
  expect(screen.getByText('云端版本 · #4')).toBeTruthy();
  expect(screen.getByText(/个字段有差异/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '使用左侧' }));
  view.rerender(<CloudSyncConflicts {...props} disabled running />);
  expect(screen.queryByText('确认保存左侧')).toBeNull();
  expect(screen.getByRole('button', { name: '使用右侧' })).toHaveProperty('disabled', true);
  expect(screen.getByText(/等同步结束后/)).toBeTruthy();
  view.rerender(<CloudSyncConflicts {...props} disabled={false} />);
  expect(screen.getByRole('button', { name: '使用右侧' })).toHaveProperty('disabled', false);
  expect(call.mock.calls.some(([r]) => r.action === 'sync_resolve')).toBe(false);
});

it('preserves the draft and requires fresh confirmation if sync starts during a manual merge', async () => {
  call.mockImplementation(async ({ action }) => action === 'sync_conflicts' ? ['note:n'] : comparison);
  const props = { root: 'library', onResolved: vi.fn() };
  const view = render(<CloudSyncConflicts {...props} disabled={false} />);
  fireEvent.click(screen.getByRole('button', { name: '查看及处理冲突' }));
  fireEvent.click(await screen.findByRole('button', { name: '手动合并' }));
  const input = screen.getByRole('textbox', { name: '合并后的笔记正文' });
  fireEvent.change(input, { target: { value: 'my unsubmitted draft' } });
  fireEvent.click(screen.getByRole('button', { name: '保存合并正文' }));
  view.rerender(<CloudSyncConflicts {...props} disabled running />);
  expect(input).toHaveProperty('disabled', true);
  expect(screen.queryByRole('button', { name: '确认保存合并正文' })).toBeNull();
  view.rerender(<CloudSyncConflicts {...props} disabled={false} />);
  expect(input).toHaveProperty('value', 'my unsubmitted draft');
  expect(screen.getByRole('button', { name: '保存合并正文' })).toHaveProperty('disabled', false);
  expect(call.mock.calls.some(([r]) => r.action === 'sync_merge_note')).toBe(false);
});

it('selects one object at a time and routes deletion conflicts through group review', async () => {
  const deleted = { ...comparison, notes: [], remote: { object_id: 'entry:e', content: null, deleted: true, revision: 5 } };
  call.mockImplementation(async ({ action, id }) => action === 'sync_conflicts' ? ['note:n', 'entry:e'] : id === 'entry:e' ? deleted : comparison);
  render(<CloudSyncConflicts root="library" disabled={false} onResolved={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '查看及处理冲突' }));
  await screen.findByRole('button', { name: '使用左侧' });
  expect(screen.queryByText('核对整组删除冲突')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '2 · 论文' }));
  await screen.findByText('不存在或已删除');
  expect(screen.getByRole('button', { name: '核对整组删除冲突' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '使用右侧' })).toBeNull();
});

it('switches sides without saving and only commits the final selection', async () => {
  let resolved = false;
  call.mockImplementation(async ({ action }) => {
    if (action === 'sync_conflicts') return resolved ? [] : ['note:n'];
    if (action === 'sync_resolve') { resolved = true; return; }
    return comparison;
  });
  render(<CloudSyncConflicts root="library" disabled={false} onResolved={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '查看及处理冲突' }));
  fireEvent.click(await screen.findByRole('button', { name: '使用右侧' }));
  fireEvent.click(screen.getByRole('button', { name: '使用左侧' }));
  expect(screen.queryByText('确认保存右侧')).toBeNull();
  expect(call.mock.calls.some(([r]) => r.action === 'sync_resolve')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: '确认保存左侧' }));
  await screen.findByText('当前没有待处理冲突。');
  expect(call).toHaveBeenCalledWith({ action: 'sync_resolve', root: 'library', id: 'note:n', token: 'comparison-token', keep_local: true });
});

it('mixes changed sections from either version without overwriting manual edits', async () => {
  const pair = { ...comparison, notes: [null, { markdown: 'A\ncommon\nB' }, { markdown: 'X\ncommon\nY' }] };
  call.mockImplementation(async ({ action }) => action === 'sync_conflicts' ? ['note:n'] : pair);
  render(<CloudSyncConflicts root="library" disabled={false} onResolved={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '查看及处理冲突' }));
  fireEvent.click(await screen.findByRole('button', { name: '使用右侧' }));
  fireEvent.click(screen.getByRole('button', { name: '手动合并' }));
  const field = screen.getByRole('textbox', { name: '合并后的笔记正文' });
  expect(field).toHaveProperty('value', 'X\ncommon\nY');
  fireEvent.click(screen.getByRole('button', { name: '第 1 行取左侧' }));
  expect(field).toHaveProperty('value', 'A\ncommon\nY');
  fireEvent.change(field, { target: { value: 'typed' } });
  expect(screen.getByRole('button', { name: '第 3 行取右侧' })).toHaveProperty('disabled', true);
  expect(field).toHaveProperty('value', 'typed');
  expect(call.mock.calls.some(([r]) => r.action === 'sync_merge_note')).toBe(false);
});

it('keeps whole-side selection when the two notes have different attachments', async () => {
  call.mockImplementation(async ({ action }) => action === 'sync_conflicts' ? ['note:n'] : { ...comparison, merge_blocked: '附件不同' });
  render(<CloudSyncConflicts root="library" disabled={false} onResolved={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '查看及处理冲突' }));
  await screen.findByText('附件不同');
  expect(screen.queryByText('手动合并')).toBeNull();
  expect(screen.getByRole('button', { name: '使用右侧' })).toBeTruthy();
});

it('lets the user edit the common baseline without submitting it automatically', async () => {
  call.mockImplementation(async ({ action }) => action === 'sync_conflicts' ? ['note:n'] : comparison);
  render(<CloudSyncConflicts root="library" disabled={false} onResolved={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '查看及处理冲突' }));
  fireEvent.click(await screen.findByRole('button', { name: '手动合并' }));
  fireEvent.click(screen.getByRole('button', { name: '从共同基线编辑' }));
  const field = screen.getByRole('textbox', { name: '合并后的笔记正文' });
  expect(field).toHaveProperty('value', 'Base');
  fireEvent.change(field, { target: { value: 'Baseline with my changes' } });
  expect(field).toHaveProperty('value', 'Baseline with my changes');
  expect(call.mock.calls.some(([r]) => r.action === 'sync_merge_note' || r.action === 'sync_resolve')).toBe(false);
});

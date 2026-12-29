// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LibraryCloudContents } from './LibraryCloudContents';
const call = vi.hoisted(() => vi.fn());
vi.mock('@/shared/ipc/cloudAccountApi', () => ({ cloudAccount: call }));
afterEach(cleanup);
const snapshot = { revision: 8, attachment_bytes: 100, attachment_count: 1, items: [
  { id: 'entry:a', kind: 'entry', title: 'Cloud paper', parent_title: 'Cloud paper', revision: 7, deleted: false, fields: { doi: '10/test' }, resources: [{ name: 'paper.pdf', hash: 'a', size: 100 }] },
  { id: 'entry:old', kind: 'entry', title: 'Deleted paper', parent_title: '', revision: 8, deleted: true, fields: {}, resources: [] },
] };
beforeEach(() => { call.mockReset(); call.mockResolvedValue(snapshot); });
it('only reads on demand and shows server metadata and files without starting sync', async () => {
  const back = vi.fn();
  render(<LibraryCloudContents root="one" onBack={back} />);
  expect(screen.queryByRole('dialog')).toBeNull();
  await screen.findByText('Cloud paper');
  expect(screen.queryByText('Deleted paper')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '查看 Cloud paper' }));
  expect(screen.getByText('10/test')).toBeTruthy();
  expect(screen.getByText('paper.pdf · 100 B')).toBeTruthy();
  expect(call.mock.calls.every(([r]) => r.action === 'sync_cloud_contents')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
  fireEvent.change(screen.getByRole('textbox', { name: '搜索云端内容' }), { target: { value: 'absent' } });
  expect(screen.getByText('没有匹配的云端内容')).toBeTruthy();
  fireEvent.click(screen.getByText('返回条目库'));
  expect(back).toHaveBeenCalledOnce();
});
it('points unbound libraries to account settings without attempting a write', async () => {
  call.mockRejectedValueOnce('请先绑定资料库');
  render(<LibraryCloudContents root="one" onBack={vi.fn()} />);
  expect((await screen.findByRole('alert')).textContent).toContain('设置 → 账户与同步');
  expect(call.mock.calls).toEqual([[{ action: 'sync_cloud_contents', root: 'one' }]]);
});
it('offers retry only on failure and keeps pagination out of short lists', async () => {
  call.mockRejectedValueOnce('云端暂不可用');
  render(<LibraryCloudContents root="one" onBack={vi.fn()} />);
  expect((await screen.findByRole('alert')).textContent).toContain('云端暂不可用');
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  await screen.findByText('Cloud paper');
  expect(screen.queryByText('下一页')).toBeNull();
  expect(screen.queryByText('重试')).toBeNull();
  expect(call).toHaveBeenCalledTimes(2);
});
it('ignores a response from an earlier library and never shows old details', async () => {
  let finish!: (value: unknown) => void;
  call.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  call.mockResolvedValueOnce({ ...snapshot, items: [] });
  const view = render(<LibraryCloudContents root="one" onBack={vi.fn()} />);
  await waitFor(() => expect(call).toHaveBeenCalledOnce());
  view.rerender(<LibraryCloudContents root="two" onBack={vi.fn()} />);
  await screen.findByText('云端资料库暂无内容');
  finish(snapshot);
  await waitFor(() => expect(screen.getByText('云端资料库暂无内容')).toBeTruthy());
  expect(screen.queryByText('Cloud paper')).toBeNull();
});
it('keeps page changes and searches local and resets to the first page on search', async () => {
  const items = Array.from({ length: 51 }, (_, i) => ({ ...snapshot.items[0], title: 'Paper ' + i, id: String(i) }));
  call.mockResolvedValueOnce({ ...snapshot, items });
  render(<LibraryCloudContents root="one" onBack={vi.fn()} />);
  fireEvent.click(await screen.findByText('下一页'));
  expect(screen.getByText('Paper 50')).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox', { name: '搜索云端内容' }), { target: { value: 'Paper 0' } });
  expect(screen.getByText('Paper 0')).toBeTruthy();
  expect(screen.queryByText('下一页')).toBeNull();
  expect(call).toHaveBeenCalledOnce();
});

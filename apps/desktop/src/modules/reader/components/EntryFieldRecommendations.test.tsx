// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EntryFieldRecommendations } from './EntryFieldRecommendations';

const api = vi.hoisted(() => ({
  run: vi.fn(), save: vi.fn(), refresh: vi.fn(), settings: vi.fn(),
}));
vi.mock('@/shared/ipc/assistantApi', () => ({ getLlmSettings: api.settings }));
vi.mock('@/modules/assistant/sdk/modelTasks', () => ({ runJsonModelTask: api.run }));
vi.mock('@/shared/ipc/workspaceApi', () => ({
  readPdfReader: async () => ({ segments: [{ text: 'Published in 2025 by Ada Lovelace, DOI 10.1234/example' }], annotations: ['private'] }),
}));
vi.mock('@/shared/ipc/fieldDefinitionsApi', () => ({
  updateEntryField: api.save,
  readFieldDefinitions: async () => [
    { name: '发表年份', kind: 'date', date_precision: 'year' },
    { name: '作者', kind: 'text' }, { name: '出版社', kind: 'text', hidden: true }, { name: 'DOI', kind: 'text' },
  ],
}));
const remote = { name: 'Cloud', id: 'cloud', model: 'large', base_url: 'https://example.org/v1' };
const local = { name: 'Local', id: 'local', model: 'small', base_url: 'http://127.0.0.1:8080/v1' };
const entry = { id: 'id', title: 'paper', fields: { 作者: 'Existing' } };
afterEach(() => { cleanup(); vi.resetAllMocks(); });

async function open(profiles = [remote, local], simple?: string) {
  api.settings.mockResolvedValue({ profiles, assistant_profile_id: remote.id, model_routing: { simple, overrides: {} } });
  render(<EntryFieldRecommendations root="root" entry={entry} refresh={api.refresh} />);
  expect(api.settings).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '推荐属性' }));
  return screen.findByRole('button', { name: '生成推荐属性' });
}

it('prefers loopback and requires approval for evidence-backed empty fields', async () => {
  const button = await open();
  expect(api.run).not.toHaveBeenCalled();
  const quote = 'Published in 2025 by Ada Lovelace';
  api.run.mockResolvedValue({ suggestions: [
    { name: '发表年份', value: '2025', quote, source_id: 'paper' },
    { name: '作者', value: 'Ada', quote, source_id: 'paper' },
    { name: 'DOI', value: '10.1234/fake', quote, source_id: 'paper' },
  ] });
  fireEvent.click(button);
  await screen.findByText(quote);
  const call = api.run.mock.calls[0][0];
  expect(call.settings).toEqual(local);
  expect(call.prompt).not.toMatch(/private|作者|出版社/);
  expect(api.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /保存所选属性（1）/ }));
  await waitFor(() => expect(api.refresh).toHaveBeenCalledOnce());
  expect(api.save).toHaveBeenCalledExactlyOnceWith('root', 'id', expect.objectContaining({ name: '发表年份' }), null, '2025');
});

it('respects a configured simple task model and waits for approval', async () => {
  await open([remote, local], remote.id);
  expect(screen.getByText(/非本机地址.*example.org/)).toBeTruthy();
  expect(api.run).not.toHaveBeenCalled();
});

it('shows the remote origin before generation and aborts on close', async () => {
  const button = await open([remote]);
  expect(screen.getByText(/非本机地址.*example.org/)).toBeTruthy();
  api.run.mockReturnValue(new Promise(() => {}));
  fireEvent.click(button);
  await waitFor(() => expect(api.run).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole('button', { name: '取消生成' }));
  expect(api.run.mock.calls[0][0].abortSignal.aborted).toBe(true);
  expect(api.save).not.toHaveBeenCalled();
});

it('retains a rejected write for review and never repeats a successful write', async () => {
  const button = await open();
  const quote = 'Published in 2025 by Ada Lovelace, DOI 10.1234/example';
  const year = { name: '发表年份', value: '2025', quote, source_id: 'paper' };
  api.run.mockResolvedValue({ suggestions: [year, { ...year, name: 'DOI', value: '10.1234/example' }] });
  api.save.mockRejectedValueOnce(new Error('concurrent write'));
  fireEvent.click(button);
  fireEvent.click(await screen.findByRole('button', { name: /保存所选属性（2）/ }));
  expect((await screen.findByRole('alert')).textContent).toContain('发表年份');
  fireEvent.click(screen.getByRole('button', { name: /保存所选属性（1）/ }));
  await waitFor(() => expect(api.refresh).toHaveBeenCalledTimes(2));
  expect(api.save.mock.calls.map(call => call[2].name)).toEqual(['发表年份', 'DOI', '发表年份']);
});

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { revealServiceApiKey } from '@/shared/ipc/serviceKeyApi';
import { ServiceKeyInput } from './ServiceKeyInput';

vi.mock('@/shared/ipc/serviceKeyApi', () => ({ revealServiceApiKey: vi.fn() }));
const load = vi.mocked(revealServiceApiKey);
const change = vi.fn();
const base = { serviceName: '测试', 'aria-label': '测试输入', value: '', onChange: change };
const stored = { service: 'translation', provider: 'deepl', endpoint: 'https://example.invalid' } as const;
const eye = () => screen.getByRole('button', { name: '查看测试密钥' });
const field = () => screen.getByLabelText('测试输入') as HTMLInputElement;
beforeEach(() => { vi.resetAllMocks(); });
afterEach(cleanup);

it('masks a saved key without populating the draft and reveals it only on demand', async () => {
  load.mockResolvedValue('fixture-only');
  render(<ServiceKeyInput {...base} stored={stored} />);
  expect(field().placeholder).toMatch(/^•+$/);
  expect(field().value).toBe('');
  expect(load).not.toHaveBeenCalled();
  fireEvent.click(eye());
  await screen.findByDisplayValue('fixture-only');
  expect(load).toHaveBeenCalledWith(stored);
  expect(field().readOnly).toBe(true);
  expect(field().type).toBe('text');
  fireEvent.keyDown(field(), { key: 'Escape' });
  expect(field().value).toBe('');
  expect(field().type).toBe('password');
  expect(field().readOnly).toBe(false);
  expect(change).not.toHaveBeenCalled();
});

it('disables empty inputs and reveals a typed replacement locally until the window loses focus', () => {
  const view = render(<ServiceKeyInput {...base} />);
  expect(eye().hasAttribute('disabled')).toBe(true);
  view.rerender(<ServiceKeyInput {...base} stored={stored} value="draft-example" />);
  fireEvent.click(eye());
  expect(field().type).toBe('text');
  fireEvent.blur(window);
  expect(field().type).toBe('password');
  expect(field().value).toBe('draft-example');
  expect(load).not.toHaveBeenCalled();
});

it.each(['cancel', 'change service', 'start typing'])('discards a late response after %s', async action => {
  let finish!: (secret: string) => void;
  load.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const view = render(<ServiceKeyInput {...base} stored={stored} />);
  fireEvent.click(eye());
  if (action === 'cancel') fireEvent.click(screen.getByRole('button', { name: '取消查看测试密钥' }));
  if (action === 'change service') view.rerender(<ServiceKeyInput {...base} stored={{ service: 'tavily' }} />);
  if (action === 'start typing') fireEvent.change(field(), { target: { value: 'replacement' } });
  await act(async () => finish('outdated-example'));
  expect(field().value).toBe('');
  expect(field().type).toBe('password');
  expect(load).toHaveBeenCalledOnce();
});

it('never echoes an IPC error and permits retry', async () => {
  load.mockRejectedValueOnce('private-detail').mockResolvedValueOnce('fixture-only');
  render(<ServiceKeyInput {...base} stored={stored} />);
  fireEvent.click(eye());
  expect((await screen.findByRole('alert')).textContent).not.toContain('private-detail');
  fireEvent.click(eye());
  await screen.findByDisplayValue('fixture-only');
  fireEvent.click(screen.getByRole('button', { name: '隐藏测试密钥' }));
  expect(field().value).toBe('');
  expect(screen.queryByRole('alert')).toBeNull();
});

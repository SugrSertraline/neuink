// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DestructiveActionDialog } from './DestructiveActionDialog';

afterEach(cleanup);

it('prevents duplicate submissions and dismissals until a failed operation can be retried', async () => {
  const cancel = vi.fn();
  let reject!: () => void;
  const confirm = vi.fn(() => new Promise<void>((_, fail) => { reject = fail; }));
  render(<DestructiveActionDialog open title="删除笔记" confirmLabel="确认删除" description="删除提示"
    onCancel={cancel} onConfirm={confirm} />);
  const button = screen.getByRole('button', { name: '确认删除' });
  fireEvent.click(button);
  fireEvent.click(button);
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.keyDown(button, { key: 'Escape' });
  expect(confirm).toHaveBeenCalledOnce();
  expect(cancel).not.toHaveBeenCalled();
  reject();
  await screen.findByRole('alert');
  expect(button.hasAttribute('disabled')).toBe(false);
  fireEvent.keyDown(button, { key: 'Escape' });
  expect(cancel).toHaveBeenCalledOnce();
});

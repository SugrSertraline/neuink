// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Dialog, DialogContent, DialogTitle } from './dialog';

afterEach(cleanup);

it('keeps the close control visible and blocks escape and backdrop dismissal while busy', async () => {
  const change = vi.fn();
  const content = (busy: boolean) => <Dialog open onOpenChange={change}>
    <DialogContent closeDisabled={busy} aria-describedby={undefined}>
      <DialogTitle>测试</DialogTitle>
    </DialogContent>
  </Dialog>;
  const ui = render(content(true));
  const close = screen.getByRole('button', { name: '关闭对话框' }) as HTMLButtonElement;
  expect(close.disabled).toBe(true);
  await new Promise(resolve => setTimeout(resolve, 5));
  fireEvent.click(close);
  fireEvent.keyDown(document, { key: 'Escape' });
  const overlay = document.querySelector('[data-slot=dialog-overlay]')!;
  fireEvent.pointerDown(overlay, { button: 0 });
  expect(change).not.toHaveBeenCalled();
  ui.rerender(content(false));
  expect(close.disabled).toBe(false);
  fireEvent.click(close);
  expect(change).toHaveBeenCalledWith(false);
  change.mockClear();
  fireEvent.pointerDown(overlay, { button: 0 });
  expect(change).toHaveBeenCalledWith(false);
});

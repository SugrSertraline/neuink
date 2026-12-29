// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ContentPreviewDialog } from './ContentPreviewDialog';

afterEach(cleanup);

it('opens long content separately, preserves the parent selection and restores focus on Escape', async () => {
  const activate = vi.fn();
  const view = render(<div onClick={activate}>
    <ContentPreviewDialog label="查看原文依据" title="原文依据">
      <p>原文片段</p>
    </ContentPreviewDialog>
  </div>);
  const trigger = view.getByRole('button', { name: '查看原文依据' });
  expect(view.queryByText('原文片段')).toBeNull();
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = view.getByRole('dialog', { name: '原文依据' });
  expect(dialog.getAttribute('data-layout')).toBe('bounded');
  const text = view.getByText('原文片段');
  expect(text.closest('[data-slot="dialog-body"]')).toBeTruthy();
  fireEvent.click(text);
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  expect(view.queryByText('原文片段')).toBeNull();
  expect(activate).not.toHaveBeenCalled();
});

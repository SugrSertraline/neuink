// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { RetainedPaperRows } from './RetainedPaperRows';

it('skips hidden rows, preserves mounted inputs and refreshes on return', () => {
  const renderRows = vi.fn((title: string) => <input aria-label={title} />);
  const rows = (active: boolean, title: string) =>
    <RetainedPaperRows active={active}>{() => renderRows(title)}</RetainedPaperRows>;
  const ui = render(rows(false, 'initial'));
  expect(renderRows).not.toHaveBeenCalled();
  ui.rerender(rows(true, 'first'));
  const input = ui.getByLabelText('first') as HTMLInputElement;
  input.value = 'draft';
  ui.rerender(rows(false, 'second'));
  ui.rerender(rows(false, 'third'));
  expect(renderRows).toHaveBeenCalledOnce();
  ui.rerender(rows(true, 'latest'));
  expect(ui.getByLabelText('latest')).toBe(input);
  expect(input.value).toBe('draft');
  ui.unmount();
});

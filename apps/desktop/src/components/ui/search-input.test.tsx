// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SearchInput } from './search-input';

afterEach(cleanup);

it('clears a combobox without submitting its form and restores keyboard focus', () => {
  const change = vi.fn();
  const submit = vi.fn();
  render(<form onSubmit={submit}><SearchInput role="combobox" aria-expanded label="搜索" placeholder="检索"
    value="abc" onValueChange={change} /></form>);
  fireEvent.click(screen.getByRole('button', { name: '清除搜索' }));
  expect(change).toHaveBeenCalledWith('');
  expect(submit).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(screen.getByRole('combobox'));
});

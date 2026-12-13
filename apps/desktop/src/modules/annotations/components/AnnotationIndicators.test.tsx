// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ImportanceRating } from './AnnotationIndicators';

afterEach(cleanup);

it('previews the rating without changing the draft, then commits on click', () => {
  const change = vi.fn();
  render(<ImportanceRating value="normal" onChange={change} />);
  const core = screen.getByRole('button', { name: '设为3星' });
  fireEvent.mouseEnter(core);
  expect(screen.getByText('核心')).toBeTruthy();
  expect(core.getAttribute('aria-pressed')).toBe('false');
  fireEvent.mouseLeave(core.parentElement!);
  expect(screen.getByText('普通')).toBeTruthy();
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(core);
  expect(change).toHaveBeenCalledWith('core');
});

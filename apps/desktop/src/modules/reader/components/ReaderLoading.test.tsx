// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { ReaderLoading } from './ReaderLoading';

afterEach(cleanup);

it('shares the PDF animation and accessible loading state with reflow', () => {
  const view = render(<ReaderLoading />);
  const status = view.getByRole('status');
  expect(status.getAttribute('aria-busy')).toBe('true');
  expect(status.textContent).toBe('正在打开条目…');
  const indicator = status.querySelector('[aria-hidden="true"]')!;
  expect(indicator.querySelector('[class~="motion-safe:animate-spin"]')).toBeTruthy();
  expect(indicator.querySelector('svg')).toBeTruthy();
  view.rerender(<ReaderLoading reflow />);
  expect(view.getByRole('status').textContent).toBe('正在打开重排版…');
  expect(view.getByRole('status').querySelector('[aria-hidden="true"]')).toBe(indicator);
});

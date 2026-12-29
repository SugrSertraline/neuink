// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { initialWorkspaceSurfaceLayout, workspaceSurfaceReducer } from '@/app/workspaceSurface';
import { RetainedReaderTab } from './RetainedReaderTab';

it('keeps the workspace identity for an already focused pane', () => {
  const state = initialWorkspaceSurfaceLayout;
  expect(workspaceSurfaceReducer(state, { type: 'focus', pane: state.focusedPane })).toBe(state);
  expect(workspaceSurfaceReducer(state, { type: 'open', surface: state.left })).toBe(state);
});

it('pauses inactive tab refreshes and reuses the DOM with fresh content on activation', () => {
  const paint = vi.fn((title: string) => <input aria-label={title} />);
  const tab = (active: boolean, title: string) => <RetainedReaderTab paused active={active}>{() => paint(title)}</RetainedReaderTab>;
  const ui = render(tab(true, 'first'));
  const input = ui.getByLabelText('first');
  ui.rerender(tab(false, 'first'));
  ui.rerender(tab(false, 'second'));
  expect(paint).toHaveBeenCalledTimes(2);
  ui.rerender(tab(true, 'latest'));
  expect(ui.getByLabelText('latest')).toBe(input);
  ui.unmount();
});

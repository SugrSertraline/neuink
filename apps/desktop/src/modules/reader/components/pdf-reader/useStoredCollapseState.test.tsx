// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { useStoredCollapseState } from './useStoredCollapseState';

describe('useStoredCollapseState', () => {
  beforeEach(() => window.localStorage.clear());

  it('keeps source previews independent from the expanded records workspace', () => {
    const source = renderHook(() => useStoredCollapseState('sourceCollapsed'));
    const workspace = renderHook(() => useStoredCollapseState('recordSourceCollapsed', false));

    expect(source.result.current.collapsed).toBe(true);
    expect(workspace.result.current.collapsed).toBe(false);
  });

  it('restores the last toggle state from local storage', () => {
    const first = renderHook(() =>
      useStoredCollapseState('sourceCollapsed')
    );

    act(() => first.result.current.toggleCollapsed());
    first.unmount();

    const restored = renderHook(() =>
      useStoredCollapseState('sourceCollapsed')
    );
    expect(restored.result.current.collapsed).toBe(false);
  });
});

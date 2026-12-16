// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRelationHover } from './useRelationHover';

describe('relation hover ownership', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const settle = () => act(() => { vi.advanceTimersByTime(200); });

  it('ignores quick crossings, dragging, wheel movement and cancelled previews', () => {
    const { result } = renderHook(() => useRelationHover());
    for (const id of ['tag', 'entry', 'note', null]) {
      act(() => { result.current.setLabel(id); vi.advanceTimersByTime(75); });
      expect(result.current.hoveredId).toBeNull();
    }
    act(() => { result.current.setCanvas('a'); result.current.beginDrag(); result.current.setCanvas('b'); });
    settle();
    expect(result.current.hoveredId).toBeNull();
    act(() => { window.dispatchEvent(new Event('pointerup')); result.current.zooming(); result.current.setLabel('c'); });
    settle();
    expect(result.current.hoveredId).toBeNull();
    act(() => { result.current.setLabel('a'); result.current.clear(); });
    settle();
    expect(result.current.hoveredId).toBeNull();
    act(() => result.current.setCanvas('last'));
    settle();
    expect(result.current.hoveredId).toBe('last');
  });
  it('does not flicker when the canvas loses its ray target underneath a DOM label', () => {
    const { result } = renderHook(() => useRelationHover());
    act(() => result.current.setCanvas('a'));
    settle();
    act(() => result.current.setLabel('a'));
    act(() => result.current.setCanvas(null));
    expect(result.current.hoveredId).toBe('a');
    act(() => result.current.setCanvas('b'));
    expect(result.current.hoveredId).toBe('a');
    act(() => result.current.setLabel(null));
    expect(result.current.hoveredId).toBe('a');
    settle();
    expect(result.current.hoveredId).toBeNull();
    act(() => result.current.setCanvas('b'));
    settle();
    expect(result.current.hoveredId).toBe('b');
  });
  it('retains keyboard focus after pointer exit and clears all ownership when deactivated', () => {
    const { result } = renderHook(() => useRelationHover());
    act(() => result.current.setFocus('a'));
    expect(result.current.hoveredId).toBe('a');
    act(() => result.current.setLabel('b'));
    settle();
    expect(result.current.hoveredId).toBe('b');
    act(() => result.current.setLabel(null));
    settle();
    expect(result.current.hoveredId).toBe('a');
    act(() => result.current.clear());
    expect(result.current.hoveredId).toBeNull();
    act(() => result.current.setCanvas('c'));
    act(() => result.current.setFocus(null));
    settle();
    expect(result.current.hoveredId).toBe('c');
    act(() => window.dispatchEvent(new Event('blur')));
    expect(result.current.hoveredId).toBeNull();
  });
});

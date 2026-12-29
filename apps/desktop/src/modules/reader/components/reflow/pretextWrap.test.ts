import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearCache, prepare } from '@chenglou/pretext';
import { layoutWrapBands } from './pretextWrap';

// Keep the real Pretext breaker. Only the canvas font metrics are deterministic.
beforeEach(() => {
  vi.stubGlobal('OffscreenCanvas', class {
    getContext() { return { measureText: (text: string) => ({ width: Array.from(text).length * 10 }) }; }
  });
});
afterEach(() => { clearCache(); vi.unstubAllGlobals(); });

it('switches between full and obstructed line widths and stops at the last character', () => {
  const paragraph = prepare('文字环绕测试'.repeat(4), '16px sans-serif');
  // Ten characters above the figure, five beside it, then three beside both pins.
  expect(layoutWrapBands(paragraph, 100, 20, [
    { start: 20, end: 260, inset: 50 }, { start: 40, end: 200, inset: 70 }
  ])).toEqual([{ start: 20, end: 40, inset: 50 }, { start: 40, end: 100, inset: 70 }]);
});

it('honours hard breaks and leaves the gap between two pinned pictures full width', () => {
  const paragraph = prepare('a\nb\nc\nd', '16px sans-serif', { whiteSpace: 'pre-wrap' });
  expect(layoutWrapBands(paragraph, 200, 24, [
    { start: -15, end: 21, inset: 80 }, { start: 49, end: 115, inset: 50 }
  ])).toEqual([{ start: 0, end: 24, inset: 80 }, { start: 48, end: 96, inset: 50 }]);
});

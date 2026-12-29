// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useReflowPinWrap } from './useReflowPinWrap';

it('anchors a partially visible table during chart interaction without any wrapped picture', () => {
  const scroll = document.createElement('div');
  scroll.innerHTML = '<article class="reflow-reading-surface"><section data-experiment-chart><button>展开对照</button><button>散点图</button></section><button>正文</button></article>';
  document.body.append(scroll);
  scroll.scrollTop = 320;
  const [expand, scatter, other] = scroll.querySelectorAll('button');
  const rows: Parameters<typeof useReflowPinWrap>[2] = { shouldAdjustScrollPositionOnItemSizeChange: undefined };
  const ref = { current: scroll };
  const hook = renderHook(() => useReflowPinWrap(null, ref, rows));
  try {
    for (const target of [expand, scatter]) {
      target.focus();
      const adjust = rows.shouldAdjustScrollPositionOnItemSizeChange!;
      const instance = {} as Parameters<typeof adjust>[2];
      const row = { index: 1, key: 'table', start: 100, end: 600, size: 500, lane: 0 };
      expect(adjust(row, 276, instance)).toBe(false);
      expect(adjust({ ...row, end: 300, size: 200 }, 24, instance)).toBe(true);
    }
    other.focus();
    expect(rows.shouldAdjustScrollPositionOnItemSizeChange).toBeUndefined();
    expand.focus();
  } finally {
    hook.unmount();
    scroll.remove();
  }
  expect(rows.shouldAdjustScrollPositionOnItemSizeChange).toBeUndefined();
});

import { expect, it, vi } from 'vitest';
import { pdfRecordWidth } from './readerConstants';
import { stackPositions, trackCard } from './recordStack';

it('places a restored lane once without publishing temporary positions on re-registration', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  try {
    const host = { clientHeight: 800 } as HTMLElement;
    const card = (top: number) => ({ element: { offsetHeight: 80 } as HTMLElement, side: 'left', top, place: vi.fn() });
    const a = card(40), b = card(60);
    const clearB = trackCard(host, b);
    let clearA = trackCard(host, a);
    await Promise.resolve();
    expect(b.place.mock.calls).toEqual([[160]]);
    clearA();
    clearA = trackCard(host, a);
    await Promise.resolve();
    expect(b.place.mock.calls).toEqual([[160]]);
    clearA();
    await Promise.resolve();
    expect(b.place.mock.calls).toEqual([[160], [60]]);
    clearB();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('keeps source order, real card heights and toolbar clearance within a single lane', () => {
  expect(stackPositions([{ top: 150, height: 70 }, { top: 50, height: 130 }, { top: 600, height: 50 }]))
    .toEqual([220, 50, 600]);
  expect(stackPositions([{ top: 50, height: 130 }, { top: 50, height: 30 }, { top: 80, height: 55 }]))
    .toEqual([50, 220, 290]);
});

it('caps both lanes on wide screens and keeps cards compact on narrow screens', () => {
  expect(pdfRecordWidth(1920)).toBe(280);
  expect(pdfRecordWidth(1048)).toBe(240);
  expect(pdfRecordWidth(800)).toBe(200);
});

it('orders cards by segment center even if opened bottom first or the last card is tall', () => {
  expect(stackPositions([
    { top: 8, center: 520, height: 60 },
    { top: 8, center: 130, height: 52 },
    { top: 8, center: 190, height: 200 },
  ], 900)).toEqual([490, 104, 196]);
});

it('packs cards above the document edge without reversing the arrows', () => {
  expect(stackPositions([
    { top: 8, center: 580, height: 70 },
    { top: 8, center: 550, height: 50 },
  ], 600)).toEqual([522, 432]);
});

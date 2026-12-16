import { expect, it } from 'vitest';
import { directionPath, placeLabel } from './relationOverlay';

const from = { id: 'a', x: 25, y: 100, depth: 1, visible: true };
const to = { ...from, id: 'b', x: 390 };
const bounds = { width: 420, height: 290 };

it('flips labels at either edge and leaves an unobstructed arrow between them', () => {
  const a = placeLabel(from, 90, 36, bounds, [], true)!;
  const b = placeLabel(to, 90, 36, bounds, [a], false)!;
  expect([a.side, b.side]).toEqual(['right', 'left']);
  const labels = new Map([['a', a], ['b', b]]);
  expect(directionPath(from, to, labels)).toMatch(/^M132,100L283,100/);
  expect(directionPath(to, from, labels)).toMatch(/^M283,100L132,100/);
  expect(directionPath(from, from, labels)).toBe('');
});

it('uses the space above a crowded node and keeps the hover side stable', () => {
  const point = { ...from, x: 200 };
  const blocked = [{ x: 80, y: 92, width: 240, height: 16 }];
  expect(placeLabel(point, 90, 36, bounds, blocked, true)?.side).toBe('above');
  expect(placeLabel(point, 90, 36, bounds, [], false, 'left')?.side).toBe('left');
});

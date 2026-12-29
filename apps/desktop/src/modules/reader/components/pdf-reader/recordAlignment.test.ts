import { expect, it } from 'vitest';
import { recordGuides } from './recordAlignment';

const bounds = { width: 1200, height: 850 };
const peer = { left: 90, top: 120, width: 320, height: 170 };
const card = { left: 127, top: 520, width: 280, height: 100 };

it('uses the closest edge and spans both cards, regardless of opening order', () => {
  const other = { ...peer, left: 85 };
  for (const targets of [[peer, other], [other, peer]]) {
    const { x, y } = recordGuides(card, targets, bounds, 1, 1);
    expect(x?.offset).toBe(125);
    expect(x?.position).toBe(405);
    expect(x!.start).toBeLessThan(peer.top);
    expect(x!.start + x!.length).toBeGreaterThan(card.top + card.height);
    expect(y).toBeUndefined();
  }
});

it('aligns centers for differently sized cards and never pulls a card outside the stage', () => {
  const centered = recordGuides({ ...card, left: 112, top: 151 }, [peer], bounds, 1, 1);
  expect(centered.x).toMatchObject({ offset: 110, position: 250 });
  expect(centered.y).toMatchObject({ offset: 155, position: 205 });
  const clipped = recordGuides({ ...card, top: 9 }, [{ ...peer, top: 6 }], bounds, 1, 1);
  expect(clipped.y?.offset).toBe(8);
});

it('supports single-card center and margin guides with a screen-space threshold', () => {
  expect(recordGuides({ ...card, left: 466, top: 736 }, [], bounds, 1, 1)).toMatchObject({
    x: { offset: 460, position: 600 }, y: { offset: 742, position: 842 },
  });
  const outside = recordGuides({ ...card, left: 466, top: 736 }, [], bounds, .8, .8);
  expect(outside.x).toBeUndefined();
  expect(outside.y).toBeUndefined();
});

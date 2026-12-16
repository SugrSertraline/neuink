// Sort by the arrow target in document coordinates. Different card heights
// must not invert the order of the targets when their preferred tops overlap.
type Slot = { top: number; height: number; center?: number };
const clearance = 40;
export function stackPositions(cards: Slot[], limit = Infinity) {
  const positions: number[] = [];
  const ordered = cards.map((card, index) => ({ ...card, index }))
    .sort((a, b) => (a.center ?? a.top) - (b.center ?? b.top));
  let bottom = -clearance;
  for (const { top, height, center, index } of ordered) {
    const preferred = center === undefined || !height ? top : Math.max(8, center - height / 2);
    const y = Math.max(preferred, bottom + clearance);
    positions[index] = y;
    bottom = y + height;
  }
  // At the bottom of the document, move the group upward while preserving
  // spacing. If the lane is taller than the paper, keep the overflow scrollable.
  if (bottom > limit - 8) {
    const required = ordered.reduce((sum, item) => sum + item.height + clearance, 0) - clearance;
    let end = Math.max(limit - 8, required + 8);
    for (let i = ordered.length - 1; i >= 0; i--) {
      const { index, height } = ordered[i];
      positions[index] = Math.min(positions[index], end - height);
      end = positions[index] - clearance;
    }
  }
  return positions;
}

type Card = { element: HTMLElement; side: string; top: number; center?: number; place: (top: number) => void };
type Lane = { cards: Map<HTMLElement, Card>; pending: boolean };
const hosts = new WeakMap<HTMLElement, Map<string, Lane>>();
const lastPosition = new WeakMap<Card['place'], number>();

export function trackCard(host: HTMLElement, card: Card) {
  const sides = hosts.get(host) ?? new Map<string, Lane>();
  hosts.set(host, sides);
  const lane = sides.get(card.side) ?? { cards: new Map<HTMLElement, Card>(), pending: false };
  sides.set(card.side, lane);
  lane.cards.set(card.element, card);
  // Layout effects detach and reattach several cards in the same commit.
  // Publishing each intermediate stack can recursively trigger another commit.
  const schedule = () => {
    if (lane.pending) return;
    lane.pending = true;
    queueMicrotask(() => {
      lane.pending = false;
      if (!lane.cards.size || !host.clientHeight) return;
      const cards = [...lane.cards.values()];
      const positions = stackPositions(cards.map(({ element, top, center }) =>
        ({ top, center, height: element.offsetHeight })), host.clientHeight);
      cards.forEach(({ place }, i) => {
        if (lastPosition.get(place) === positions[i]) return;
        lastPosition.set(place, positions[i]);
        place(positions[i]);
      });
    });
  };
  const observer = new ResizeObserver(schedule);
  observer.observe(card.element);
  schedule();
  return () => {
    observer.disconnect();
    if (lane.cards.get(card.element) === card) lane.cards.delete(card.element);
    schedule();
  };
}

export function recordSource(host: HTMLElement, uid: string) {
  if (typeof CSS !== 'undefined' && CSS.escape) {
    const id = CSS.escape(uid);
    return host.querySelector<HTMLElement>(`[data-segment-uid="${id}"],[data-source-segment-uid="${id}"]`);
  }
  return Array.from(host.querySelectorAll<HTMLElement>('[data-segment-uid],[data-source-segment-uid]'))
    .find(el => el.dataset.segmentUid === uid || el.dataset.sourceSegmentUid === uid);
}

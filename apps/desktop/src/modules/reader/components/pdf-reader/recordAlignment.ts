import { RECORD_EDGE_GAP as gap } from './readerConstants';

type Size = { width: number; height: number };
export type RecordRect = Size & { left: number; top: number };
type Guide = { position: number; start: number; length: number; offset: number };
export type RecordGuides = { x?: Guide; y?: Guide };

// Compare like edges and midpoints independently, in the reader's coordinate system.
// The tolerance is measured in pointer pixels, even under a scaled reader.
const tolerance = 7;
const anchors = [0, 0.5, 1];

export function recordGuides(card: RecordRect, peers: RecordRect[], bounds: Size, sx: number, sy: number): RecordGuides {
  function nearest(vertical: boolean, scale: number): Guide | undefined {
    const pos = vertical ? 'left' : 'top';
    const size = vertical ? 'width' : 'height';
    const cross = vertical ? 'top' : 'left';
    const span = vertical ? 'height' : 'width';
    const limit = bounds[size] - gap - card[size];
    let best: Guide | undefined;
    function consider(position: number, anchor: number, peer?: RecordRect) {
      const offset = position - card[size] * anchor;
      const distance = Math.abs(offset - card[pos]);
      if (offset < gap || offset > limit || distance > tolerance * scale) return;
      if (best && distance >= Math.abs(best.offset - card[pos])) return;
      const start = Math.max(0, Math.min(card[cross], peer?.[cross] ?? card[cross]) - 18);
      const end = Math.min(bounds[span], Math.max(card[cross] + card[span], peer ? peer[cross] + peer[span] : 0) + 18);
      best = { position, offset, start, length: end - start };
    }
    for (const peer of peers) {
      for (const anchor of anchors) consider(peer[pos] + peer[size] * anchor, anchor, peer);
    }
    for (const anchor of anchors) consider(gap + (bounds[size] - gap * 2) * anchor, anchor);
    return best;
  }
  return { x: nearest(true, sx), y: nearest(false, sy) };
}

export function recordRect(rect: DOMRect, origin: DOMRect, sx: number, sy: number): RecordRect {
  return {
    left: (rect.left - origin.left) * sx, top: (rect.top - origin.top) * sy,
    width: rect.width * sx, height: rect.height * sy,
  };
}

export function visibleRecordRects(peers: HTMLElement[], stage: DOMRect, viewport: DOMRect, sx: number, sy: number) {
  const targets: RecordRect[] = [];
  for (const peer of peers) {
    if (!peer.isConnected || peer.getAttribute('aria-hidden') === 'true') continue;
    const rect = peer.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.bottom <= viewport.top || rect.top >= viewport.bottom ||
        rect.right <= viewport.left || rect.left >= viewport.right) continue;
    targets.push(recordRect(rect, stage, sx, sy));
  }
  return targets;
}

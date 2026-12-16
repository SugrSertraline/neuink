import { useLayoutEffect, useState, type RefObject } from 'react';
import type { ReadingSentence } from '../../translation/sentenceAlignment';
import { pdfPageContentRect } from './pdfCanvasDom';
import type { PdfSentenceGeometry, PdfSentenceRect } from './pdfSentenceHover';
import type { SegmentRegionItem } from './types';

export function PdfSentenceHighlight({ index, rects }: { index: number; rects: PdfSentenceRect[] }) {
  return <div className="pointer-events-none absolute inset-0 z-[3]" aria-hidden="true" data-pdf-hover-sentence={index}>
    {rects.map(([left, top, right, bottom], i) => <span key={i}
      className="absolute rounded-sm bg-primary/15 ring-1 ring-primary/35"
      style={{ left: `${left / 10}%`, top: `${top / 10}%`, width: `${(right - left) / 10}%`, height: `${(bottom - top) / 10}%` }} />)}
  </div>;
}

export function RecordSentenceHighlight({ host, region, pair, measure }: {
  host: RefObject<HTMLDivElement | null>;
  region: SegmentRegionItem;
  pair: ReadingSentence;
  measure: (element: HTMLDivElement, region: SegmentRegionItem, rect: DOMRect) => PdfSentenceGeometry[] | null;
}) {
  const [rects, setRects] = useState<PdfSentenceRect[]>([]);
  useLayoutEffect(() => {
    const element = host.current;
    const layer = element?.querySelector('.pdf-text-layer');
    if (!element || !layer) return;
    const update = () => {
      const sentences = measure(element, region, pdfPageContentRect(element));
      setRects(sentences?.flatMap(({ linkedSentenceIndex: i, rects }) =>
        i !== null && i >= pair.sourceStartIndex && i < pair.sourceEndIndex ? rects : []) ?? []);
    };
    update();
    // PDF.js commits the text layer asynchronously, including after a zoom change.
    const observer = new MutationObserver(update);
    observer.observe(layer, { childList: true });
    return () => observer.disconnect();
  }, [host, region, pair, measure]);
  return rects.length ? <PdfSentenceHighlight index={pair.sourceStartIndex} rects={rects} /> : null;
}

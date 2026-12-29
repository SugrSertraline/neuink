import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { alignHoverTranslation } from '../../translation/sentenceAlignment';
import type { PdfSentenceGeometry } from './pdfSentenceHover';
import type { SegmentRegionItem } from './types';

export type PdfSentenceHover = { regionId: string; sentence: PdfSentenceGeometry | null };

// Crossing intervening lines on the way to the preview should not retarget its buttons.
const SENTENCE_SWITCH_MS = 90;

export function usePdfSentenceHover() {
  const [current, setCurrent] = useState<PdfSentenceHover | null>(null);
  const pending = useRef<{ target: PdfSentenceHover; timer: number } | null>(null);
  const cancel = useCallback(() => {
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);

  const show = (next: PdfSentenceHover | null, deferSwitch = false) => {
    if (next && pending.current?.target.sentence === next.sentence && pending.current?.target.regionId === next.regionId) return;
    cancel();
    if (deferSwitch && next?.sentence && current?.sentence && next.regionId === current.regionId) {
      if (current.sentence === next.sentence) return;
      pending.current = { target: next, timer: window.setTimeout(() => {
        pending.current = null;
        setCurrent(next);
      }, SENTENCE_SWITCH_MS) };
      return;
    }
    setCurrent(previous => previous?.regionId === next?.regionId && previous?.sentence === next?.sentence ? previous : next);
  };
  return { current, show, cancel };
}

/** A missing sentence match must not discard the saved paragraph translation. */
export function usePdfSentencePreview(hovered: PdfSentenceHover | null, region?: SegmentRegionItem, translated?: string | null) {
  const paragraphTranslation = translated?.trim() || null;
  const paragraphSource = region?.sourceSegment.markdown || region?.sourceSegment.text;
  const sentence = hovered?.sentence;
  const index = sentence?.linkedSentenceIndex ?? null;
  // Only align once when moving across the same paragraph.
  const paired = useMemo(() => paragraphSource && paragraphTranslation
    ? alignHoverTranslation(paragraphSource, paragraphTranslation) : null, [paragraphSource, paragraphTranslation]);
  if (!hovered || !region) return null;
  const translation = paired?.find(({ match }) => match && index !== null && index >= match.sourceStartIndex && index < match.sourceEndIndex)
    ?.translation.trim() || null;
  return {
    regionId: region.id, source: sentence?.source ?? '', translation, paragraphTranslation,
    paragraphSource: paragraphSource ?? '',
  };
}

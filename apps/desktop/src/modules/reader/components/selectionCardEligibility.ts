import { sourceQuoteMatch } from '@/modules/ideation/sourceQuoteMatch';
import type { SourceSegment } from '@/shared/types/domain';

export type EligibleCardSelection = {
  eligible: true;
  segmentUid: string;
  pageIdx: number;
  quote: string;
  segmentText: string;
};

const messages = {
  derived: '请在原文层划选提卡（或手动新建卡片）。',
  unparsed: '请先解析论文后再划选提卡（或手动新建卡片）。',
  boundary: '首期请在同一段内划选（含公式可改用重排视图或手动建卡）。',
  tooLong: '选区过长，请缩小划选范围或手动新建卡片。',
};
type Reason = keyof typeof messages;
export type SelectionCardEligibility = EligibleCardSelection | { eligible: false; reason: Reason; message: string };

export function ineligibleCardSelection(reason: Reason): SelectionCardEligibility {
  return { eligible: false, reason, message: messages[reason] };
}

export function checkCardSelection(segment: SourceSegment, quote: string): SelectionCardEligibility {
  // The existing collection validator limits an excerpt to 20,000 UTF-8 bytes.
  if (new TextEncoder().encode(quote).length > 20_000) return ineligibleCardSelection('tooLong');
  const segmentText = segment.markdown ?? segment.text;
  if (sourceQuoteMatch(segmentText, quote, { legacyPrefix: false }) === 'missing') return ineligibleCardSelection('boundary');
  return { eligible: true, segmentUid: segment.uid, pageIdx: segment.page_idx, quote, segmentText };
}

export type ExtractCardHandler = (selection: EligibleCardSelection) => void;

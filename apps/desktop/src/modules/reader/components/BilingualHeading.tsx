import type { ReactNode } from 'react';
import { SourceSnapshotPreview } from '@/shared/components/SourceSnapshotPreview';
import type { SourceSegment } from '@/shared/types/domain';

// A line break from PDF extraction is not a separate heading. Keep inline
// Markdown and math for the reader's existing renderer.
function headingText(value: string) {
  return value.trim().replace(/^#{1,6}\s+/, '').replace(/\s*[\r\n]+\s*/g, ' ');
}

export function BilingualHeading({ source, translation, renderText }: {
  source: string;
  translation: string;
  renderText: (text: string) => ReactNode;
}) {
  const original = headingText(source);
  const translated = headingText(translation);
  const reverse = /\p{Script=Han}/u.test(original) && !/\p{Script=Han}/u.test(translated) && /[a-z]/i.test(translated);
  const [first, second] = reverse ? [translated, original] : [original, translated];
  // Keep a common section number once, e.g. “2.1 Methods   方法”.
  const number = /^(\d{1,3}(?:\.\d+)*)[.)、]?\s+/;
  const prefix = first.match(number)?.[1];
  const trailing = prefix && second.match(number)?.[1] === prefix ? second.replace(number, '') : second;

  const firstOrigin = first === second || !reverse ? 'source' : 'derived';
  const secondOrigin = reverse ? 'source' : 'derived';

  return <div role="group" aria-label="双语标题" className="flex min-w-0 flex-wrap items-baseline gap-x-[0.65em] gap-y-1 font-semibold text-foreground">
    <div data-reading-selection-origin={firstOrigin} className="min-w-0 max-w-full [overflow-wrap:anywhere]">{renderText(first)}</div>
    {first !== second && <div data-reading-selection-origin={secondOrigin} className="min-w-0 max-w-full font-medium text-foreground/75 [overflow-wrap:anywhere]">{renderText(trailing)}</div>}
  </div>;
}

export function BilingualHeadingPreview({ segment, translation, sourceEntryId, workspaceRoot }: {
  segment: SourceSegment; translation: string; sourceEntryId: string; workspaceRoot: string | null;
}) {
  const source = segment.markdown?.replace(/!\[[^\]]*\]\([^)]+\)/g, '').trim() || segment.text;
  return <BilingualHeading source={source} translation={translation}
    renderText={markdown => <SourceSnapshotPreview allowScroll={false} compact markdown={markdown}
      segmentType="heading" sourceEntryId={sourceEntryId} workspaceRoot={workspaceRoot} />} />;
}

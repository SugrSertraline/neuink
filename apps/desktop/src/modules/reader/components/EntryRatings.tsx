import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { readFieldDefinitions, type FieldDefinition } from '@/shared/ipc/fieldDefinitionsApi';
import { isRatingField, venueField } from '@/modules/library/components/venueRatings';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import { useTabVisible } from './RetainedReaderTab';
import { useVenueRatings } from './useVenueRatings';
import { fieldReviewKey, readFieldReview } from './fieldReviewStore';

// A read-only view, including for externally managed records. No generation or writes.
export function EntryRatings({ root, entry, saved, byline }: {
  root?: string | null; entry: LibraryEntry; saved: [string,string][]; byline: [string,string][];
}) {
  const active = useTabVisible();
  const fields = entry.fields;
  const venue = fields[venueField]?.trim() ?? '';
  const key = fieldReviewKey(root ?? '', entry.id, entry.pdfContentHash);
  const [targets, setTargets] = useState<FieldDefinition[]>([]);
  useEffect(() => {
    if (!active || !root || !venue || readFieldReview(key)?.dismissed) return;
    let cancelled = false;
    void readFieldDefinitions(root).then(defs => {
      if (!cancelled) setTargets(defs.some(d => d.name === venueField && !d.hidden)
        ? defs.filter(d => isRatingField(d) && (d.name === 'CCF 等级' || d.name === 'JCR 分区')) : []);
    }).catch(() => { if (!cancelled) setTargets([]); });
    return () => { cancelled = true; };
  }, [active, key, root, venue]);
  const { review } = useVenueRatings(key, root ?? '', venue, targets, undefined, active && !!root,
    { type: fields['出版类型'], issn: fields.ISSN }, false);
  const live = review?.rows ?? [];
  return <>
    {byline.length > 0 && <div className="entry-overview-breakable mt-1 flex flex-wrap items-baseline gap-x-2 text-sm leading-6 text-muted-foreground">
      {byline.map(([name, value], index) => {
        const label = name === venueField ? review?.canonical ?? value : value;
        return <span key={name} title={label !== value ? value : undefined}>
          {index > 0 && <span aria-hidden="true" className="mr-2">·</span>}{label}
        </span>;
      })}
    </div>}
    {(saved.length > 0 || live.length > 0) && <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="论文评级">
    {saved.filter(([name]) => !live.some(item => item.name === name)).map(([name,value]) =>
      <Badge key={name} variant="secondary" className="max-w-full whitespace-normal [overflow-wrap:anywhere]">{name} {value}</Badge>)}
    {live.map(row => {
      const previous = fields[row.name];
      return <Badge key={row.name} title={`${row.quote}\n${row.source}`} variant="secondary" className="max-w-full whitespace-normal">
        {row.name === 'CCF 等级' ? 'CCF' : 'JCR'} {row.value} · {row.year}
        {previous && previous !== row.value && `（已存 ${previous}）`}
      </Badge>;
    })}
    </div>}
  </>;
}

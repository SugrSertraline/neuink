import { useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { StatusBadge, TagBadges } from '@/modules/reader/components/EntryDisplay';
import type { LibraryEntry } from './LibrarySidebar';
import { dateLabel, groupMetadata } from './entryMetadata';

function compactRating([name, value]: [string, string]) {
  if (name === '收录情况') return value;
  const label = name.replace(/ 等级$| ?分区$/, '');
  return value.startsWith(label) ? value : `${label} ${value}`;
}

export function EntrySidebarSummary({ entry }: { entry: LibraryEntry }) {
  const { byline, ratings, details, description } = useMemo(() => groupMetadata(entry.fields), [entry.fields]);
  const author = byline.find(([key]) => key === '作者')?.[1];
  const publication = [...new Set(byline.filter(([key]) => key !== '作者').map(([, value]) => value))].join(' · ');
  const reading = details.find(([key]) => key === '阅读状态')?.[1];
  const added = dateLabel(entry.createdAt, '添加');
  const ranking = ratings.map(compactRating).join(' · ');

  return <div role="group" aria-label="条目摘要" className="min-w-0 space-y-1.5 text-xs">
    <div className="line-clamp-2 text-[13px] font-semibold leading-5 [overflow-wrap:anywhere]" title={entry.title}>{entry.title}</div>
    {(author || publication || ranking) && <div className="min-w-0 leading-[1.6] text-muted-foreground">
      {author && <p className="truncate" title={author}>{author}</p>}
      {publication && <p className="truncate" title={publication}>{publication}</p>}
      {ranking && <p className="line-clamp-2 text-foreground [overflow-wrap:anywhere]" title={ranking}>{ranking}</p>}
    </div>}
    {!byline.length && description && <p className="line-clamp-2 leading-5 text-muted-foreground [overflow-wrap:anywhere]">{description}</p>}
    {entry.tags.length > 0 && <TagBadges tags={entry.tags} compact />}
    {(entry.pdfFileName || reading || added) && <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
      {entry.pdfFileName && <StatusBadge status={entry.status} />}
      {reading && <span className="truncate" title={reading}>{reading}</span>}
      {added && <span className="whitespace-nowrap tabular-nums">{added}</span>}
    </div>}
  </div>;
}

const VISIBLE_TAG_LIMIT = 10;

export function CompactEntryTags({ tags, children }: { tags: string[]; children?: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? tags : tags.slice(0, VISIBLE_TAG_LIMIT);
  return <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
    {visible.map(path => <span key={path}
      className="entry-overview-breakable min-w-0 rounded-md bg-secondary px-2 py-1 text-xs text-secondary-foreground">{path}</span>)}
    {tags.length > VISIBLE_TAG_LIMIT && <Button type="button" size="xs" variant="ghost"
      aria-expanded={expanded} aria-label={expanded ? '收起标签' : `展开全部 ${tags.length} 个标签`}
      onClick={() => setExpanded(value => !value)}>
      {expanded ? '收起标签' : `另有 ${tags.length - VISIBLE_TAG_LIMIT} 个标签`}
    </Button>}
    {children}
  </div>;
}

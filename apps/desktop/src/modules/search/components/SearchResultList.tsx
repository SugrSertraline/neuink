import { searchSettings, settingsCategory } from '@/modules/settings/settingsCatalog';
import { AlertTriangle, FileText, Loader2, StickyNote, TextSearch } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import {
  CommandGroup,
  CommandItem,
  CommandList
} from '@/components/ui/command';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/components/ui/empty';
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger
} from '@/components/ui/hover-card';
import { cn } from '@/lib/utils';
import type { SearchHit, SearchResults } from '@/shared/ipc/workspaceApi';

import { SearchResultPreview } from './SearchResultPreview';

type SearchResultListProps = {
  className?: string;
  busy?: boolean;
  error?: string | null;
  hoverPreviewEnabled?: boolean;
  results: SearchResults | null;
  root: string | null;
  onOpenResult: (hit: SearchHit) => void;
  onMarkBadResult?: () => void;
  settingsQuery?: string;
  onOpenSetting?: (id: string) => void;
};

export function SearchResultList(props: SearchResultListProps) {
  const settings = props.onOpenSetting ? searchSettings(props.settingsQuery ?? '') : [];
  if (!settings.length && !props.results?.total_hit_count) return <SearchDocumentResults {...props} />;
  return <CommandList className={cn('search-result-scrollbar min-h-0 max-h-none overflow-x-hidden overflow-y-scroll overscroll-contain', props.className)}>
    {!!props.results?.total_hit_count && <SearchDocumentResults {...props} className={undefined} />}
    {settings.length > 0 && <CommandGroup heading="设置" className="p-2">
      {settings.map(item => <CommandItem key={item.id} value={`setting:${item.id}`} onSelect={() => props.onOpenSetting?.(item.id)} className="items-start py-2.5">
        <span className="min-w-0 flex-1"><span className="block text-[13px]">{item.title}</span>
          <span className="mt-1 block text-xs text-muted-foreground">设置 › {settingsCategory(item.tab).title}</span></span>
      </CommandItem>)}
    </CommandGroup>}
    {!props.results?.total_hit_count && (props.error || props.busy) && <SearchDocumentResults {...props} className={undefined} />}
  </CommandList>;
}

function SearchDocumentResults({
  className,
  hoverPreviewEnabled = true,
  settingsQuery = '', busy, error,
  results,
  root,
  onOpenResult,
  onMarkBadResult
}: SearchResultListProps) {
  if (!results) {
    const short = settingsQuery.trim().length === 1;
    const title = error ? '搜索失败' : busy ? '正在搜索…' : short ? '再输入一个字符' : '搜索资料库';
    const hint = error || (busy ? '' : short ? '搜索资料至少需要两个字符。' : '输入标题、标签、笔记或原文中的关键词。');
    return (
      <Empty className={cn('min-h-0 overflow-auto border-0 px-4 text-xs', className)}>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            {busy ? <Loader2 className="motion-safe:animate-spin" /> : error ? <AlertTriangle className="text-destructive" /> : <TextSearch />}
          </EmptyMedia>
          <EmptyTitle className="text-sm font-medium" role={error ? 'alert' : 'status'}>{title}</EmptyTitle>
          {hint && <EmptyDescription className="text-xs leading-5 [overflow-wrap:anywhere]">{hint}</EmptyDescription>}
          {!error && !busy && !short && <div className="mt-2 flex flex-wrap items-center justify-center gap-1 text-xs text-muted-foreground">
            <Kbd>↑</Kbd><Kbd>↓</Kbd>选择<Kbd className="ml-2">Enter</Kbd>打开
          </div>}
        </EmptyHeader>
      </Empty>
    );
  }

  const warnings = results.warnings ?? [];

  if (results.total_hit_count === 0) {
    return (
      <Empty className={cn('min-h-0 overflow-auto border-0 px-4 py-5 text-xs', className)}>
        <SearchWarnings warnings={warnings} />
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <TextSearch aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>没有找到匹配结果</EmptyTitle>
          <EmptyDescription>换一个关键词，或切换搜索模式后再试。</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div>
      <div className="space-y-2 p-2">
        <SearchWarnings warnings={warnings} />
        <div className="flex items-center gap-1.5 px-1.5 text-xs text-muted-foreground" role="status">
          {results.entries.length} 篇文献 · {results.total_hit_count} 处匹配
          {busy && <Loader2 className="size-3 motion-safe:animate-spin" />}
        </div>
        {results.entries.map((entry) => (
          <CommandGroup className="space-y-1 p-0" key={entry.entry_id}>
            <div className="flex items-center gap-2 px-1.5 py-1">
              <span className="min-w-0 flex-1 text-[13px] font-semibold leading-5 line-clamp-2 [overflow-wrap:anywhere]" title={entry.entry_title}>
                {entry.entry_title}
              </span>
              <Badge variant="secondary">{entry.hit_count}</Badge>
            </div>

            <div className="space-y-1">
              {entry.hits.map((hit, index) => {
                const key = `${hit.source.kind}-${hit.source.note_id ?? ''}-${hit.source.segment_uid ?? ''}-${index}`;
                const item = (
                  <SearchResultItem
                    entryTitle={entry.entry_title}
                    hit={hit}
                    index={index}
                    query={results.query}
                    onOpenResult={onOpenResult}
                  />
                );

                if (!hoverPreviewEnabled) {
                  return <div key={key}>{item}</div>;
                }

                return (
                  <HoverCard
                    key={key}
                  >
                    {/* The shared trigger opens on real pointer motion. Don't open when a dialog
                        disappears or results change underneath a stationary cursor. */}
                    <HoverCardTrigger asChild onPointerEnter={event => event.preventDefault()}>
                      <div className="block">{item}</div>
                    </HoverCardTrigger>
                    <HoverCardContent
                      align="start"
                      className="w-[min(30rem,calc(100vw-2rem))] max-w-[var(--radix-hover-card-content-available-width)]"
                      side="right"
                      sticky="always"
                    >
                      <SearchResultPreview
                        hit={hit}
                        query={results.query}
                        root={root}
                      />
                    </HoverCardContent>
                  </HoverCard>
                );
              })}
            </div>
          </CommandGroup>
        ))}
        {onMarkBadResult ? (
          <div className="flex justify-end px-1.5 pb-1">
            <Button type="button" size="xs" variant="ghost" onClick={onMarkBadResult}>
              结果不好
            </Button>
          </div>
        ) : null}
      </div>

    </div>
  );
}

function SearchResultItem({
  entryTitle,
  hit,
  index,
  query,
  onOpenResult
}: {
  entryTitle: string;
  hit: SearchHit;
  index: number;
  query: string;
  onOpenResult: (hit: SearchHit) => void;
}) {
  return (
    <CommandItem
      className="block w-full cursor-pointer rounded-md border border-transparent px-2 py-2 text-left text-xs transition-colors data-selected:border-primary/20 data-selected:bg-accent [&>svg]:hidden"
      value={`hit:${hit.entry_id}:${index}`}
      onSelect={() => onOpenResult(hit)}
    >
      <div className="flex items-center gap-2">
        <span className="grid size-5 shrink-0 place-items-center rounded bg-muted text-muted-foreground">
          <ResultIcon hit={hit} />
        </span>
        <span className="min-w-0 flex-1 truncate font-medium">
          {hit.title && hit.title !== entryTitle ? hit.title : hit.source.label}
        </span>
        {hit.title && hit.title !== entryTitle && hit.title !== hit.source.label &&
          <span className="max-w-[45%] truncate text-[11px] text-muted-foreground">{hit.source.label}</span>}
      </div>
      {hit.snippet && <p className="mt-1 line-clamp-3 text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
        <SnippetText query={query} terms={hit.matched_terms} text={hit.snippet} />
      </p>}
    </CommandItem>
  );
}

function SearchWarnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) {
    return null;
  }

  return (
    <div className="space-y-1 rounded-md border border-warning-border bg-warning-surface px-2.5 py-2 text-left text-[11px] leading-4 text-warning">
      {warnings.map((warning) => (
        <div className="flex gap-1.5" key={warning}>
          <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          <span>{warning}</span>
        </div>
      ))}
    </div>
  );
}

function SnippetText({
  query,
  terms,
  text
}: {
  query: string;
  terms: string[];
  text: string;
}) {
  const needles = Array.from(
    new Set([query.trim(), ...terms].filter((term) => term.trim().length > 0))
  ).sort((left, right) => right.length - left.length);

  if (needles.length === 0) {
    return <>{text}</>;
  }

  const lowerText = text.toLocaleLowerCase();
  const lowerNeedles = needles.map((term) => term.toLocaleLowerCase());
  const parts: Array<{ highlight: boolean; value: string }> = [];
  let cursor = 0;

  while (cursor < text.length) {
    let nextIndex = -1;
    let nextNeedle = '';

    lowerNeedles.forEach((needle, index) => {
      const found = lowerText.indexOf(needle, cursor);
      if (
        found >= 0 &&
        (nextIndex < 0 ||
          found < nextIndex ||
          (found === nextIndex && needle.length > nextNeedle.length))
      ) {
        nextIndex = found;
        nextNeedle = needles[index];
      }
    });

    if (nextIndex < 0) {
      parts.push({ highlight: false, value: text.slice(cursor) });
      break;
    }

    if (nextIndex > cursor) {
      parts.push({ highlight: false, value: text.slice(cursor, nextIndex) });
    }

    parts.push({
      highlight: true,
      value: text.slice(nextIndex, nextIndex + nextNeedle.length)
    });
    cursor = nextIndex + nextNeedle.length;
  }

  return (
    <>
      {parts.map((part, index) =>
        part.highlight ? (
          <mark
            className="rounded bg-primary/15 px-0.5 font-semibold text-primary"
            key={`${part.value}-${index}`}
          >
            {part.value}
          </mark>
        ) : (
          <span key={`${part.value}-${index}`}>{part.value}</span>
        )
      )}
    </>
  );
}

function ResultIcon({ hit }: { hit: SearchHit }) {
  if (hit.target.kind === 'segment') {
    return <TextSearch size={13} aria-hidden="true" />;
  }
  if (hit.target.kind === 'note') {
    return <StickyNote size={13} aria-hidden="true" />;
  }
  return <FileText size={13} aria-hidden="true" />;
}

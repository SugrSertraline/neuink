import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Loader2, Search, X } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export function ReaderControlsRow({ display, navigation, search, label }: {
  display: ReactNode; navigation: ReactNode; search: ReactNode; label: string;
}) {
  return <div data-material="reader-toolbar-row" className="pdf-reader-controls-row border-t bg-muted text-xs text-muted-foreground">
    <div className="pdf-reader-display-controls" role="group" aria-label={label + ' 阅读显示'}>{display}</div>
    <div className="pdf-reader-page-controls" role="group" aria-label={label + ' 阅读导航'}>{navigation}</div>
    <div className="pdf-reader-search">{search}</div>
  </div>;
}

export function CompactReaderSearch({ children, surface, active }: { children: ReactNode; surface: string; active: boolean }) {
  return <Popover>
    <PopoverTrigger asChild><Button data-reader-find size="sm" variant={active ? 'secondary' : 'outline'} className="px-2 text-xs"
      aria-label={`查找 ${surface} 文字`} title={`查找当前 ${surface} 中的文字`}>查找</Button></PopoverTrigger>
    <PopoverContent viewportAligned align="end" collisionPadding={8}
      className="reader-search-popover w-80 max-w-[var(--radix-popover-content-available-width)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain p-3">
      <p className="text-xs font-medium">查找当前 {surface}</p>{children}
    </PopoverContent>
  </Popover>;
}

export function PageNavigationControls({
  label = 'PDF 页码导航',
  firstPage = 1,
  currentPage,
  pageCount,
  pageStep,
  onCurrentPageChange
}: {
  label?: string;
  firstPage?: number;
  currentPage: number;
  pageCount: number;
  pageStep: 1 | 2;
  onCurrentPageChange?: (pageNumber: number) => void;
}) {
  const [pageDraft, setPageDraft] = useState(String(currentPage));
  useEffect(() => setPageDraft(String(currentPage)), [currentPage]);

  const parsedDraftPage = Number.parseInt(pageDraft, 10);
  const navigationPage = Number.isFinite(parsedDraftPage)
    ? Math.min(pageCount, Math.max(1, parsedDraftPage))
    : currentPage;
  const spreadStartPage = Math.floor((navigationPage - 1) / pageStep) * pageStep + 1;
  const requestPage = (pageNumber: number) => {
    if (pageCount < 1) return;
    const clampedPage = Math.min(pageCount, Math.max(firstPage, pageNumber));
    setPageDraft(String(clampedPage));
    onCurrentPageChange?.(clampedPage);
  };

  const commitPage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextPage = Number.parseInt(pageDraft, 10);
    if (!Number.isFinite(nextPage)) {
      setPageDraft(String(currentPage));
      return;
    }
    requestPage(nextPage);
  };

  return (
    <form aria-label={label} className="flex shrink-0 items-center gap-1" onSubmit={commitPage}>
      <Button
        aria-label="上一页"
        disabled={pageCount < 1 || currentPage <= firstPage}
        size="icon-sm"
        title="上一页"
        type="button"
        variant="outline"
        onClick={() => requestPage(spreadStartPage - pageStep)}
      >
        <ChevronLeft size={13} aria-hidden="true" />
      </Button>
      <Input
        aria-label="当前页码"
        className="h-7 w-9 px-1 text-center text-xs tabular-nums"
        autoComplete="off"
        inputMode="numeric"
        pattern="[0-9]*"
        type="text"
        disabled={pageCount < 1}
        placeholder="—"
        value={pageCount > 0 ? pageDraft : ''}
        onKeyDown={event => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          event.preventDefault();
          setPageDraft(String(currentPage));
        }}
        onBlur={() => {
          const nextPage = Number.parseInt(pageDraft, 10);
          if (Number.isFinite(nextPage) && pageDraft !== String(currentPage)) {
            requestPage(nextPage);
          } else if (!Number.isFinite(nextPage)) {
            setPageDraft(String(currentPage));
          }
        }}
        onChange={(event) => {
          const nextDraft = event.target.value.replace(/\D/g, '');
          setPageDraft(nextDraft);
        }}
      />
      <span className="shrink-0 tabular-nums">/ {pageCount > 0 ? pageCount : '—'}</span>
      <Button
        aria-label="下一页"
        disabled={spreadStartPage + pageStep > pageCount}
        size="icon-sm"
        title="下一页"
        type="button"
        variant="outline"
        onClick={() => requestPage(spreadStartPage + pageStep)}
      >
        <ChevronRight size={13} aria-hidden="true" />
      </Button>
    </form>
  );
}

export function ReaderSearchControls({
  surface = "PDF",
  activeMatchNumber,
  matchCount,
  query,
  status,
  onNext,
  onPrevious,
  onQueryChange
}: {
  surface?: 'PDF' | '重排正文';
  activeMatchNumber: number;
  matchCount: number;
  query: string;
  status: 'idle' | 'searching' | 'ready' | 'error';
  onNext?: () => void;
  onPrevious?: () => void;
  onQueryChange?: (query: string) => void;
}) {
  const hasMatches = matchCount > 0;
  const resultLabel = status === 'searching'
    ? '查找中'
    : query && status === 'ready'
      ? hasMatches
        ? `${activeMatchNumber}/${matchCount}`
        : '无匹配'
      : status === 'error'
        ? '查找失败'
        : '';

  return (
    <form
      aria-label={`${surface} 文内查找`}
      className="ml-auto flex min-w-0 items-center gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        onNext?.();
      }}
    >
      <div className="relative min-w-28 max-w-48 flex-1">
        <Search data-slot="search-input-icon" className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" size={13} aria-hidden="true" />
        <Input
          data-reader-find
          aria-label={surface === 'PDF' ? '在当前 PDF 中查找' : '在重排正文中查找'}
          className="h-7 w-full pl-7 pr-7 text-xs [&::-webkit-search-cancel-button]:hidden"
          placeholder="查找文字"
          type="search"
          value={query}
          onChange={(event) => onQueryChange?.(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              onQueryChange?.('');
            }
            if (event.key === 'Enter' && event.shiftKey) {
              event.preventDefault();
              onPrevious?.();
            }
          }}
        />
        {query ? (
          <Button
            aria-label="清除查找"
            className="absolute right-0.5 top-0.5"
            size="icon-xs"
            title="清除查找"
            type="button"
            variant="ghost"
            onClick={() => onQueryChange?.('')}
          >
            {status === 'searching' ? <Loader2 className="animate-spin" size={12} aria-hidden="true" /> : <X size={12} aria-hidden="true" />}
          </Button>
        ) : null}
      </div>
      <span aria-live="polite" className={resultLabel ? 'shrink-0 text-center text-[11px] tabular-nums' : 'sr-only'}>
        {resultLabel}
      </span>
      <Button aria-label="上一个匹配" disabled={!hasMatches} size="icon-sm" title="上一个匹配（Shift+Enter）" type="button" variant="outline" onClick={onPrevious}>
        <ChevronUp size={13} aria-hidden="true" />
      </Button>
      <Button aria-label="下一个匹配" disabled={!hasMatches} size="icon-sm" title="下一个匹配（Enter）" type="submit" variant="outline">
        <ChevronDown size={13} aria-hidden="true" />
      </Button>
    </form>
  );
}

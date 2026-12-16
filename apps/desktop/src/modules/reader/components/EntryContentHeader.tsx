import { FileText } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';

import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

function DocumentTitleTooltip({ title }: { title: string }) {
  return <TooltipContent
    side="bottom" align="start" data-hover-surface="true"
    className="block max-h-[min(50vh,20rem,var(--radix-tooltip-content-available-height))] max-w-[min(30rem,var(--radix-tooltip-content-available-width))] overflow-x-hidden overflow-y-auto overscroll-contain whitespace-pre-wrap text-balance leading-5"
  >
    {title.split('_').map((word, index) => <Fragment key={index}>{index > 0 && <>_<wbr /></>}{word}</Fragment>)}
  </TooltipContent>;
}

export function EntryContentHeader({
  entryTitle,
  contentTitle,
  children,
  className,
  showEntryTitle = true,
  entryTitleTooltip = false
}: {
  entryTitle: string;
  contentTitle: ReactNode;
  children?: ReactNode;
  className?: string;
  showEntryTitle?: boolean;
  entryTitleTooltip?: boolean;
}) {
  const title = <div
    className={cn('entry-content-header-entry-title mt-0.5 truncate text-xs leading-4 text-muted-foreground', entryTitleTooltip && 'rounded-sm focus-visible:outline-2 focus-visible:outline-ring')}
    title={entryTitleTooltip ? undefined : entryTitle}
    tabIndex={entryTitleTooltip ? 0 : undefined}
  >{entryTitle}</div>;
  return (
    <div
      className={cn(
        'entry-content-header flex min-w-0 flex-wrap items-center gap-3 border-b bg-background px-4 py-2.5',
        className
      )}
    >
      <div className="entry-content-header-title min-w-40 flex-1">
        <div className="truncate text-sm font-semibold leading-5 text-foreground">
          {contentTitle}
        </div>
        {showEntryTitle ? entryTitleTooltip ? <TooltipProvider><Tooltip>
          <TooltipTrigger asChild>{title}</TooltipTrigger>
          <DocumentTitleTooltip title={entryTitle} />
        </Tooltip></TooltipProvider> : title : null}
      </div>
      {children ? (
        <div className="entry-content-header-actions flex min-w-0 flex-initial flex-wrap items-center justify-end gap-1.5">
          <Fragment>{children}</Fragment>
        </div>
      ) : null}
    </div>
  );
}

export function ReaderDocumentHeading({ title, action, children }: {
  title: string; action?: ReactNode; children: ReactNode;
}) {
  return <div className="pdf-reader-document-heading">
    <div className="flex min-w-0 items-center gap-2">
      <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <TooltipProvider><Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0} className="min-w-0 truncate rounded-sm focus-visible:outline-2 focus-visible:outline-ring">{title}</span>
        </TooltipTrigger>
        <DocumentTitleTooltip title={title} />
      </Tooltip></TooltipProvider>
      {action}
    </div>
    <div className="pdf-reader-document-meta flex min-w-0 items-center gap-2 text-xs font-normal text-muted-foreground">
      {children}
    </div>
  </div>;
}

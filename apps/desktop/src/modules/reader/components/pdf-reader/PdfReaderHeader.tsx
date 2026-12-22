import type { ReactNode } from 'react';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import { useReadingSession } from '../../parallel-reading/ReadingSessionContext';
import { EntryContentHeader, ReaderDocumentHeading } from '../EntryContentHeader';
import { StatusBadge } from '../EntryDisplay';
import { ReaderControlsRow } from '../ReaderControlsRow';
import { ReaderLoading } from '../ReaderLoading';
import { ReaderSurfaceFrame } from '../ReaderSurfaceFrame';

/** Shared with the cold-start fallback. Keep document actions in the lazy reader. */
export function PdfReaderHeader({ entry, segmentCount, titleAction, actions, children }: {
  entry: LibraryEntry;
  segmentCount?: number;
  titleAction?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const compact = useReadingSession();
  const pending = segmentCount === undefined;
  if (compact) return (
    <fieldset disabled={pending} data-guide="pdf-tools" aria-label="PDF 阅读工具" data-reader-compact-toolbar
      className="flex min-h-9 min-w-0 shrink-0 flex-wrap items-center gap-1 border-b bg-background px-2 py-1 text-xs">
      {children}
    </fieldset>
  );
  return (
    <fieldset disabled={pending} data-guide="pdf-tools" className="pdf-reader-toolbar min-w-0 border-b bg-background">
      <EntryContentHeader className="border-b-0" entryTitle={entry.title} showEntryTitle={false}
        contentTitle={<ReaderDocumentHeading title={entry.title} action={titleAction}>
          <span className="shrink-0" title={entry.pdfFileName ?? undefined}>PDF 内容</span>
          <span className="shrink-0">{segmentCount ?? '—'} 个区域</span>
          <StatusBadge status={entry.status} />
        </ReaderDocumentHeading>}>
        {actions}
      </EntryContentHeader>
      {children}
    </fieldset>
  );
}

/** Reserve the controls row while the workspace bundle is still downloading. */
export function PdfReaderOpening({ entry }: { entry: LibraryEntry }) {
  const compact = useReadingSession();
  const placeholder = <span aria-hidden="true" className="block h-7 w-40 max-w-full rounded-md bg-muted-foreground/10" />;
  return <ReaderSurfaceFrame className="pdf-reader-surface bg-muted/30" toolbar={
    <PdfReaderHeader entry={entry}>
      {compact ? placeholder : <ReaderControlsRow label="PDF"
        display={<><div className="reader-display-options">{placeholder}</div>{placeholder}</>}
        navigation={placeholder} search={<div data-search-placeholder>{placeholder}</div>} />}
    </PdfReaderHeader>
  }>
    <div data-reader-body className="pdf-document-scroll min-h-0 py-2"><ReaderLoading /></div>
  </ReaderSurfaceFrame>;
}

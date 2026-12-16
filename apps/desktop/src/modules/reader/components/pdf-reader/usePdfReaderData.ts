import { useEffect, useRef, useState } from 'react';

import type { PdfReaderResponse } from '@/shared/ipc/workspaceApi';
import type { Annotation, SegmentBlockNote } from '@/shared/types/domain';

import type { LibraryEntry } from '../../../library/components/LibrarySidebar';
import { usePublishSegmentNotes } from '../SegmentBookmarks';

export type PdfReaderLoadState =
  | { status: 'idle' | 'loading'; data: null; error: null }
  | { status: 'ready'; data: PdfReaderResponse; error: null }
  | { status: 'error'; data: null; error: string };

export function usePdfReaderData({
  entry,
  onReadPdfReader,
  recordReloadKey = 0,
  reloadKey = 0
}: {
  entry: LibraryEntry;
  onReadPdfReader: (entryId: string, recordsOnly?: boolean) => Promise<PdfReaderResponse>;
  recordReloadKey?: number;
  reloadKey?: number;
}) {
  const [loadState, setLoadState] = useState<PdfReaderLoadState>({
    status: 'idle',
    data: null,
    error: null
  });
  const [segmentNotes, setSegmentNotes] = useState<SegmentBlockNote[]>([]);
  usePublishSegmentNotes(segmentNotes);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [manualReloadKey, setManualReloadKey] = useState(0);
  const previousRecordReloadKeyRef = useRef(recordReloadKey);

  useEffect(() => {
    let cancelled = false;
    setLoadState({ status: 'loading', data: null, error: null });

    // Effect replay or a same-tick tab change can invalidate the request before IPC.
    void Promise.resolve().then(() => cancelled ? undefined : onReadPdfReader(entry.id))
      .then((data) => {
        if (data && !cancelled) {
          setLoadState({ status: 'ready', data, error: null });
          setSegmentNotes(data.segment_notes);
          setAnnotations(data.annotations);
        }
      })
      .catch((caught) => {
        if (!cancelled) {
          setLoadState({
            status: 'error',
            data: null,
            error: caught instanceof Error ? caught.message : String(caught)
          });
          setSegmentNotes([]);
          setAnnotations([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [entry.id, entry.pdfFileName, manualReloadKey, onReadPdfReader, reloadKey]);

  useEffect(() => {
    if (previousRecordReloadKeyRef.current === recordReloadKey) {
      return undefined;
    }
    previousRecordReloadKeyRef.current = recordReloadKey;

    let cancelled = false;
    void onReadPdfReader(entry.id, true)
      .then((data) => {
        if (!cancelled) {
          setSegmentNotes(data.segment_notes);
          setAnnotations(data.annotations);
        }
      })
      .catch(() => {
        // Keep the currently rendered PDF and records when a background sync fails.
      });

    return () => {
      cancelled = true;
    };
  }, [entry.id, entry.pdfFileName, onReadPdfReader, recordReloadKey]);

  return {
    loadState,
    annotations,
    segmentNotes,
    retry: () => setManualReloadKey((key) => key + 1),
    setAnnotations,
    setSegmentNotes
  };
}

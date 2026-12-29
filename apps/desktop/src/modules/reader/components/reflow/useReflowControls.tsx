import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SourceSegment } from '@/shared/types/domain';
import type { TranslatedSegment } from '@/shared/ipc/workspaceApi';
import { workspaceStorageIdentity } from '@/shared/lib/workspaceStorageIdentity';
import { CompactReaderSearch, PageNavigationControls, ReaderSearchControls } from '../ReaderControlsRow';
import { useReadingNavigation } from '../navigation/ReadingNavigation';
import { PdfZoomControls } from '../pdf-reader/PdfZoomControls';
import { PDF_ZOOM_STEP } from '../pdf-reader/readerConstants';
import { pdfWheelZoomDelta, type PdfWheelSample } from '../pdf-reader/pdfWheelZoom';
import { reflowColumnLayout } from './reflowVirtualization';

type WidthPreference = number | 'full';
const clamp = (n: WidthPreference, min: number, max: number) =>
  n === 'full' ? max : Math.max(min, Math.min(max, Math.round(n * 100) / 100));

function readZoom(key: string): WidthPreference {
  try {
    const raw = localStorage.getItem(key);
    if (raw === 'full') return 'full';
    const saved = Number(raw);
    if (Number.isFinite(saved) && saved > 0) return saved;
  } catch { /* Optional view preference. */ }
  return 1;
}

export function useReflowControls(entryId: string, root: string | null, documentId: string | null | undefined,
  translations: Map<string, TranslatedSegment>, compact: boolean) {
  const navigation = useReadingNavigation();
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [segments, setContent] = useState<SourceSegment[]>([]);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const key = 'neuink.reflow.zoom.v1:' + JSON.stringify([root && workspaceStorageIdentity(root), entryId, documentId]);
  const [preferredZoom, setZoom] = useState(() => readZoom(key));
  const scale = useRef(preferredZoom);
  const column = reflowColumnLayout(width);
  const { min, max } = column;
  // A temporarily narrower pane must not overwrite a manual width preference.
  const zoom = clamp(preferredZoom, min, max);
  const idle = useRef<number>();
  const dirty = useRef(false);
  const wheel = useRef<{ frame: number; delta: number; sample: PdfWheelSample | null }>({ frame: 0, delta: 0, sample: null });
  const cancel = useCallback(() => {
    cancelAnimationFrame(wheel.current.frame);
    wheel.current = { frame: 0, delta: 0, sample: null };
  }, []);
  const save = useCallback(() => {
    if (!dirty.current) return;
    try { localStorage.setItem(key, String(scale.current)); } catch { /* Optional view preference. */ }
    dirty.current = false;
  }, [key]);
  const change = useCallback((value: WidthPreference, explicit = false) => {
    const next = clamp(value, min, max);
    if (!explicit && next === clamp(scale.current, min, max)) return;
    const preference = value === 'full' || (!explicit && next === max) ? 'full' : next;
    if (preference === scale.current) return;
    scale.current = preference;
    dirty.current = true;
    setZoom(preference);
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(save, 180);
  }, [save, min, max]);
  useLayoutEffect(() => {
    scale.current = readZoom(key);
    setZoom(scale.current);
    setQuery('');
    setIndex(0);
    window.addEventListener('pagehide', save);
    return () => {
      cancel();
      window.clearTimeout(idle.current);
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [cancel, key, save]);
  useEffect(() => {
    if (!viewport) return;
    const measure = () => { if (viewport.clientWidth) setWidth(viewport.clientWidth); };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(viewport);
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || !event.deltaY ||
          !viewport.contains(event.target as Node) ||
          (event.target instanceof Element && event.target.closest('input,textarea,[contenteditable=true]'))) return;
      event.preventDefault();
      event.stopPropagation();
      const { deltaY, deltaMode, timeStamp } = event;
      const state = wheel.current;
      if (state.sample && timeStamp - state.sample.timeStamp > 200) state.delta = 0;
      state.delta += pdfWheelZoomDelta({ deltaY, deltaMode, timeStamp, viewportHeight: viewport.clientHeight }, state.sample);
      state.sample = { direction: Math.sign(deltaY), timeStamp };
      if (state.frame) return;
      state.frame = requestAnimationFrame(() => {
        state.frame = 0;
        const requested = clamp(scale.current, min, max) + state.delta;
        state.delta = requested < min || requested > max ? 0 : requested - clamp(requested, min, max);
        change(requested);
      });
    };
    viewport.addEventListener('wheel', handleWheel, { passive: false, capture: true });
    return () => { cancel(); observer?.disconnect(); viewport.removeEventListener('wheel', handleWheel, true); };
  }, [viewport, change, cancel, min, max]);

  const pages = useMemo(() => {
    return [...new Set(segments.map(segment => segment.page_idx + 1))].sort((a, b) => a - b);
  }, [segments]);
  const goTo = navigation?.navigate;
  const jump = useCallback((segment: SourceSegment) => {
    goTo?.({ pageIdx: segment.page_idx, segmentUid: segment.uid, focus: false }, { localOnly: true });
  }, [goTo]);
  const term = query.trim().toLowerCase();
  const matches = useMemo(() => term ? segments.filter(segment =>
    (segment.markdown || segment.text).toLowerCase().includes(term) ||
    translations.get(segment.uid)?.translated_text?.toLowerCase().includes(term)) : [], [segments, term, translations]);
  const current = matches.length ? index % matches.length : 0;
  const match = matches[current];
  useEffect(() => {
    if (!match) return;
    const timer = window.setTimeout(() => jump(match), 140);
    return () => window.clearTimeout(timer);
  }, [jump, match, term, index]);
  const search = <ReaderSearchControls surface="重排正文" query={query} status={term ? 'ready' : 'idle'}
    matchCount={matches.length} activeMatchNumber={current + 1}
    onQueryChange={value => { setQuery(value); setIndex(0); }}
    onNext={() => { if (match) setIndex(i => i + 1); }}
    onPrevious={() => { if (match) setIndex(i => i ? i - 1 : matches.length * 2 - 1); }} />;
  const reset = () => { cancel(); change(1, true); };
  const fullWidth = preferredZoom === 'full';
  return {
    setViewport, setPage, setContent, zoom, width, column,
    matchUid: match?.uid,
    search: compact || (width > 0 && width <= 520)
      ? <CompactReaderSearch surface="重排正文" active={!!query}>{search}</CompactReaderSearch> : search,
    pageControls: pages.length ? <PageNavigationControls label="重排页码导航" currentPage={page} pageStep={1}
      firstPage={pages[0]} pageCount={pages[pages.length - 1]} onCurrentPageChange={value => {
        const found = value < page ? [...pages].reverse().find(n => n <= value) : pages.find(n => n >= value);
        if (found) goTo?.({ pageIdx: found - 1, focus: false }, { localOnly: true });
      }} /> : null,
    zoomControls: <PdfZoomControls label="重排正文栏宽" columnWidth={{ min, max, fullWidth,
        onToggleFullWidth: () => { cancel(); change(fullWidth ? 1 : 'full', true); } }}
        zoom={zoom} onZoomIn={() => { cancel(); change(zoom + PDF_ZOOM_STEP); }}
        onZoomOut={() => { cancel(); change(zoom - PDF_ZOOM_STEP); }} onZoomReset={reset} />,
  };
}

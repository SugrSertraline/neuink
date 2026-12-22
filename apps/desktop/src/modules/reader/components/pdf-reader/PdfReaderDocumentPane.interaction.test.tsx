// @vitest-environment jsdom
import { useRef, type ComponentProps, type ReactNode } from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { PdfReaderDocumentPane } from './PdfReaderDocumentPane';

vi.mock('./PdfSourcePage', () => ({ PdfSourcePage: () => <div>PDF page</div> }));
vi.mock('./useVisiblePdfPages', () => ({ useVisiblePdfPages: () => ({ renderPageIndexes: new Set(), visiblePageIndexes: new Set() }) }));
vi.mock('./usePdfBookNavigation', () => ({ usePdfBookNavigation: () => ({ rowIndex: 0, pageWidth: 400, render: new Set(), visible: new Set() }) }));
vi.mock('./PdfLayoutAnchor', () => ({ PdfLayoutAnchor: ({ children }: { children: ReactNode }) => children }));
afterEach(cleanup);
const noop = () => {};
function Harness({ onZoom, ready = true, recordWidth = 0, renderWidth }: {
  recordWidth?: number; renderWidth?: number; onZoom: ReturnType<typeof vi.fn>; ready?: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const props: ComponentProps<typeof PdfReaderDocumentPane> = {
    recordWidth, renderWidth,
    noteOverlay: <div className="app-floating-segment-panel">Block note</div>,
    entry: { id: 'test', title: 'PDF', contents: [], tagIds: [], tags: [], fields: {}, createdAt: '', updatedAt: '',
      status: 'Parsed', progress: 100, pdfFileName: 'test.pdf', parseMessage: null, parseEndpoint: null },
    flashSegmentUid: null, hoveredSegmentUid: null, annotationsBySegmentUid: new Map(), notesBySegmentUid: new Map(), pageWidth: 400,
    hoverPreviewEnabled: false, hoverPreviewFontSize: 100, hoverPreviewSize: 100, hoverPreviewShowRegion: false,
    hoverPreviewShowOriginal: false, hoverPreviewShowNote: false, hoverPreviewShowAnnotation: false, inlineAnnotationHoverEnabled: false,
    hoverPreviewShowTranslation: false, sentenceHoverShowOriginal: false, sentenceHoverShowTranslation: false,
    rows: [[{ pageIdx: 0, segments: [], regions: [] }]], pdfAvailable: true, pdfBytesState: { status: 'ready', bytes: new Uint8Array(), error: null, retry: noop },
    bindPdfScrollElement: element => { ref.current = element; }, pdfScrollRef: ref,
    pdfState: ready ? { status: 'ready', document: {} as PDFDocumentProxy, error: null } : { status: 'loading', document: null, error: null },
    showRegions: false, suppressRegions: false, sourceBacklinksBySegmentUid: {}, translationBySegmentUid: new Map(),
    translationStatus: null, translationMode: 'hover', translationVisible: false, workspaceRoot: null,
    onCtrlWheelZoom: onZoom, onOpenSegmentAnnotation: noop, onOpenSegmentNote: noop, onOpenSourceBacklink: noop,
    onCreateTextSelectionAnnotation: noop, onToggleSegment: noop,
  };
  return <PdfReaderDocumentPane {...props} />;
}
it('cancels only the paper scale for page controls as the card lanes open, zoom and close', () => {
  const onZoom = vi.fn();
  const ui = render(<Harness onZoom={onZoom} />);
  const row = ui.getByText('PDF page').parentElement!;
  for (const renderWidth of [800, 1250, 250, 400]) {
    ui.rerender(<Harness onZoom={onZoom} recordWidth={renderWidth === 400 ? 0 : 280} renderWidth={renderWidth} />);
    const scale = Number(row.style.zoom || 1);
    expect(scale).toBeCloseTo(400 / renderWidth);
    expect(scale * Number(row.style.getPropertyValue('--pdf-control-zoom') || 1)).toBeCloseTo(1);
  }
});

it('owns Ctrl+wheel without browser zoom or parent scrolling and preserves ordinary wheel scrolling', () => {
  const onZoom = vi.fn(), parentWheel = vi.fn();
  const ui = render(<div onWheel={parentWheel}><Harness onZoom={onZoom} /></div>);
  const viewport = ui.getByLabelText('PDF 阅读区，按住空格拖动');
  expect(fireEvent.wheel(viewport, { ctrlKey: true, deltaY: -100, clientX: 250, clientY: 100 })).toBe(false);
  expect(onZoom).toHaveBeenCalledWith({ deltaY: -100, deltaMode: 0, timeStamp: expect.any(Number), viewportHeight: viewport.clientHeight });
  expect(parentWheel).not.toHaveBeenCalled();
  expect(fireEvent.wheel(viewport, { deltaY: 100 })).toBe(true);
  expect(parentWheel).toHaveBeenCalledOnce();
  expect(onZoom).toHaveBeenCalledOnce();
});
it('releases wheel and Space ownership when the document becomes unavailable', () => {
  const onZoom = vi.fn();
  const ui = render(<Harness onZoom={onZoom} />);
  const viewport = ui.getByLabelText('PDF 阅读区，按住空格拖动');
  fireEvent.keyDown(viewport, { code: 'Space', key: ' ' });
  expect(viewport.dataset.pdfPan).toBe('ready');
  ui.rerender(<Harness onZoom={onZoom} ready={false} />);
  expect(ui.getByRole('status').getAttribute('aria-busy')).toBe('true');
  expect(ui.getByText('正在打开条目…')).toBeTruthy();
  expect(ui.getByRole('status').querySelector('[class~="motion-safe:animate-spin"]')).toBeTruthy();
  expect(viewport.dataset.pdfPan).toBeUndefined();
  expect(fireEvent.wheel(viewport, { ctrlKey: true, deltaY: -100 })).toBe(true);
  expect(onZoom).not.toHaveBeenCalled();
});

it('keeps the scroll treatment through repeated scrolling and removes it on idle or last record close', () => {
  vi.useFakeTimers();
  try {
    const onZoom = vi.fn();
    const ui = render(<Harness onZoom={onZoom} recordWidth={280} />);
    const viewport = ui.getByLabelText('PDF 阅读区，按住空格拖动');
    fireEvent.scroll(viewport);
    vi.advanceTimersByTime(90);
    fireEvent.scroll(viewport);
    vi.advanceTimersByTime(90);
    expect(viewport.dataset.recordScrolling).toBe('true');
    vi.advanceTimersByTime(50);
    expect(viewport.dataset.recordScrolling).toBeUndefined();
    fireEvent.scroll(viewport);
    ui.rerender(<Harness onZoom={onZoom} />);
    fireEvent.scroll(viewport);
    expect(viewport.dataset.recordScrolling).toBeUndefined();
    expect(onZoom).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('keeps the floating record within the paper scroll area and releases both margins on close', () => {
  const ui = render(<Harness onZoom={vi.fn()} />);
  const note = ui.getByText('Block note');
  const stage = note.closest<HTMLElement>('[data-pdf-document-stage]');
  expect(stage?.style.paddingLeft).toBe('24px');
  ui.rerender(<Harness onZoom={vi.fn()} recordWidth={280} />);
  expect(stage?.style.paddingLeft).toBe('312px');
  expect(stage?.style.paddingRight).toBe('312px');
  ui.rerender(<Harness onZoom={vi.fn()} recordWidth={220} />);
  expect(stage?.style.paddingLeft).toBe('252px');
  expect(stage?.style.paddingRight).toBe('252px');
  ui.rerender(<Harness onZoom={vi.fn()} />);
  expect(stage?.style.paddingLeft).toBe('24px');
  expect(stage?.style.position).toBe('relative');
  expect(note.closest('[data-reader-scroll]')).toBeTruthy();
});

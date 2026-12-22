import { Loader2, RotateCcw } from 'lucide-react';
import { TextLayer } from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { AnnotationHighlightColor } from '@/shared/types/domain';
import { Button } from '@/components/ui/button';

import {
  applyPdfLayerSize,
  copyPdfTextSelection,
  isPdfRenderCancellation,
  scheduleIdleWork
} from './pdfCanvasDom';
import {
  schedulePdfRenderJob,
  type PdfRenderJobHandle
} from './pdfRenderQueue';
import { schedulePdfRenderContinuation } from './pdfRenderScheduler';
import { bindPdfTextSelectionEdges } from './pdfTextSelectionEdges';
import { PdfTranslationPageMask } from './PdfTranslationPageMask';
import type { SegmentRegionItem } from './types';

const DEFAULT_PAGE_ASPECT_RATIO = 1.414;
const TEXT_LAYER_RENDER_DELAY_MS = 240;
const RESIZE_RASTER_DELAY_MS = 140;
// A render holds both a scratch canvas and the visible bitmap.
const MAX_PAGE_BITMAP_PIXELS = 8_000_000;
const MAX_PAGE_BITMAP_DIMENSION = 8192;

// Very long scans can exceed a canvas edge limit even below the pixel budget.
// Only cap the backing bitmap. Text selection and overlays use PDF geometry.
function bitmapScale(width: number, height: number, pixelLimit: number) {
  const deviceScale = isPositiveSize(window.devicePixelRatio) ? window.devicePixelRatio : 1;
  return Math.min(deviceScale, MAX_PAGE_BITMAP_DIMENSION / Math.max(width, height),
    Math.sqrt(Math.min(MAX_PAGE_BITMAP_PIXELS, pixelLimit) / (width * height)));
}

export type PdfTextSelectionHighlight = {
  active?: boolean;
  color: AnnotationHighlightColor;
  id: string;
  rect: readonly [number, number, number, number];
};

function PdfCanvasPageImpl({
  pageIdx,
  pageWidth,
  pdfDocument,
  renderPriority,
  pixelLimit = MAX_PAGE_BITMAP_PIXELS,
  renderEnabled,
  originalContentWindows = null,
  searchActive = false,
  searchQuery = ''
}: {
  pageIdx: number;
  pageWidth: number;
  pdfDocument: PDFDocumentProxy;
  renderPriority: 'preload' | 'visible';
  pixelLimit?: number;
  renderEnabled: boolean;
  originalContentWindows?: readonly SegmentRegionItem['bbox'][] | null;
  searchActive?: boolean;
  searchQuery?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<PDFPageProxy | null>(null);
  const rasterJobRef = useRef<PdfRenderJobHandle | null>(null);
  const renderPriorityRef = useRef(renderPriority);
  const hasRenderedPageRef = useRef(false);
  const renderedPixelLimit = useRef(0);
  // Retain the existing, sharper bitmap through typical one/two-card fits.
  // Large reductions still release excess pixels, as do tighter memory budgets.
  const renderedPageWidthRef = useRef<number | null>(null);
  const pageAspectRatioRef = useRef(DEFAULT_PAGE_ASPECT_RATIO);
  const searchActiveRef = useRef(searchActive);
  const searchQueryRef = useRef(searchQuery);
  const [pageSize, setPageSize] = useState<{ height: number; width: number } | null>(null);
  const textForBitmap = useRef<typeof pageSize>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [renderAttempt, setRenderAttempt] = useState(0);

  useEffect(() => {
    const layer = textLayerRef.current;
    if (layer && renderEnabled) return bindPdfTextSelectionEdges(layer);
  }, [renderEnabled]);

  renderPriorityRef.current = renderPriority;
  searchActiveRef.current = searchActive;
  searchQueryRef.current = searchQuery;

  useEffect(() => {
    hasRenderedPageRef.current = false;
    renderedPageWidthRef.current = null;
    pageAspectRatioRef.current = DEFAULT_PAGE_ASPECT_RATIO;
    textLayerRef.current?.replaceChildren();
    setPageSize(null);
    setRenderError(null);

    return () => {
      pageRef.current?.cleanup?.();
      pageRef.current = null;
    };
  }, [pageIdx, pdfDocument]);

  useEffect(() => {
    rasterJobRef.current?.setKind(rasterJobKind(renderPriority));
  }, [renderPriority]);

  useLayoutEffect(() => {
    if (!renderEnabled || !hasRenderedPageRef.current || !isPositiveSize(pageWidth)) return;
    const nextSize = {
      width: pageWidth,
      height: pageWidth * pageAspectRatioRef.current
    };
    // Geometry follows the gesture immediately, using the last completed bitmap.
    // Updating the text scale in the same layout phase keeps selection aligned.
    applyPdfLayerSize(canvasRef.current, nextSize);
    const baseWidth = pageRef.current?.getViewport({ scale: 1 }).width;
    if (textLayerRef.current && baseWidth && isPositiveSize(baseWidth)) {
      applyTextLayerViewport(textLayerRef.current, nextSize, pageWidth / baseWidth);
    }
  }, [pageWidth, renderEnabled]);

  useEffect(() => {
    if (renderEnabled) return;
    releasePdfPageLayers(canvasRef.current, textLayerRef.current);
    hasRenderedPageRef.current = false;
    renderedPageWidthRef.current = null;
    setPageSize(null);
    pageRef.current?.cleanup?.();
    pageRef.current = null;
  }, [renderEnabled]);

  useEffect(
    () => () => releasePdfPageLayers(canvasRef.current, textLayerRef.current),
    []
  );

  useEffect(() => {
    if (!renderEnabled || !isPositiveSize(pageWidth)) return undefined;
    const canvas = canvasRef.current;
    const textLayerElement = textLayerRef.current;
    if (!canvas || !textLayerElement) return undefined;
    const painted = renderedPageWidthRef.current;
    // More visible pages change the allowance, even if both limits exceed
    // the device-resolution bitmap. In that case PDF.js would paint identical pixels.
    const effectiveScale = (limit: number) => painted
      ? bitmapScale(painted, painted * pageAspectRatioRef.current, limit) : 0;
    if (hasRenderedPageRef.current && painted && pageWidth <= painted && pageWidth >= painted * 0.45 &&
        effectiveScale(renderedPixelLimit.current) === effectiveScale(pixelLimit) && !renderError) {
      return undefined;
    }

    let cancelled = false;
    let cancelActiveRender: (() => void) | null = null;

    const renderPage = async (signal: AbortSignal) => {
      if (cancelled || signal.aborted) return;
      // Each queue attempt owns its resources. Cancellation must not clear a
      // canvas still used by PDF.js, or cancel an already settled render task.
      let renderTask: RenderTask | null = null;
      let renderCanvas: HTMLCanvasElement | null = null;
      let cancelRenderContinuation: (() => void) | null = null;
      const stopContinuation = () => {
        cancelRenderContinuation?.();
        cancelRenderContinuation = null;
      };
      const abortRaster = () => {
        stopContinuation();
        const activeTask = renderTask;
        renderTask = null;
        activeTask?.cancel();
      };
      cancelActiveRender = abortRaster;
      signal.addEventListener('abort', abortRaster, { once: true });

      try {
        setRenderError(null);
        const page = await pdfDocument.getPage(pageIdx + 1);
        if (cancelled || signal.aborted) return;
        pageRef.current = page;

        const baseViewport = page.getViewport({ scale: 1 });
        if (!isPositiveSize(baseViewport.width) || !isPositiveSize(baseViewport.height)) {
          throw new Error('PDF 页面尺寸无效，无法绘制。');
        }
        const scale = pageWidth / baseViewport.width;
        const viewport = page.getViewport({ scale });
        if (!isPositiveSize(viewport.width) || !isPositiveSize(viewport.height)) {
          throw new Error('PDF 页面尺寸无效，无法绘制。');
        }
        const nextSize = { width: viewport.width, height: viewport.height };
        const outputScale = bitmapScale(viewport.width, viewport.height, pixelLimit);
        renderCanvas = document.createElement('canvas');
        const renderContext = renderCanvas.getContext('2d');
        const visibleContext = canvas.getContext('2d');
        if (!renderContext || !visibleContext) {
          setRenderError('Unable to create the PDF canvas context.');
          return;
        }

        applyTextLayerViewport(textLayerElement, nextSize, scale);
        renderCanvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
        renderCanvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
        renderTask = page.render({
          canvas: renderCanvas,
          canvasContext: renderContext,
          viewport,
          transform: outputScale === 1
            ? undefined
            : [outputScale, 0, 0, outputScale, 0, 0]
        });
        renderTask.onContinue = (continueRendering: () => void) => {
          if (cancelled || signal.aborted) return;
          stopContinuation();
          cancelRenderContinuation = schedulePdfRenderContinuation(
            continueRendering,
            renderPriorityRef.current
          );
        };
        try {
          await renderTask.promise;
        } finally {
          renderTask = null;
        }
        stopContinuation();
        if (cancelled || signal.aborted || !renderCanvas) return;
        if (!renderCanvas.width || !renderCanvas.height) {
          throw new Error('PDF 页面画布不可用，请重试此页。');
        }

        canvas.width = renderCanvas.width;
        canvas.height = renderCanvas.height;
        applyPdfLayerSize(canvas, nextSize);
        visibleContext.clearRect(0, 0, canvas.width, canvas.height);
        visibleContext.drawImage(renderCanvas, 0, 0);
        canvas.dataset.pdfRendered = 'true';
        pageAspectRatioRef.current = baseViewport.height / baseViewport.width;
        hasRenderedPageRef.current = true;
        renderedPixelLimit.current = pixelLimit;
        renderedPageWidthRef.current = pageWidth;
        setPageSize(nextSize);
      } catch (caught) {
        if (!cancelled && !signal.aborted && !isPdfRenderCancellation(caught)) {
          setRenderError(
            caught instanceof Error ? caught.message : 'Unable to render this PDF page.'
          );
        }
      } finally {
        signal.removeEventListener('abort', abortRaster);
        if (cancelActiveRender === abortRaster) cancelActiveRender = null;
        stopContinuation();
        if (renderCanvas) {
          renderCanvas.width = 0;
          renderCanvas.height = 0;
        }
      }
    };

    let job: PdfRenderJobHandle | null = null;
    const schedule = () => {
      if (cancelled) return;
      job = schedulePdfRenderJob({
        kind: rasterJobKind(renderPriorityRef.current),
        retryOnPreempt: true,
        run: renderPage
      });
      rasterJobRef.current = job;
    };
    // Do not allocate/cancel a full-resolution PDF.js raster on every wheel or
    // divider frame. First paint stays immediate; replacements wait for rest.
    const resizeTimer = hasRenderedPageRef.current
      ? window.setTimeout(schedule, RESIZE_RASTER_DELAY_MS) : null;
    if (resizeTimer === null) schedule();

    return () => {
      cancelled = true;
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      job?.cancel();
      if (rasterJobRef.current === job) rasterJobRef.current = null;
      cancelActiveRender?.();
    };
  }, [pageIdx, pageWidth, pdfDocument, pixelLimit, renderAttempt, renderEnabled]);

  useEffect(() => {
    const textLayerElement = textLayerRef.current;
    if (!textLayerElement) return undefined;
    if (
      !renderEnabled ||
      renderPriority !== 'visible' ||
      !hasRenderedPageRef.current ||
      !renderedPageWidthRef.current || renderedPageWidthRef.current < pageWidth ||
      textForBitmap.current === pageSize ||
      !pageRef.current ||
      !pageSize
    ) {
      return undefined;
    }

    let cancelled = false;
    let cancelTextLayerJob: (() => void) | null = null;
    const page = pageRef.current;
    const baseViewport = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: pageWidth / baseViewport.width });
    const cancelSchedule = scheduleIdleWork(() => {
      if (cancelled) return;
      const job = schedulePdfRenderJob({
        kind: 'text-layer',
        retryOnPreempt: true,
        run: async (signal) => {
          if (cancelled) return;
          const stagingLayer = document.createElement('div');
          // Use the same language as PDF.js for font metrics. Inheriting the app's
          // Chinese locale can widen Latin text ranges beyond the painted glyphs.
          let language: string | null = null;
          const textLayer = new TextLayer({
            container: stagingLayer,
            textContentSource: page.streamTextContent({
              includeMarkedContent: true,
              disableNormalization: true
            }).pipeThrough(new TransformStream({
              transform(chunk, controller) {
                language ??= chunk.lang;
                controller.enqueue(chunk);
              }
            })),
            viewport
          });
          const abortTextLayer = () => textLayer.cancel();
          signal.addEventListener('abort', abortTextLayer, { once: true });
          try {
            await textLayer.render();
            if (cancelled || signal.aborted) return;
            const minFontSize = stagingLayer.style.getPropertyValue('--min-font-size');
            if (minFontSize) {
              textLayerElement.style.setProperty('--min-font-size', minFontSize);
            }
            textLayerElement.lang = language || 'und';
            textLayerElement.replaceChildren(...stagingLayer.childNodes);
            textForBitmap.current = pageSize;
            applyPdfTextSearchHighlights(
              textLayerElement,
              searchQueryRef.current,
              searchActiveRef.current
            );
          } catch (caught) {
            if (!cancelled && !signal.aborted && !isPdfRenderCancellation(caught)) {
              console.warn('[pdf-reader] PDF text layer rendering failed.', {
                errorName: caught instanceof Error ? caught.name : 'UnknownError'
              });
            }
          } finally {
            signal.removeEventListener('abort', abortTextLayer);
            stagingLayer.replaceChildren();
          }
        }
      });
      cancelTextLayerJob = job.cancel;
    }, TEXT_LAYER_RENDER_DELAY_MS);

    return () => {
      cancelled = true;
      cancelSchedule();
      cancelTextLayerJob?.();
    };
  }, [pageIdx, pageWidth, pdfDocument, renderEnabled, renderPriority, pageSize]);

  useEffect(() => {
    applyPdfTextSearchHighlights(textLayerRef.current, searchQuery, searchActive);
  }, [searchActive, searchQuery]);

  const displayAspectRatio = pageSize && pageSize.width > 0
    ? pageSize.height / pageSize.width
    : pageAspectRatioRef.current;

  return (
    <div
      data-guide="pdf-page"
      data-pdf-geometry-ready={pageSize ? 'true' : undefined}
      className="relative z-[2] isolate bg-white"
      style={{
        height: `${pageWidth * displayAspectRatio}px`,
        width: `${pageWidth}px`
      }}
    >
      <canvas ref={canvasRef} className="absolute inset-0 z-0 block bg-white" />
      {renderEnabled && originalContentWindows !== null ? (
        <PdfTranslationPageMask originalWindows={originalContentWindows} />
      ) : null}
      <div
        ref={textLayerRef}
        className="pdf-text-layer absolute inset-0 z-[2]"
        onCopy={(event) => copyPdfTextSelection(event, textLayerRef.current)}
      />
      {!pageSize && !renderError ? (
        <div className="absolute inset-0 z-[3] grid place-items-center text-xs text-muted-foreground">
          <Loader2 className="animate-spin text-primary motion-reduce:animate-none" size={20} aria-hidden="true" />
        </div>
      ) : null}
      {renderError ? (
        <div className="absolute inset-0 z-[3] grid place-items-center bg-background/95 px-4 text-center">
          <div className="grid max-w-sm justify-items-center gap-3">
            <p className="text-sm text-destructive">{renderError}</p>
            <Button
              size="sm"
              type="button"
              variant="outline"
              onClick={() => {
                rasterJobRef.current?.cancel();
                hasRenderedPageRef.current = false;
                renderedPageWidthRef.current = null;
                setRenderError(null);
                setPageSize(null);
                setRenderAttempt((attempt) => attempt + 1);
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
              重试此页
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// Persisted annotation changes must not make PDF.js rebuild the canvas or text
// layer. The raster page only updates when its actual render inputs change.
export const PdfCanvasPage = memo(PdfCanvasPageImpl);

export function applyPdfTextSearchHighlights(
  textLayerElement: HTMLElement | null,
  query: string,
  active: boolean
) {
  if (!textLayerElement) return;
  const normalizedQuery = query.replace(/\s+/g, ' ').trim().toLocaleLowerCase();
  const spans = Array.from(textLayerElement.querySelectorAll<HTMLElement>('span'));
  let activeAssigned = false;
  for (const span of spans) {
    span.classList.remove('pdf-search-match', 'pdf-search-match-active');
    if (!normalizedQuery) continue;
    const text = span.textContent?.replace(/\s+/g, ' ').toLocaleLowerCase() ?? '';
    if (!text.includes(normalizedQuery)) continue;
    span.classList.add('pdf-search-match');
    if (active && !activeAssigned) {
      span.classList.add('pdf-search-match-active');
      activeAssigned = true;
    }
  }
}

export function PdfTextSelectionHighlightLayer({
  highlights
}: {
  highlights: PdfTextSelectionHighlight[];
}) {
  return (
    <div className="pointer-events-none absolute inset-0 z-[2]" aria-hidden="true">
      {mergeHighlightRows(highlights).map(({ active = false, color, id, rect }) => (
        <span
          className={`absolute rounded-[1px] ${active ? 'pdf-annotation-highlight-active' : ''}`}
          data-pdf-annotation-active={active ? 'true' : undefined}
          data-pdf-text-highlight="true"
          key={id}
          style={textSelectionHighlightStyle(rect, color)}
        />
      ))}
    </div>
  );
}

function rasterJobKind(priority: 'preload' | 'visible') {
  return priority === 'visible' ? 'visible-raster' as const : 'preload-raster' as const;
}

function isPositiveSize(value: number) {
  return Number.isFinite(value) && value > 0;
}

function applyTextLayerViewport(
  element: HTMLDivElement,
  size: { height: number; width: number },
  scale: number
) {
  applyPdfLayerSize(element, size);
  element.style.setProperty('--total-scale-factor', `${scale}`);
  element.style.setProperty('--scale-round-x', '1px');
  element.style.setProperty('--scale-round-y', '1px');
}

function releasePdfPageLayers(
  canvas: HTMLCanvasElement | null,
  textLayer: HTMLDivElement | null
) {
  if (canvas) {
    canvas.width = 0;
    delete canvas.dataset.pdfRendered;
    canvas.height = 0;
  }
  textLayer?.replaceChildren();
}

function textSelectionHighlightStyle(
  rect: readonly [number, number, number, number],
  color: AnnotationHighlightColor
) {
  const [x0, y0, x1, y1] = rect;
  return {
    backgroundColor: textSelectionColor(color).replace(/0\.9(?:5)?\)/, '0.18)'),
    borderBottom: `2px solid ${textSelectionColor(color)}`,
    boxSizing: 'border-box' as const,
    mixBlendMode: 'multiply' as const,

    left: `${x0 / 10}%`,
    top: `${y0 / 10}%`,
    width: `${Math.max(0.4, x1 - x0) / 10}%`,
    height: `${Math.max(0.4, y1 - y0) / 10}%`
  };
}

function textSelectionColor(color: AnnotationHighlightColor) {
  if (color === 'green') return 'rgb(5 150 105 / 0.9)';
  if (color === 'blue') return 'rgb(2 132 199 / 0.9)';
  if (color === 'pink') return 'rgb(219 39 119 / 0.9)';
  return 'rgb(202 138 4 / 0.95)';
}

// PDF text runs can describe one visual line with overlapping boxes and slightly
// different baselines. Merge only overlapping runs of the same colour and row.
function mergeHighlightRows(highlights: PdfTextSelectionHighlight[]) {
  const rows: PdfTextSelectionHighlight[] = [];
  for (const item of [...highlights].sort((a, b) => a.rect[1] - b.rect[1] || a.rect[0] - b.rect[0])) {
    const [left, top, right, bottom] = item.rect;
    const row = rows.find(candidate => {
      const [x0, y0, x1, y1] = candidate.rect;
      const overlap = Math.min(bottom, y1) - Math.max(top, y0);
      return candidate.color === item.color && overlap >= Math.max(bottom - top, y1 - y0) * 0.65
        && left <= x1 + 0.5 && right >= x0 - 0.5;
    });
    if (row) {
      row.rect = [Math.min(row.rect[0], left), Math.min(row.rect[1], top), Math.max(row.rect[2], right), Math.max(row.rect[3], bottom)];
      row.active = row.active || item.active;
    } else rows.push({ ...item, rect: [...item.rect] });
  }
  return rows;
}

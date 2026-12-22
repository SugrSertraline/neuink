import { useExperimentPanel } from '../experiment/ExperimentPanel';
import { experimentMetrics, type ExperimentMetric } from '../experiment/experimentData';
import { VisualTextDialog } from './VisualTextDialog';
import { annotationPageAnchorSegment } from './pdfPageAnnotations';
import { useClickBurst } from '@/shared/hooks/useClickBurst';
import { ChartNoAxesCombined, Languages, TextSelect } from 'lucide-react';
import { READER_ACTION_GRACE_MS, useReaderHoverAction } from '../useReaderHoverAction';
import { SegmentRecordButton } from '../SegmentRecordButton';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TooltipIconButton } from '@/shared/components/TooltipIconButton';
import { PdfReferenceLayer } from '../navigation/PdfReferenceLayer';
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { AssistantContextAddOptions } from '@/shared/types/assistant';
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";

import { Badge } from "@/components/ui/badge";
import { PointerPreview } from '@/components/ui/pointer-preview';
import { usePdfHoverOwner } from './usePdfHoverOwner';
import { READER_BLOCK_PREVIEW_DELAY_MS, hoverInteractionBlocked, useHoverDismiss } from '@/components/ui/hover-interactions';
import { isMineruImagePath } from "@/shared/components/SourceSnapshotPreview";
import type { TranslatedSegment } from "@/shared/ipc/workspaceApi";
import type { TranslationStatus } from "@/shared/ipc/workspaceApi";
import type { PdfHoverPreviewFontSize, PdfHoverPreviewSize } from "@/shared/lib/readerPreferences";
import type {
  Annotation,
  AnnotationTextSelection,
  SegmentBlockNote,
  SourceSegment,
} from "@/shared/types/domain";
import type { SourceBacklink, SourceBacklinksBySegmentUid } from "../../types";

import {
  PdfCanvasPage,
  PdfTextSelectionHighlightLayer,
  type PdfTextSelectionHighlight,
} from "./PdfCanvasPage";
import { hasPdfTextSelection, pdfPageContentRect } from "./pdfCanvasDom";
import { usePdfTextSelection } from "./usePdfTextSelection";
import { notifyPdfInteraction } from "./pdfRenderQueue";
import { PdfTextSelectionToolbar } from "./PdfTextSelectionToolbar";
import type { ApplyTextSelectionAnnotation } from './textSelectionAnnotation';
import { SegmentActionMenu } from "./SegmentActionMenu";
import { PdfVisualDetail } from './PdfVisualDetail';
import { isVisualSegment, usePdfVisualDetail } from './usePdfVisualDetail';
import { SegmentRegion } from "./SegmentRegion";
import { logicalSegmentUid, segmentRegionStyle } from "./readerUtils";
import { requiresListItemChoice } from '@/shared/lib/listItemSegments';
import type { PageSegments, SegmentRegionItem } from "./types";
import { PdfAnnotationTabs } from './PdfAnnotationTabs';
import { PdfBlockDragPreview } from './PdfBlockDragPreview';
import { annotationPaperProps } from '@/modules/annotations/annotationPaper';
import { BlockDragGrip } from './BlockDragGrip';
import { isPdfBlockDragControl, usePdfBlockDrag } from './usePdfBlockDrag';
import { layoutTranslatedParagraphs } from './translationLayout';
import { regionTranslation } from './listItemTranslation';
import { preservesOriginalContent } from '../../translation/translationEligibility';
import { pdfOriginalContentWindows } from './PdfTranslationPageMask';
import { pdfSentenceGeometry, sentenceAtPoint, translatedSentenceGeometry, type PdfSentenceGeometry } from './pdfSentenceHover';
import { usePdfSentencePreview, usePdfSentenceHover } from './pdfSentencePreview';
import { useRecordSentences } from './recordSentenceLink';
import { PdfSentenceHighlight, RecordSentenceHighlight } from './PdfSentenceHighlight';

const EMPTY_ANNOTATIONS: Annotation[] = [];

function PdfSourcePageImpl({
  recordAnchors,
  openedPanel, openedPanelSegmentUid,
  clickOpensRecord = false,
  activeAnnotationId = null,
  autoTranslateTextSelection = false,
  flashSegmentUid,
  hoveredSegmentUid,
  hoverPreviewEnabled,
  hoverRegionOnly = false,
  sideSentenceMode = false,
  hoverPreviewFontSize = 100,
  hoverPreviewSize = 100,
  hoverPreviewShowRegion,
  hoverPreviewShowOriginal,
  hoverPreviewShowNote,
  hoverPreviewShowAnnotation,
  inlineAnnotationHoverEnabled,
  hoverPreviewShowTranslation,
  sentenceHoverShowOriginal = false,
  sentenceHoverShowTranslation = false,
  indexedSelections,
  annotationsBySegmentUid,
  notesBySegmentUid,
  page: sourcePage,
  pageWidth,
  pdfDocument,
  renderPriority,
  pixelLimit,
  renderEnabled,
  searchActive = false,
  searchMatchCount = 0,
  searchQuery = '',
  showRegions,
  sourceBacklinksBySegmentUid,
  sourceEntryId,
  sourceLinkHint,
  suppressRegions,
  translationBySegmentUid,
  translationStatus,
  translationMode,
  translationVisible,
  workspaceRoot,
  onAddSourceLink,
  onCopyContent,
  onCopySourceLink,
  onInsertSegmentImage,
  onTranslateSegment,
  onOpenSegmentAnnotation,
  onOpenSegmentNote,
  onOpenSegmentWorkspace,
  onOpenSourceBacklink,
  onAddAssistantContext,
  focusMode = false,
  onCreateTextSelectionAnnotation,
  onExtractCard,
  parsedForCardExtraction,
  onTranslateTextSelection,
  onLocateSegment,
  onToggleSegment,
  sentenceLinkEnabled = false,
  sentenceHoverEnabled: previewSentences = false,
  altClickOpensNote = false,
}: {
  openedPanel?: 'segment' | 'annotation';
  openedPanelSegmentUid?: string;
  recordAnchors?: ReadonlySet<string>;
  clickOpensRecord?: boolean;
  activeAnnotationId?: string | null;
  autoTranslateTextSelection?: boolean;
  flashSegmentUid: string | null;
  hoveredSegmentUid: string | null;
  hoverPreviewEnabled: boolean;
  hoverRegionOnly?: boolean;
  sideSentenceMode?: boolean;
  hoverPreviewFontSize?: PdfHoverPreviewFontSize;
  hoverPreviewSize?: PdfHoverPreviewSize;
  hoverPreviewShowRegion: boolean;
  hoverPreviewShowOriginal: boolean;
  hoverPreviewShowNote: boolean;
  hoverPreviewShowAnnotation: boolean;
  inlineAnnotationHoverEnabled: boolean;
  hoverPreviewShowTranslation: boolean;
  sentenceHoverShowOriginal?: boolean;
  sentenceHoverShowTranslation?: boolean;
  indexedSelections?: Annotation[];
  annotationsBySegmentUid: Map<string, Annotation[]>;
  notesBySegmentUid: Map<string, SegmentBlockNote>;
  page: PageSegments;
  pageWidth: number;
  pdfDocument: PDFDocumentProxy;
  renderPriority: "preload" | "visible";
  pixelLimit?: number;
  renderEnabled: boolean;
  searchActive?: boolean;
  searchMatchCount?: number;
  searchQuery?: string;
  showRegions: boolean;
  sourceBacklinksBySegmentUid: SourceBacklinksBySegmentUid;
  sourceEntryId: string;
  sourceLinkHint?: string;
  suppressRegions: boolean;
  translationBySegmentUid: Map<string, TranslatedSegment>;
  translationStatus: TranslationStatus | null;
  translationMode: "replace" | "hover";
  translationVisible: boolean;
  workspaceRoot: string | null;
  onAddSourceLink?: (segment: SourceSegment) => void;
  onCopyContent?: (segment: SourceSegment) => void;
  onCopySourceLink?: (segment: SourceSegment) => void;
  onInsertSegmentImage?: (segment: SourceSegment) => void;
  onTranslateSegment?: (segment: SourceSegment) => void;
  onOpenSegmentAnnotation: (segment: SourceSegment, annotationId?: string) => void;
  onOpenSegmentNote: (segment: SourceSegment, toggle?: boolean) => void;
  onOpenSegmentWorkspace?: (segment: SourceSegment) => void;
  onOpenSourceBacklink: (backlink: SourceBacklink) => void;
  onAddAssistantContext?: (segment: SourceSegment, options?: AssistantContextAddOptions) => void;
  focusMode?: boolean;
  onCreateTextSelectionAnnotation?: ApplyTextSelectionAnnotation;
  onExtractCard?: import('../selectionCardEligibility').ExtractCardHandler;
  parsedForCardExtraction?: boolean;
  onTranslateTextSelection?: (input: { segment: SourceSegment; text: string }) => Promise<string>;
  onLocateSegment?: (segment: SourceSegment) => void;
  onToggleSegment: (segment: SourceSegment, sentenceIndex?: number) => void;
  sentenceLinkEnabled?: boolean;
  sentenceHoverEnabled?: boolean;
  altClickOpensNote?: boolean;
}) {
  const replacement = useMemo(() => {
    if (!translationVisible || translationMode !== 'replace' || !sourcePage.regions.length) return null;
    const translated = new Set<string>();
    let missing = 0;
    for (const { segment, sourceSegment, listItemIndex, id } of sourcePage.regions) {
      if (preservesOriginalContent(segment.segment_type)) continue;
      const result = translationBySegmentUid.get(segment.uid) ?? translationBySegmentUid.get(sourceSegment.uid);
      if (regionTranslation(segment, listItemIndex, result)) translated.add(id);
      else missing++;
    }
    return { windows: translated.size ? pdfOriginalContentWindows(sourcePage, translated) : null, missing };
  }, [sourcePage, translationBySegmentUid, translationMode, translationVisible]);
  const translationLayout = useMemo(() => translationVisible && translationMode === 'replace'
    ? layoutTranslatedParagraphs(sourcePage, translationBySegmentUid) : new Map(),
    [sourcePage, translationBySegmentUid, translationMode, translationVisible]);
  const page = useMemo(() => translationLayout.size ? { ...sourcePage,
    regions: sourcePage.regions.map(region => ({ ...region, bbox: translationLayout.get(region.id)?.bbox ?? region.bbox }))
  } : sourcePage, [sourcePage, translationLayout]);
  // Zoom and split resizing pause segment interactions, but the translated page
  // is reading content and must remain visible throughout the size change.
  const renderSegmentLayer = !suppressRegions ||
    (renderEnabled && translationVisible && translationMode === 'replace');
  // Match recordSource's first region per open card. Only expose source IDs:
  // reading position and the navigation rail must not sample a partial segment list.
  const anchorRegions = useMemo(() => {
    if (renderSegmentLayer || !recordAnchors) return null;
    const boxes = new Map<string, SegmentRegionItem['bbox']>();
    for (const { segment, sourceSegment, bbox } of page.regions) {
      for (const uid of [segment.uid, sourceSegment.uid]) {
        if (recordAnchors.has(uid) && !boxes.has(uid)) boxes.set(uid, bbox);
      }
    }
    return Array.from(boxes);
  }, [page.regions, recordAnchors, renderSegmentLayer]);
  const pointerDownRef = useRef<{
    alt?: boolean;
    selectingText: boolean;
    startedOnTextLayer: boolean;
    startedOnGlyph?: boolean;
    x: number;
    y: number;
    segmentUid: string | null;
  } | null>(null);
  const [previewPosition, setPreviewPosition] = useState<{
    x: number;
    segmentRight: number;
    segmentTop: number;
    segmentBottom: number;
  } | null>(null);
  const [previewRegionId, setPreviewRegionId] = useState<string | null>(null);
  const [hoveredAnnotation, setHoveredAnnotation] = useState<{
    annotation: Annotation;
    anchor: { x: number; top: number; bottom: number };
  } | null>(null);
  const [localHoveredGroupUid, setLocalHoveredGroupUid] = useState<string | null>(null);
  const { current: hoveredSentence, show: setHoveredSentence, cancel: cancelSentenceSwitch } = usePdfSentenceHover();
  const sentenceCacheRef = useRef<{ firstChild: ChildNode | null; pageWidth: number; regions: Map<string, PdfSentenceGeometry[] | null> }>({
    firstChild: null, pageWidth, regions: new Map(),
  });
  const translatedSentenceCacheRef = useRef(new WeakMap<HTMLElement, { key: string; geometry: PdfSentenceGeometry[] | null }>());
  const [actionMenu, setActionMenu] = useState<{
    position: { x: number; y: number };
    segment: SourceSegment;
    wholeListSegment?: SourceSegment;
    annotationAtPoint?: Annotation;
  } | null>(null);
  const hitLayerRef = useRef<HTMLDivElement | null>(null);
  const visualDetail = usePdfVisualDetail(pdfDocument, sourceEntryId, workspaceRoot, suppressRegions,
    [focusMode, clickOpensRecord, hoverPreviewEnabled, translationMode, translationVisible].join(':'));
  const sideOnly = sideSentenceMode && !hoverPreviewEnabled;
  const allowParagraphTranslation = hoverPreviewShowRegion && !sideSentenceMode;
  const sentenceHoverEnabled = previewSentences || sideSentenceMode;
  const linkCards = !suppressRegions && !focusMode && !(translationVisible && translationMode === 'replace') &&
    Boolean((openedPanel === 'segment' && openedPanelSegmentUid) || recordAnchors?.size);
  const { record, matches, focus: focusRecordSentence } = useRecordSentences(
    linkCards && openedPanel === 'segment' ? openedPanelSegmentUid : undefined, linkCards ? recordAnchors : undefined);
  const hasCard = ({ sourceSegment: source }: SegmentRegionItem) =>
    matches(logicalSegmentUid(source), source.markdown || source.text);
  const linkedRegion = record && page.regions.find(region =>
    logicalSegmentUid(region.sourceSegment) === record.uid && hasCard(region));
  const sentenceRegion = sentenceHoverEnabled && hoveredSentence && (hoverPreviewEnabled || sideSentenceMode)
    ? page.regions.find(item => item.id === hoveredSentence.regionId && !hasCard(item)) : undefined;
  const paragraphFallback = usePdfSentencePreview(hoveredSentence, sentenceRegion, sentenceRegion &&
    (translationBySegmentUid.get(sentenceRegion.segment.uid) ?? translationBySegmentUid.get(sentenceRegion.sourceSegment.uid))?.translated_text);
  const openExperiment = useExperimentPanel();
  const interactivePage = renderEnabled && renderPriority === 'visible' && !suppressRegions;
  const experiments = useMemo(() => {
    const tables = new Map<SourceSegment, ExperimentMetric[]>();
    if (openExperiment && interactivePage) {
      for (const { segment } of page.regions) {
        if (segment.segment_type !== 'table' && segment.raw_type !== 'table' && segment.raw_type !== 'chart') continue;
        const metrics = experimentMetrics(segment);
        if (metrics.length) tables.set(segment, metrics);
      }
    }
    return tables;
  }, [page.regions, interactivePage, openExperiment]);
  const blockDragEnabled = interactivePage && Boolean(onAddAssistantContext || experiments.size);
  const draggable = (segment: SourceSegment) => Boolean(onAddAssistantContext || experiments.has(segment));
  const [textSource, setTextSource] = useState<SourceSegment | null>(null);
  const { value: actionRegionId, show: setActionRegionId, leave: leaveActionRegion, keep: keepActionRegion } = useReaderHoverAction<string>(READER_BLOCK_PREVIEW_DELAY_MS);
  useEffect(() => { if (!interactivePage) setActionRegionId(null); }, [interactivePage, setActionRegionId]);
  const blockDrag = usePdfBlockDrag(`${workspaceRoot}:${sourceEntryId}:${page.pageIdx}`, blockDragEnabled);
  const textSelection = usePdfTextSelection(hitLayerRef, page,
    Boolean(onCreateTextSelectionAnnotation || onTranslateTextSelection || onAddAssistantContext || onExtractCard), parsedForCardExtraction);
  const { pending: pendingTextSelection, close: closeTextSelectionToolbar, capture: captureTextSelection } = textSelection;
  const sentenceSelectionEnabled = (sentenceHoverEnabled || hoverRegionOnly) && Boolean(onTranslateTextSelection);
  const sentenceFocusMaskId = useId();
  const [focusedSentence, setFocusedSentence] = useState<{ text: string; translate: boolean } | null>(null);
  useEffect(() => { if (!pendingTextSelection) setFocusedSentence(null); }, [pendingTextSelection]);
  const focusedSentenceRegion = focusedSentence && pendingTextSelection?.selection.text === focusedSentence.text
    ? page.regions.find(region => region.segment.uid === pendingTextSelection.segment.uid ||
      region.sourceSegment.uid === pendingTextSelection.segment.uid) : null;

  const pageTextSelectionAnnotations = useMemo(
    () =>
      indexedSelections ?? Array.from(annotationsBySegmentUid.values())
        .flat()
        .filter(
          (annotation) => annotation.text_selection?.page_idx === page.pageIdx,
        ),
    [indexedSelections, annotationsBySegmentUid, page.pageIdx],
  );
  const pageTextSelectionHighlights = useMemo<PdfTextSelectionHighlight[]>(
    () =>
      pageTextSelectionAnnotations.flatMap((annotation) =>
        (annotation.text_selection?.rects ?? []).map((rect, index) => ({
          active: annotation.annotation_id === activeAnnotationId,
          color: annotation.text_selection?.color ?? 'yellow',
          id: `${annotation.annotation_id}:${index}`,
          rect,
        })),
      ),
    [activeAnnotationId, pageTextSelectionAnnotations],
  );
  const previewPointerInsideRef = useRef(false);
  const previewClearTimerRef = useRef<number | null>(null);
  const clearSentenceOnly = useRef(false);
  const hoverAnimationFrameRef = useRef<number | null>(null);
  const repeatedCard = useClickBurst();
  const pendingHoverSampleRef = useRef<{
    buttons: number;
    clientX: number;
    clientY: number;
    element: HTMLDivElement;
  } | null>(null);
  const hoveredGroupUidRef = useRef<string | null>(null);
  const previewRegionIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!suppressRegions && hoverPreviewEnabled && inlineAnnotationHoverEnabled && sentenceHoverEnabled) {
      return;
    }

    pointerDownRef.current = null;
    if (hoverAnimationFrameRef.current !== null) {
      window.cancelAnimationFrame(hoverAnimationFrameRef.current);
      hoverAnimationFrameRef.current = null;
      pendingHoverSampleRef.current = null;
    }
    if (suppressRegions) {
      setActionMenu(null);
    }
    if ((!hoverPreviewEnabled && !sideOnly) || suppressRegions) {
      hoveredGroupUidRef.current = null;
      previewRegionIdRef.current = null;
      setPreviewPosition(null);
      setPreviewRegionId(null);
      setLocalHoveredGroupUid(null);
    }
    if ((!sentenceHoverEnabled && !sentenceSelectionEnabled) || suppressRegions) setHoveredSentence(null);
    if (!inlineAnnotationHoverEnabled || suppressRegions) setHoveredAnnotation(null);
  }, [hoverRegionOnly, hoverPreviewEnabled, sideOnly, inlineAnnotationHoverEnabled, sentenceHoverEnabled, sentenceSelectionEnabled, suppressRegions]);

  useEffect(() => {
    if (hoverAnimationFrameRef.current !== null) window.cancelAnimationFrame(hoverAnimationFrameRef.current);
    hoverAnimationFrameRef.current = null;
    pendingHoverSampleRef.current = null;
    setHoveredSentence(null);
    focusRecordSentence(null);
  }, [translationMode, translationVisible, sideSentenceMode, focusRecordSentence]);

  const clearFloatingSegmentUi = () => {
    setActionRegionId(null);
    visualDetail.cancelClick();
    if (previewClearTimerRef.current !== null) {
      window.clearTimeout(previewClearTimerRef.current);
      previewClearTimerRef.current = null;
    }
    previewPointerInsideRef.current = false;
    pointerDownRef.current = null;
    if (hoverAnimationFrameRef.current !== null) {
      window.cancelAnimationFrame(hoverAnimationFrameRef.current);
      hoverAnimationFrameRef.current = null;
      pendingHoverSampleRef.current = null;
    }
    setActionMenu(null);
    textSelection.clear();
    hoveredGroupUidRef.current = null;
    previewRegionIdRef.current = null;
    setPreviewPosition(null);
    setPreviewRegionId(null);
    setLocalHoveredGroupUid(null);
    setHoveredAnnotation(null);
    setHoveredSentence(null);

  };

  useEffect(() => {
    const closeSelectionUi = () => clearFloatingSegmentUi();
    window.addEventListener('neuink:reader-surface-change', closeSelectionUi);
    window.addEventListener('blur', closeSelectionUi);
    return () => {
      window.removeEventListener('neuink:reader-surface-change', closeSelectionUi);
      window.removeEventListener('blur', closeSelectionUi);
    };
  }, []);

  const clearListPreviewAfterPointerExit = (sentenceOnly = false) => {
    cancelSentenceSwitch();
    clearSentenceOnly.current = sentenceOnly;
    if (previewClearTimerRef.current !== null) return;
    previewClearTimerRef.current = window.setTimeout(() => {
      previewClearTimerRef.current = null;
      if (previewPointerInsideRef.current) return;
      if (clearSentenceOnly.current) {
        setHoveredSentence(null);
        focusRecordSentence(null);
      } else clearHoveredRegion(true);
    }, READER_ACTION_GRACE_MS);
  };

  const cancelListPreviewClear = () => {
    if (previewClearTimerRef.current !== null) {
      window.clearTimeout(previewClearTimerRef.current);
      previewClearTimerRef.current = null;
    }
  };

  useEffect(
    () => () => {
      if (previewClearTimerRef.current !== null) {
        window.clearTimeout(previewClearTimerRef.current);
      }
      if (hoverAnimationFrameRef.current !== null) {
        window.cancelAnimationFrame(hoverAnimationFrameRef.current);
      }
    },
    [],
  );

  const findRegionAtPoint = (
    element: HTMLDivElement,
    clientX: number,
    clientY: number,
    elementRect = pdfPageContentRect(element),
  ) => {
    if (elementRect.width <= 0 || elementRect.height <= 0) {
      return null;
    }

    const x = ((clientX - elementRect.left) / elementRect.width) * 1000;
    const y = ((clientY - elementRect.top) / elementRect.height) * 1000;

    if (x < 0 || x > 1000 || y < 0 || y > 1000) {
      return null;
    }

    let best: PageSegments["regions"][number] | null = null;
    for (const region of page.regions) {
      const [x0, y0, x1, y1] = region.bbox;
      if (x < x0 || x >= x1 || y < y0 || y >= y1) {
        continue;
      }
      if (!best || compareHitRegions(region, best) < 0) {
        best = region;
      }
    }
    return best;
  };

  const clearHoveredRegion = (keepActions = false) => {
    if (!keepActions) setActionRegionId(null);
    focusRecordSentence(null);
    if (hoveredGroupUidRef.current !== null) {
      hoveredGroupUidRef.current = null;
      setLocalHoveredGroupUid(null);
    }
    previewRegionIdRef.current = null;
    setPreviewRegionId((current) => current === null ? current : null);
    setPreviewPosition((current) => current === null ? current : null);
    setHoveredAnnotation(null);
    setHoveredSentence(null);
  };

  const hoverOwner = usePdfHoverOwner(hitLayerRef, Boolean(actionMenu), () => setActionMenu(null), () => {
    cancelListPreviewClear();
    if (hoverAnimationFrameRef.current !== null) window.cancelAnimationFrame(hoverAnimationFrameRef.current);
    hoverAnimationFrameRef.current = null;
    pendingHoverSampleRef.current = null;
    clearHoveredRegion();
  });

  const sourceSentences = useCallback((element: HTMLDivElement, region: PageSegments['regions'][number], pageRect: DOMRect) => {
    const layer = element.querySelector<HTMLElement>('.pdf-text-layer');
    if (!layer?.firstChild || !pageRect.width || !pageRect.height) return null;
    const cache = sentenceCacheRef.current;
    if (cache.firstChild !== layer.firstChild || cache.pageWidth !== pageWidth) {
      cache.firstChild = layer.firstChild;
      cache.pageWidth = pageWidth;
      cache.regions.clear();
    }
    const cacheKey = `${region.id}:${region.bbox.join(',')}:${region.sourceSegment.markdown || region.sourceSegment.text}`;
    if (!cache.regions.has(cacheKey)) cache.regions.set(cacheKey, pdfSentenceGeometry(layer, region, pageRect));
    return cache.regions.get(cacheKey) ?? null;
  }, [pageWidth]);

  const sentencesForRegion = (element: HTMLDivElement, region: PageSegments['regions'][number], pageRect: DOMRect) => {
    if (!sentenceLinkEnabled && !sentenceHoverEnabled && !sentenceSelectionEnabled && !hasCard(region)) return null;
    if (translationVisible && translationMode === 'replace') {
      const layer = Array.from(element.querySelectorAll<HTMLElement>('[data-pdf-translation-region]'))
        .find(node => node.dataset.pdfTranslationRegion === region.id);
      const translated = translationBySegmentUid.get(region.segment.uid)?.translated_text ??
        translationBySegmentUid.get(region.sourceSegment.uid)?.translated_text;
      if (!layer || !translated) return null;
      const rect = layer.getBoundingClientRect();
      const fitted = layer.querySelector<HTMLElement>('.translation-replacement-preview');
      const key = JSON.stringify([region.bbox, region.sourceSegment.markdown ?? region.sourceSegment.text,
        translated, layer.textContent, fitted?.style.fontSize, rect.left - pageRect.left, rect.top - pageRect.top,
        rect.width, rect.height, pageRect.width, pageRect.height]);
      const cached = translatedSentenceCacheRef.current.get(layer);
      if (cached?.key === key) return cached.geometry;
      const geometry = translatedSentenceGeometry(layer, region, pageRect, translated);
      translatedSentenceCacheRef.current.set(layer, { key, geometry });
      return geometry;
    }
    return sourceSentences(element, region, pageRect);
  };

  useHoverDismiss((event) => {
    if (event.type === 'pointerdown' && event.target instanceof Element && event.target.closest('[data-sentence-select]')) return;
    if (event.type === 'scroll' && (record?.active || record?.isolated) && event.target instanceof Element &&
        event.target.matches('.block-note-body') && event.target.querySelector('[data-record-sentences]')) return;
    cancelListPreviewClear();
    previewPointerInsideRef.current = false;
    if (hoverAnimationFrameRef.current !== null) {
      window.cancelAnimationFrame(hoverAnimationFrameRef.current);
      hoverAnimationFrameRef.current = null;
    }
    pendingHoverSampleRef.current = null;
    // A preview closing must not unmount the source of a pending drag.
    const usingAction = event.type === 'pointerdown' && event.target instanceof Element &&
      Boolean(event.target.closest('[data-block-drag-grip], [data-record-trigger]'));
    clearHoveredRegion(usingAction || event.type === 'interaction-boundary-change');
    // Escape dismisses the single-sentence view before the focused card.
    return record?.isolated === true;
  }, hoverRegionOnly || hoverPreviewEnabled || sentenceHoverEnabled || inlineAnnotationHoverEnabled || interactivePage || linkCards);

  const updateHoveredSegmentAtPoint = (
    element: HTMLDivElement,
    clientX: number,
    clientY: number,
    buttons: number,
  ) => {
    if (suppressRegions || actionMenu || visualDetail.segment || textSource || pendingTextSelection || blockDrag.dragItem ||
        (!hoverRegionOnly && !hoverPreviewEnabled && !sentenceHoverEnabled && !inlineAnnotationHoverEnabled &&
          (!interactivePage || focusMode) && !linkCards) || hoverInteractionBlocked() || !hoverOwner.claim()) {
      clearHoveredRegion();
      return;
    }

    // Pointer samples only arrive while the cursor is over the page hit layer,
    // so any stale "pointer inside the preview card" flag must be false. The
    // card's own pointerleave never fires when it unmounts or re-anchors away
    // from a stationary cursor, which otherwise left previews stuck forever.
    if (previewPointerInsideRef.current) {
      previewPointerInsideRef.current = false;
    }
    const hitLayerRect = pdfPageContentRect(element);
    const annotationHit = inlineAnnotationHoverEnabled && !hoverInteractionBlocked() && buttons === 0
      ? findPdfAnnotationAtPoint(pageTextSelectionAnnotations, hitLayerRect, clientX, clientY)
      : null;
    if (annotationHit) {
      setActionRegionId(null);
      focusRecordSentence(null);
      cancelListPreviewClear();
      hoveredGroupUidRef.current = null;
      previewRegionIdRef.current = null;
      setLocalHoveredGroupUid(null);
      setPreviewRegionId(null);
      setPreviewPosition(null);
      setHoveredSentence(null);
      const [, top, right, bottom] = annotationHit.rect;
      const anchor = {
        x: hitLayerRect.left + (right / 1000) * hitLayerRect.width,
        top: hitLayerRect.top + (top / 1000) * hitLayerRect.height,
        bottom: hitLayerRect.top + (bottom / 1000) * hitLayerRect.height,
      };
      setHoveredAnnotation((current) =>
        current?.annotation === annotationHit.annotation &&
        current.anchor.x === anchor.x && current.anchor.top === anchor.top &&
        current.anchor.bottom === anchor.bottom ? current : { annotation: annotationHit.annotation, anchor },
      );
      return;
    }
    setHoveredAnnotation((current) => current === null ? current : null);
    if (!hoverRegionOnly && !hoverPreviewEnabled && !sentenceHoverEnabled && !interactivePage && !linkCards) {
      clearHoveredRegion();
      return;
    }
    const region = findRegionAtPoint(
      element,
      clientX,
      clientY,
      hitLayerRect,
    );

    if (interactivePage && !focusMode) {
      // Extend only the hover target into the margins, never text or click hit tests.
      const actionTarget = region ?? (!buttons && page.regions.find(item => {
        const [left, top, right, bottom] = item.bbox;
        const dx = clientX - hitLayerRect.left - left * hitLayerRect.width / 1000;
        const y = (clientY - hitLayerRect.top) * 1000 / hitLayerRect.height;
        const end = dx - (right - left) * hitLayerRect.width / 1000;
        return ((dx >= -30 && dx < 0) || (end >= 0 && end <= 36)) && y >= top && y < bottom;
      }));
      if (!buttons && !actionTarget) leaveActionRegion();
      else setActionRegionId(!buttons && actionTarget && !requiresListItemChoice(actionTarget.segment) ? actionTarget.id : null);
    }
    const nextGroupUid = region?.hoverGroupUid ?? null;
    // Keep the block active while the pointer crosses the gap to its tools.
    if (buttons === 0 && !region && previewRegionIdRef.current !== null && previewRegionIdRef.current !== linkedRegion?.id) {
      clearListPreviewAfterPointerExit();
      return;
    }
    const linked = Boolean(region && !blockDrag.ctrlHeld && hasCard(region));
    if (hoverRegionOnly && ((!sentenceSelectionEnabled && !sideOnly) || region?.sourceSegment.segment_type !== 'paragraph') &&
        !blockDrag.ctrlHeld && !linked && !linkedRegion) {
      cancelListPreviewClear();
      setHoveredSentence(null);
      // No preview anchor or sentence measurement for a plain region highlight.
      const next = buttons === 0 ? nextGroupUid : null;
      if (hoveredGroupUidRef.current !== next) {
        hoveredGroupUidRef.current = next;
        setLocalHoveredGroupUid(next);
      }
      if (previewRegionIdRef.current !== null) {
        previewRegionIdRef.current = null;
        setPreviewRegionId(null);
        setPreviewPosition(null);
      }
      return;
    }
    if (!linked) focusRecordSentence(null);
    // Only the preview text and underline follow the sentence. The block owns
    // the highlight, preview position, Ctrl-drag target and both margin controls.
    if ((sentenceHoverEnabled || sentenceSelectionEnabled || linked) && region?.sourceSegment.segment_type === 'paragraph') {
      const rects = buttons === 0 ? sentencesForRegion(element, region, hitLayerRect) : null;
      const sentence = sentenceAtPoint(rects ?? [], hitLayerRect, clientX, clientY);
      // Keep the card steady while crossing the whitespace between two lines.
      if (buttons === 0 && !sentence && rects?.length && hoveredSentence?.regionId === region.id &&
          (sideSentenceMode || (!linked && ((sentenceSelectionEnabled && hoveredSentence.sentence?.textRange) ||
            !paragraphFallback?.source || (sentenceHoverShowTranslation && !paragraphFallback.translation))))) {
        clearListPreviewAfterPointerExit(true);
        return;
      }
      if (linked) focusRecordSentence(sentence?.linkedSentenceIndex ?? null, logicalSegmentUid(region.sourceSegment),
        sideSentenceMode && Boolean(sentence));
      const next = buttons === 0 && (!linked || sentenceSelectionEnabled || sideSentenceMode) && (sentence || !rects?.length)
        ? { regionId: region.id, sentence } : null;
      setHoveredSentence(next, hoverPreviewEnabled && sentenceSelectionEnabled && !linked);
    } else {
      setHoveredSentence(null);
    }
    cancelListPreviewClear();
    const nextRegionId = region?.id ?? null;
    const nextPreviewPosition = region && buttons === 0
      ? {
          x: hitLayerRect.left + (region.bbox[0] / 1000) * hitLayerRect.width,
          segmentRight: hitLayerRect.left + (region.bbox[2] / 1000) * hitLayerRect.width,
          segmentTop: hitLayerRect.top + (region.bbox[1] / 1000) * hitLayerRect.height,
          segmentBottom: hitLayerRect.top + (region.bbox[3] / 1000) * hitLayerRect.height,
        }
      : null;
    if (
      hoveredGroupUidRef.current === nextGroupUid &&
      previewRegionIdRef.current === nextRegionId
    ) {
      setPreviewPosition((current) =>
        current?.x === nextPreviewPosition?.x &&
        current?.segmentRight === nextPreviewPosition?.segmentRight &&
        current?.segmentTop === nextPreviewPosition?.segmentTop &&
        current?.segmentBottom === nextPreviewPosition?.segmentBottom
          ? current
          : nextPreviewPosition,
      );
      return;
    }

    hoveredGroupUidRef.current = nextGroupUid;
    previewRegionIdRef.current = nextRegionId;
    setLocalHoveredGroupUid(nextGroupUid);
    setPreviewRegionId(nextRegionId);
    setPreviewPosition(nextPreviewPosition);
  };

  const updateHoveredSegment = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as Element).closest('[data-hover-surface], [data-sentence-select], [data-paper-reference]')) return;
    blockDrag.trackModifier(event);
    updateHoveredSegmentAtPoint(
      event.currentTarget,
      event.clientX,
      event.clientY,
      event.buttons,
    );
  };

  const queueHoveredSegmentUpdate = (event: ReactPointerEvent<HTMLDivElement>) => {
    pendingHoverSampleRef.current = {
      buttons: event.buttons,
      clientX: event.clientX,
      clientY: event.clientY,
      element: event.currentTarget,
    };
    if (hoverAnimationFrameRef.current !== null) {
      return;
    }
    hoverAnimationFrameRef.current = window.requestAnimationFrame(() => {
      hoverAnimationFrameRef.current = null;
      const sample = pendingHoverSampleRef.current;
      pendingHoverSampleRef.current = null;
      if (sample) {
        updateHoveredSegmentAtPoint(
          sample.element,
          sample.clientX,
          sample.clientY,
          sample.buttons,
        );
      }
    });
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    visualDetail.cancelClick();
    notifyPdfInteraction();
    if (event.button !== 0) {
      pointerDownRef.current = null;
      return;
    }

    if (suppressRegions) {
      pointerDownRef.current = null;
      return;
    }

    const region = findRegionAtPoint(
      event.currentTarget,
      event.clientX,
      event.clientY,
    );

    if (event.ctrlKey || event.shiftKey || event.metaKey || (event.altKey && !altClickOpensNote)) {
      pointerDownRef.current = null;
      return;
    }
    if (event.altKey) event.preventDefault();
    // A native selection still exists at pointerdown even after the toolbar has dismissed.
    const selection = window.getSelection();
    const clearingSelection = Boolean(selection && !selection.isCollapsed &&
      (event.currentTarget.closest('[data-reader-scroll]') ?? event.currentTarget).contains(selection.anchorNode));
    const startedOnTextLayer = isPdfTextLayerTarget(event.target);
    pointerDownRef.current = {
      alt: event.altKey,
      startedOnGlyph: Boolean((event.target as Element).closest('.pdf-text-layer span, [data-pdf-translation-region]')),
      selectingText: clearingSelection,
      startedOnTextLayer,
      x: event.clientX,
      y: event.clientY,
      segmentUid: region?.segment.uid ?? null,
    };
    if (startedOnTextLayer) {
      textSelection.begin();
      clearHoveredRegion();
    } else {
      textSelection.clear();
    }
  };

  const selectSentence = (sentence: PdfSentenceGeometry, translate = false) => {
    if (!sentence.textRange || !hitLayerRef.current) return;
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(sentence.textRange.cloneRange());
    setFocusedSentence({ text: sentence.textRange.toString().trim(), translate });
    textSelection.finish();
    captureTextSelection(hitLayerRef.current, true);
    clearHoveredRegion();
  };

  const containingSentence = useMemo(() => {
    const host = hitLayerRef.current;
    if (!host || !pendingTextSelection || pendingTextSelection.original || focusedSentenceRegion) return;
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const region = page.regions.find(item => item.sourceSegment.segment_type === 'paragraph' &&
      (item.segment.uid === pendingTextSelection.segment.uid || item.sourceSegment.uid === pendingTextSelection.segment.uid));
    if (!region || !host.contains(range.commonAncestorContainer)) return;
    return sourceSentences(host, region, pdfPageContentRect(host))?.find(({ textRange }) =>
      textRange && textRange.toString().trim() !== pendingTextSelection.selection.text &&
      textRange.isPointInRange(range.startContainer, range.startOffset) &&
      textRange.isPointInRange(range.endContainer, range.endOffset));
  }, [pendingTextSelection, focusedSentenceRegion, page.regions, sourceSentences]);

  const handleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (suppressRegions) {
      return;
    }

    if (actionMenu) {
      clearFloatingSegmentUi();
      return;
    }
    const pointerDown = pointerDownRef.current;
    pointerDownRef.current = null;

    if (
      !pointerDown ||
      event.button !== 0 ||
      pointerDown.selectingText
    ) {
      return;
    }

    const moved = Math.hypot(
      event.clientX - pointerDown.x,
      event.clientY - pointerDown.y,
    );
    if (moved > 4) {
      return;
    }

    const region = findRegionAtPoint(
      event.currentTarget,
      event.clientX,
      event.clientY,
    );
    const segment = region?.segment ?? null;

    if (!segment || segment.uid !== pointerDown.segmentUid || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.altKey || pointerDown.alt) {
      if (!altClickOpensNote || !pointerDown.alt || !event.altKey || event.detail > 1) return;
      if (requiresListItemChoice(segment)) {
        setActionMenu({ segment, position: { x: event.clientX, y: event.clientY } });
      } else onOpenSegmentNote(segment, true);
      return;
    }
    if (hasPdfTextSelection(event.currentTarget.querySelector('.pdf-text-layer')) ||
        hasPdfTextSelection((event.target as Element).closest<HTMLElement>('[data-pdf-translation-region]'))) return;
    if (isVisualSegment(segment)) {
      if ((event.target as Element).closest('.pdf-text-layer span, [data-pdf-translation-region]')) return;
      visualDetail.clickCandidate.current = segment.uid;
      if (event.detail < 2) onLocateSegment?.(segment);
      return;
    }

    if (requiresListItemChoice(segment)) {
      setActionMenu({ segment, position: { x: event.clientX, y: event.clientY } });
    } else {
      const sentence = sentenceLinkEnabled && region ? sentenceAtPoint(sentencesForRegion(event.currentTarget, region, pdfPageContentRect(event.currentTarget)) ?? [],
        pdfPageContentRect(event.currentTarget), event.clientX, event.clientY) : null;
      const select = () => {
        if (sentence?.linkedSentenceIndex !== null && sentence?.linkedSentenceIndex !== undefined)
          onToggleSegment(segment, sentence.linkedSentenceIndex);
        else onToggleSegment(segment);
      };
      // Confirm a glyph click before changing the paper layout or mounting any editor.
      if (clickOpensRecord && pointerDown.startedOnGlyph && event.detail > 0) {
        if (event.detail === 1) visualDetail.deferTextClick(segment.uid, select,
          { x: event.clientX, y: event.clientY }, event.currentTarget);
      } else {
        // Clicking a gap within a text block need not wait for word selection.
        if (clickOpensRecord && event.detail > 0 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey &&
            repeatedCard(JSON.stringify([sourceEntryId, segment.uid, sentence?.linkedSentenceIndex]))) return;
        select();
      }
    }
  };

  const pageVisual = (segment: SourceSegment) => {
    const region = page.regions.find(item => item.segment.uid === segment.uid);
    const target: SourceSegment = { ...segment };
    if (region) {
      target.page_idx = region.pageIdx;
      target.bbox = [region.bbox[0], region.bbox[1], region.bbox[2], region.bbox[3]];
    }
    return target;
  };
  const openVisualDetail = (segment: SourceSegment) => {
    clearFloatingSegmentUi();
    visualDetail.open(pageVisual(segment));
  };
  const handleDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (suppressRegions || blockDrag.dragItem || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        (event.target as Element).closest('.pdf-text-layer span')) return;
    const region = findRegionAtPoint(event.currentTarget, event.clientX, event.clientY);
    if (!region || !isVisualSegment(region.segment) || visualDetail.clickCandidate.current !== region.segment.uid) return;
    event.preventDefault();
    event.stopPropagation();
    if (hasPdfTextSelection(event.currentTarget.querySelector('.pdf-text-layer'))) window.getSelection()?.removeAllRanges();
    openVisualDetail(region.segment);
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    visualDetail.cancelClick();
    event.preventDefault();
    if (blockDrag.dragItem) { blockDrag.cancel(); return; }

    if (suppressRegions) {
      return;
    }

    const selection = window.getSelection();
    if (selection?.rangeCount && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode) &&
        Array.from(selection.getRangeAt(0).getClientRects()).some(rect => event.clientX >= rect.left &&
          event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom)) {
      captureTextSelection(event.currentTarget, true);
      return;
    }

    const region = findRegionAtPoint(
      event.currentTarget,
      event.clientX,
      event.clientY,
    );
    const annotationAtPoint = findPdfAnnotationAtPoint(pageTextSelectionAnnotations,
      pdfPageContentRect(event.currentTarget), event.clientX, event.clientY)?.annotation;
    const segment = region?.segment ?? (annotationAtPoint && (
      page.segments.find(item => item.uid === annotationAtPoint.segment_uid) ?? annotationPageAnchorSegment(annotationAtPoint)
    ));

    if (!segment) {
      return;
    }

    clearFloatingSegmentUi();
    if (selection && event.currentTarget.contains(selection.anchorNode)) selection.removeAllRanges();
    hoveredGroupUidRef.current = region?.hoverGroupUid ?? segment.uid;
    previewRegionIdRef.current = null;
    setLocalHoveredGroupUid(hoveredGroupUidRef.current);
    setPreviewRegionId(null);
    setPreviewPosition(null);
    setActionMenu({
      position: {
        x: event.clientX,
        y: event.clientY,
      },
      segment,
      annotationAtPoint,
      wholeListSegment: region?.listItemIndex === undefined ? undefined : region.sourceSegment,
    });
  };

  const actionRegion = interactivePage && !focusMode && actionRegionId && !blockDrag.dragItem && !actionMenu && !pendingTextSelection
    ? page.regions.find(region => region.id === actionRegionId) : null;
  const keepBlockTarget = () => {
    keepActionRegion();
    cancelListPreviewClear();
    cancelSentenceSwitch();
  };
  const actionMetrics = actionRegion && experiments.get(actionRegion.segment);
  const gripRegion = actionRegion && !actionMetrics && draggable(actionRegion.segment) ? actionRegion : null;
  const sentence = hoveredSentence?.sentence;
  const sentenceTools = !focusMode && sentenceSelectionEnabled && !pendingTextSelection && !actionMenu &&
    !suppressRegions && !blockDrag.dragItem && sentence?.textRange ? (
    <div data-sentence-select data-reading-selection-toolbar
      className={hoverPreviewEnabled ? 'flex items-center gap-0.5' : 'flex flex-col border-t'}
      onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
      onMouseDown={event => event.preventDefault()}
      onClick={event => event.stopPropagation()}>
      {!(translationVisible && translationMode === 'replace') && hoveredSentence?.regionId !== linkedRegion?.id &&
        <TooltipIconButton label="翻译此句" tooltipSide={hoverPreviewEnabled ? 'top' : 'right'} variant="ghost" className="size-8" onClick={() => selectSentence(sentence, true)}>
          <Languages className="size-4" />
        </TooltipIconButton>}
      <TooltipIconButton label="选中此句" tooltipSide={hoverPreviewEnabled ? 'top' : 'right'} variant="ghost"
        className="size-8" onClick={() => selectSentence(sentence)}>
        <TextSelect className="size-4" />
      </TooltipIconButton>
    </div>
  ) : null;
  const marginTools = !hoverPreviewEnabled && actionRegion?.id === hoveredSentence?.regionId ? sentenceTools : null;
  const actionInset = marginTools ? '6rem + 4px' : actionMetrics ? '4rem + 3px' : '2rem + 3px';
  const armedRegion = blockDrag.ctrlHeld && !pointerDownRef.current && blockDragEnabled
    ? page.regions.find(region => region.id === previewRegionId) : null;
  const blockDragItem = blockDrag.dragItem ?? (armedRegion && draggable(armedRegion.segment) && !requiresListItemChoice(armedRegion.segment)
    ? { entryId: sourceEntryId, workspaceRoot, segment: armedRegion.segment, bbox: armedRegion.bbox } : null);

  return (
    <section
      className="grid min-w-0 shrink-0 grid-cols-1 gap-1.5 first:[--pdf-left-gutter:20px] last:[--pdf-right-gutter:20px]"
      style={{ width: pageWidth }}
      data-pdf-page-index={page.pageIdx}
      data-record-motion-page={renderEnabled || undefined}
      id={`pdf-page-${page.pageIdx}`}
    >
      <div className="pdf-page-caption flex items-center justify-between gap-2 px-1">
        <Badge variant="outline">第 {page.pageIdx + 1} 页</Badge>
        <PdfAnnotationTabs page={page} annotations={annotationsBySegmentUid} onOpen={onOpenSegmentAnnotation} visible={renderPriority === 'visible'} />
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          {replacement?.missing ? <span className="mr-2" title="可在翻译任务中补译">
            {replacement.missing} 处未译，保留原文</span> : null}
          {!focusMode && blockDragEnabled && !replacement?.missing ? <span className="mr-2">{experiments.size ? '向右拖动实验表格生成图表' : 'Ctrl + 拖动片段到聊天框'}</span> : null}
          {page.segments.length} 个区域
        </span>
      </div>

      <div
        ref={hitLayerRef}
        tabIndex={-1}
        className={`relative w-fit overflow-visible rounded-md border bg-white shadow-sm ${blockDrag.dragItem
          ? 'cursor-grabbing [&_.pdf-text-layer]:!cursor-grabbing [&_.pdf-text-layer_span]:!cursor-grabbing'
          : armedRegion ? 'cursor-grab [&_.pdf-text-layer]:!cursor-grab [&_.pdf-text-layer_span]:!cursor-grab' : ''} ${
          searchActive
            ? 'ring-2 ring-primary/60'
            : searchMatchCount > 0
              ? 'ring-1 ring-warning/50'
              : ''
        }`}
        data-testid={`pdf-page-hit-layer-${page.pageIdx}`}
        data-pdf-page-surface="true"
        data-pdf-block-grab-ready={Boolean(armedRegion) || undefined}
        data-pdf-block-dragging={Boolean(blockDrag.preview) || undefined}
        onClickCapture={event => {
          if (event.currentTarget.contains(event.target as Node) && blockDrag.consumeClick()) {
            pointerDownRef.current = null;
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
        onPointerDownCapture={event => {
          const target = event.target as Element;
          if (!event.currentTarget.contains(target)) return;
          if (event.button === 0 && hoverOwner.dismissMenu()) {
            pointerDownRef.current = null;
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          if (target.closest('[data-record-trigger], [data-sentence-select], [data-paper-reference]')) return;
          const grip = target.closest('[data-block-drag-grip]');
          const region = blockDragEnabled && event.button === 0 && event.currentTarget.contains(target)
            ? grip
              ? page.regions.find(item => item.id === grip.getAttribute('data-block-drag-grip'))
              : findRegionAtPoint(event.currentTarget, event.clientX, event.clientY)
            : null;
          // Keep actual PDF text glyphs selectable, including the text of a table.
          const visual = region && isVisualSegment(region.segment) && !target.closest('.pdf-text-layer span')
            && event.pointerType !== 'touch' && !event.ctrlKey;
          const origin = grip ? 'grip' : visual ? 'visual' : 'modifier';
          if (region && !draggable(region.segment)) return;
          if (region && event.button === 0 && event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey && !isPdfBlockDragControl(event.target) && requiresListItemChoice(region.segment)) {
            event.preventDefault(); event.stopPropagation();
            clearFloatingSegmentUi();
            pointerDownRef.current = null;
            setActionMenu({ segment: region.segment, position: { x: event.clientX, y: event.clientY } });
            return;
          }
          if (blockDrag.start(event, region
            ? { entryId: sourceEntryId, workspaceRoot, segment: region.segment, bbox: region.bbox } : null, origin)) {
            notifyPdfInteraction();
            clearFloatingSegmentUi();
            if (origin === 'visual' && region) {
              pointerDownRef.current = { segmentUid: region.segment.uid, x: event.clientX, y: event.clientY,
                startedOnTextLayer: false, selectingText: false };
            }
          }
        }}
        onKeyDown={event => {
          if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
          const element = (event.target as Element).closest<HTMLElement>('[data-segment-uid]');
          const region = element && page.regions.find(item => item.segment.uid === element.dataset.segmentUid);
          if (!region || suppressRegions) return;
          event.preventDefault();
          event.stopPropagation();
          const rect = element.getBoundingClientRect();
          clearFloatingSegmentUi();
          setActionMenu({ segment: region.segment, position: { x: rect.left, y: rect.top } });
        }}
        onPointerDown={handlePointerDown}
        onFocusCapture={event => {
          // Keep keyboard focus and the existing block actions on the same region.
          if (!(event.target instanceof HTMLElement) || !event.target.hasAttribute('data-segment-uid')) return;
          const bounds = event.target.getBoundingClientRect();
          updateHoveredSegmentAtPoint(event.currentTarget, bounds.left + bounds.width / 2, bounds.top + bounds.height / 2, 0);
        }}
        onPointerEnter={updateHoveredSegment}
        onPointerLeave={() => {
          leaveActionRegion();
          if (hoverAnimationFrameRef.current !== null) {
            window.cancelAnimationFrame(hoverAnimationFrameRef.current);
            hoverAnimationFrameRef.current = null;
            pendingHoverSampleRef.current = null;
          }
          pointerDownRef.current = null;
          if (previewRegionId !== null && previewRegionId !== linkedRegion?.id) {
            clearListPreviewAfterPointerExit();
            return;
          }
          clearHoveredRegion(true);
        }}
        onPointerMoveCapture={(event) => {
          if (blockDrag.ownsPointer(event.pointerId)) {
            blockDrag.pointerHandlers.onPointerMove(event);
            event.stopPropagation();
            return;
          }
          if ((event.target as Element).closest('[data-block-drag-grip], [data-record-trigger]')) {
            keepActionRegion();
            pendingHoverSampleRef.current = null;
            return;
          }
          if ((event.target as Element).closest('[data-hover-surface], [data-sentence-select]')) {
            pendingHoverSampleRef.current = null;
            return;
          }
          if ((event.target as Element).closest('[data-paper-reference]')) { clearHoveredRegion(); return; }
          blockDrag.trackModifier(event);
          const pointerDown = pointerDownRef.current;
          if (pointerDown?.startedOnTextLayer && (event.buttons & 1) === 1) {
            const moved = Math.hypot(
              event.clientX - pointerDown.x,
              event.clientY - pointerDown.y,
            );
            if (moved > 2) {
              pointerDown.selectingText = true;
              clearHoveredRegion();
              return;
            }
          }
          queueHoveredSegmentUpdate(event);
        }}
        onPointerUpCapture={(event) => {
          if (blockDrag.ownsPointer(event.pointerId)) {
            blockDrag.pointerHandlers.onPointerUp(event);
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          if ((event.target as Element).closest('[data-paper-reference], [data-hover-surface], [data-sentence-select], [data-record-trigger]')) return;
          if (event.button !== 0) {
            return;
          }
          textSelection.finish();
        }}
        onPointerCancel={event => {
          pointerDownRef.current = null;
          focusRecordSentence(null);
          visualDetail.cancelClick();
          blockDrag.pointerHandlers.onPointerCancel(event);
          textSelection.clear();
        }}
        onLostPointerCapture={blockDrag.pointerHandlers.onLostPointerCapture}
      >
        <PdfReferenceLayer document={pdfDocument} pageIdx={page.pageIdx} enabled={renderEnabled && renderPriority === "visible" && !suppressRegions} />
        <PdfCanvasPage
          pageWidth={pageWidth}
          pdfDocument={pdfDocument}
          pageIdx={page.pageIdx}
          renderPriority={renderPriority}
          pixelLimit={pixelLimit}
          renderEnabled={renderEnabled}
          originalContentWindows={replacement?.windows ?? null}
          searchActive={searchActive}
          searchQuery={searchQuery}
        />

        <PdfTextSelectionHighlightLayer highlights={pageTextSelectionHighlights} />

        {focusedSentenceRegion && pendingTextSelection && !suppressRegions ? (
          <svg aria-hidden="true" data-pdf-sentence-focus className="pointer-events-none absolute inset-0 z-[2] size-full"
            viewBox="0 0 1000 1000" preserveAspectRatio="none">
            <defs><mask id={sentenceFocusMaskId} maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="1000">
              <rect width="1000" height="1000" fill="white" />
              {pendingTextSelection.selection.rects.map(([left, top, right, bottom], index) => (
                <rect key={index} x={left} y={top} width={right - left} height={bottom - top} fill="black" />
              ))}
            </mask></defs>
            <rect x={focusedSentenceRegion.bbox[0]} y={focusedSentenceRegion.bbox[1]}
              width={focusedSentenceRegion.bbox[2] - focusedSentenceRegion.bbox[0]}
              height={focusedSentenceRegion.bbox[3] - focusedSentenceRegion.bbox[1]}
              className="fill-background" opacity="0.4" mask={`url(#${sentenceFocusMaskId})`} />
          </svg>
        ) : null}


        {record?.active && linkedRegion ? (
          <RecordSentenceHighlight pair={record.active} region={linkedRegion} host={hitLayerRef} measure={sourceSentences} />
        ) : hoveredSentence?.sentence && !suppressRegions ? (
          <PdfSentenceHighlight index={hoveredSentence.sentence.index} rects={hoveredSentence.sentence.rects} />
        ) : null}

        {hoveredAnnotation && inlineAnnotationHoverEnabled && !suppressRegions && !blockDrag.dragItem ? (
          <PointerPreview
            anchor={hoveredAnnotation.anchor}
            width={Math.min(360, window.innerWidth - 24)}
            className="pdf-segment-preview p-3 font-sans"
            role="region"
            aria-label="选区批注悬停预览"
          >
            <div {...annotationPaperProps(hoveredAnnotation.annotation)} className="grid gap-2 text-sm leading-5">
              <div className="text-[11px] font-semibold text-muted-foreground">批注原文</div>
              <p className="whitespace-pre-wrap break-words text-foreground">{hoveredAnnotation.annotation.text_selection?.text}</p>
              {hoveredAnnotation.annotation.content.trim() ? (
                <>
                  <div className="border-t pt-2 text-[11px] font-semibold text-muted-foreground">批注</div>
                  <p className="whitespace-pre-wrap break-words text-foreground">{hoveredAnnotation.annotation.content}</p>
                </>
              ) : null}
            </div>
          </PointerPreview>
        ) : null}

        {actionRegion && <TooltipProvider><div data-record-trigger="" className="pdf-block-tools absolute flex flex-col rounded-md border bg-background text-muted-foreground shadow-sm"
          style={{ left: 'min(calc(100% - 2rem - 3px + var(--pdf-right-gutter, 0px)), calc(' + actionRegion.bbox[2] / 10 + '% + 1px))',
            top: `clamp(0px, ${actionRegion.bbox[1] / 10}%, 100% - (${actionInset}))` }}
          onPointerEnter={keepBlockTarget}
          onPointerLeave={() => { leaveActionRegion(); clearListPreviewAfterPointerExit(); }}
          onFocus={keepBlockTarget}
          onBlur={leaveActionRegion}
          onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()}>
          <SegmentRecordButton open={Boolean(recordAnchors?.has(actionRegion.segment.uid) || recordAnchors?.has(actionRegion.sourceSegment.uid))}
            onToggle={() => { visualDetail.cancelClick(); onOpenSegmentNote(actionRegion.segment, true); }} />
          {marginTools}
          {actionMetrics && openExperiment && <TooltipIconButton className="size-8" variant="ghost" label="可视化" tooltipSide="right"
            onClick={event => {
              visualDetail.cancelClick();
              openExperiment({ metrics: actionMetrics, page: page.pageIdx + 1, trigger: event.currentTarget });
            }}><ChartNoAxesCombined aria-hidden /></TooltipIconButton>}
        </div></TooltipProvider>}
        {gripRegion && <BlockDragGrip experiment={experiments.has(gripRegion.segment)} region={gripRegion.id} style={{
          left: `max(calc(0px - var(--pdf-left-gutter, 0px)), calc(${gripRegion.bbox[0] / 10}% - 28px))`,
          top: `min(calc(100% - 28px), ${gripRegion.bbox[1] / 10}%)`,
        }} />}
        <PdfBlockDragPreview item={blockDragItem} preview={blockDrag.preview} canChat={Boolean(onAddAssistantContext)}
          metrics={blockDragItem ? experiments.get(blockDragItem.segment) : undefined} />

        {anchorRegions?.map(([uid, bbox]) => (
          <div key={uid} aria-hidden="true" className="pointer-events-none absolute"
            data-source-segment-uid={uid} style={segmentRegionStyle(bbox)} />
        ))}
        {renderSegmentLayer ? (
          <div className="pointer-events-none absolute inset-0 z-[2]">
            {page.regions.map((region) => {
              const fallback = paragraphFallback?.regionId === region.id && !pendingTextSelection ? paragraphFallback : null;
              const sentenceMode = sentenceHoverEnabled && region.sourceSegment.segment_type === 'paragraph';
              return (
	                <SegmentRegion
	                  interactionSuppressed={suppressRegions}
	                  active={previewRegionId === region.id}
	                  flashed={visualDetail.pendingUid === region.segment.uid || flashSegmentUid === region.segment.uid || flashSegmentUid === region.sourceSegment.uid}
                  hasAnnotation={
                    (annotationsBySegmentUid.get(region.segment.uid)?.length ??
                      0) > 0
                  }
                  hasNote={notesBySegmentUid.has(region.segment.uid)}
	                  hovered={hoverRegionOnly ? localHoveredGroupUid === region.hoverGroupUid :
                    hoverPreviewEnabled && (localHoveredGroupUid === region.hoverGroupUid ||
                      hoveredSegmentUid === region.hoverGroupUid || hoveredSegmentUid === region.sourceSegment.uid)}
                  isContinuation={region.isContinuation}
	                  listItemIndex={region.listItemIndex}
	                  key={region.id}
	                  pageIdx={region.pageIdx}
	                  sourceBacklinkCount={
	                    sourceBacklinksForSegment(region.segment, sourceBacklinksBySegmentUid).length
	                  }
	                  sourceSegmentUid={region.sourceSegment.uid}
                  previewPosition={
                    (hoverPreviewEnabled || (sideOnly && translationVisible && fallback?.source && fallback.paragraphTranslation)) &&
                    !hasCard(region) && !blockDrag.ctrlHeld && !blockDrag.dragItem &&
                    previewRegionId === region.id && (!sentenceMode || fallback) ? previewPosition : null
                  }
                  previewActions={fallback && !sideOnly ? sentenceTools : null}
                  previewNotice={fallback ? [
                    !sideOnly && hoverPreviewShowOriginal && sentenceHoverShowOriginal && !fallback.source ? (hoverPreviewShowRegion ? '逐句原文暂不可用，已显示整段原文' : '当前句原文暂不可用') : null,
                    hoverPreviewShowTranslation && translationVisible && sentenceHoverShowTranslation && !fallback.translation ? (!allowParagraphTranslation ? '当前句译文暂不可用' : fallback.paragraphTranslation ? '逐句译文暂不可用，已显示整段译文' : '逐句译文暂不可用，已回退整段；本段尚无译文') : null,
                  ].filter(Boolean).join('；') || null : null}
                  previewOriginalText={fallback ? (sentenceHoverShowOriginal ? (fallback.source || (hoverPreviewShowRegion ? fallback.paragraphSource : '')) : fallback.paragraphSource) : undefined}
                  previewTranslatedText={fallback ? (sentenceHoverShowTranslation ? (fallback.translation || (allowParagraphTranslation ? fallback.paragraphTranslation : null)) : fallback.paragraphTranslation) : undefined}
                  previewFontSize={hoverPreviewFontSize}
                  previewSize={hoverPreviewSize}
                  previewShowRegion={hoverPreviewShowRegion}
                  previewShowOriginal={!sideOnly && hoverPreviewShowOriginal}
                  previewShowNote={!sideOnly && hoverPreviewShowNote}
                  previewShowAnnotation={!sideOnly && hoverPreviewShowAnnotation}
                  previewShowTranslation={hoverPreviewShowTranslation && !(sideSentenceMode && fallback?.paragraphTranslation && !fallback.translation)}
                  relatedImagePath={
                    isCaptionRole(region.sourceSegment)
                      ? null
                      : region.sourceSegment.asset_path ??
                        relatedImagePathForSegment(
                          region.sourceSegment,
                          page.segments,
                        )
                  }
                  relatedCaptionText={relatedCaptionTextForSegment(
                    region.sourceSegment,
                    page.segments,
                  )}
                  regionBbox={region.bbox}
                  regionId={region.id}
                  segment={region.segment}
                  showRegions={showRegions}
                  sourceEntryId={sourceEntryId}
                  sourceLinkHint={sourceLinkHint}
                  translatedSegment={
                    translationBySegmentUid.get(region.segment.uid) ?? translationBySegmentUid.get(region.sourceSegment.uid) ??
                    null
                  }
                  previewNote={
                    notesBySegmentUid.get(logicalSegmentUid(region.segment))?.text ??
                    notesBySegmentUid.get(region.segment.uid)?.text ??
                    null
                  }
                  previewAnnotations={
                    annotationsBySegmentUid.get(logicalSegmentUid(region.segment)) ??
                    annotationsBySegmentUid.get(region.segment.uid) ??
                    EMPTY_ANNOTATIONS
                  }
                  translationStatus={translationStatus}
                  translationMode={translationMode}
                  replacementFontSize={pageWidth * 9 / 595}
                  translationVisible={translationVisible}
                  workspaceRoot={workspaceRoot}
                  onPreviewPointerEnter={() => {
                    keepBlockTarget();
                    previewPointerInsideRef.current = true;
                    if (hoverAnimationFrameRef.current !== null) {
                      window.cancelAnimationFrame(hoverAnimationFrameRef.current);
                      hoverAnimationFrameRef.current = null;
                    }
                    pendingHoverSampleRef.current = null;
                  }}
                  onPreviewPointerLeave={() => {
                    leaveActionRegion();
                    previewPointerInsideRef.current = false;
                    clearHoveredRegion(true);
                  }}
                  onToggleSegment={() => {
                    if (requiresListItemChoice(region.segment)) {
                      const rect = document.getElementById(`segment-${region.segment.uid}`)?.getBoundingClientRect();
                      setActionMenu({ segment: region.segment, position: { x: rect?.left ?? 0, y: rect?.top ?? 0 } });
                    } else onOpenSegmentNote(region.segment, true);
                  }}
                />
              );
            })}
          </div>
        ) : null}
        {actionMenu ? (
          <SegmentActionMenu
            canAddSourceLink={Boolean(onAddSourceLink)}
            canCopyContent={Boolean(onCopyContent)}
            canCopySourceLink={Boolean(onCopySourceLink)}
            canInsertSegmentImage={Boolean(onInsertSegmentImage)}
            position={actionMenu.position}
            segment={actionMenu.segment}
            annotationAtPoint={actionMenu.annotationAtPoint}
            wholeListSegment={actionMenu.wholeListSegment}
            sourceBacklinks={sourceBacklinksForSegment(actionMenu.segment, sourceBacklinksBySegmentUid)}
            onOpenSourceBacklink={onOpenSourceBacklink}
            onOpenVisualText={segment => setTextSource(pageVisual(segment))}
            onOpenVisualDetail={openVisualDetail}
            onAddAssistantContext={onAddAssistantContext}
            onAddSourceLink={onAddSourceLink}
            onCopySourceLink={onCopySourceLink}
            onCopyContent={onCopyContent}
            onInsertSegmentImage={onInsertSegmentImage}
            onTranslateSegment={onTranslateSegment}
            onOpenSegmentAnnotation={onOpenSegmentAnnotation}
            onOpenSegmentNote={onOpenSegmentNote}
            onOpenSegmentWorkspace={onOpenSegmentWorkspace}
            onClose={clearFloatingSegmentUi}
          />
        ) : null}
        {onCreateTextSelectionAnnotation || onTranslateTextSelection || onAddAssistantContext || onExtractCard ? (
          <PdfTextSelectionToolbar compactActions
            visible={renderPriority === 'visible'}
            autoTranslate={autoTranslateTextSelection || Boolean(focusedSentenceRegion && focusedSentence?.translate)}
            pending={pendingTextSelection}
            onExpandSentence={containingSentence ? () => selectSentence(containingSentence) : undefined}
            onApply={translationMode === 'replace' ? undefined : onCreateTextSelectionAnnotation}
            onClose={closeTextSelectionToolbar}
            onTranslate={onTranslateTextSelection}
            onExtractCard={onExtractCard}
            onAsk={onAddAssistantContext ? ({ segment, text }, intent) => {
              onAddAssistantContext(segment, { selectionText: text,
                draftQuestion: intent === 'explain' ? '请解释刚刚选中的这段内容，并结合原文说明。' : undefined });
              closeTextSelectionToolbar();
            } : undefined}
          />
        ) : null}
      </div>
      {textSource && <VisualTextDialog segment={textSource} pdf={pdfDocument} onClose={() => setTextSource(null)} />}
      {visualDetail.segment ? <PdfVisualDetail key={visualDetail.segment.uid} segment={visualDetail.segment}
        pdfDocument={pdfDocument} workspaceRoot={workspaceRoot} entryId={sourceEntryId}
        onClose={visualDetail.close} onRestoreFocus={() => hitLayerRef.current?.focus({ preventScroll: true })} /> : null}
    </section>
  );
}

export const PdfSourcePage = memo(
  PdfSourcePageImpl,
  (previous, next) => {
    for (const key of Array.from(new Set([...Object.keys(previous), ...Object.keys(next)])) as Array<keyof typeof previous>) {
      // Offscreen placeholders still own document geometry. Skipping pageWidth
      // leaves old wide rows in scrollWidth after a split and miscenters the PDF.
      // PdfCanvasPage gates expensive raster/text work with renderEnabled.
      const previousValue = previous[key];
      const nextValue = next[key];
      if (typeof previousValue === "function" || typeof nextValue === "function") {
        if (Boolean(previousValue) !== Boolean(nextValue)) {
          return false;
        }
        continue;
      }
      if (previousValue !== nextValue) {
        return false;
      }
    }
    return true;
  },
);

function relatedImagePathForSegment(
  segment: SourceSegment,
  segments: SourceSegment[],
) {
  if (segment.asset_path) {
    return segment.asset_path;
  }

  const ownText = segment.markdown ?? segment.text;
  if (isMineruImagePath(ownText)) {
    return ownText;
  }

  if (segment.segment_type !== "figure") {
    return null;
  }

  const segmentIndex = segments.findIndex((item) => item.uid === segment.uid);
  const candidates = segments
    .map((item, index) => ({
      distance: segmentIndex >= 0 ? Math.abs(index - segmentIndex) : index,
      item,
    }))
    .filter(
      ({ item }) =>
        item.segment_type === "figure" &&
        Boolean(
          item.asset_path || isMineruImagePath(item.markdown ?? item.text),
        ),
    )
    .sort((left, right) => left.distance - right.distance);

  return (
    candidates[0]?.item.asset_path ??
    candidates[0]?.item.markdown ??
    candidates[0]?.item.text ??
    null
  );
}

// MinerU v2 keeps captions as separate segments sharing the visual group of
// their figure/table; surface their text when hovering the visual itself.
function relatedCaptionTextForSegment(
  segment: SourceSegment,
  segments: SourceSegment[],
) {
  const groupId = segment.visual_group_id;
  if (!groupId) {
    return null;
  }

  return (
    segments
      .filter(
        (item) =>
          item.uid !== segment.uid &&
          item.visual_group_id === groupId &&
          (item.block_role === "caption" || item.block_role === "footnote"),
      )
      .map((item) => item.text)
      .filter(Boolean)
      .join("\n\n") || null
  );
}

// Hovering a caption shows its text only; the image belongs to the visual
// region, not the caption strip.
function isCaptionRole(segment: SourceSegment) {
  return segment.block_role === "caption" || segment.block_role === "footnote";
}

function sourceBacklinksForSegment(
  segment: SourceSegment,
  sourceBacklinksBySegmentUid: SourceBacklinksBySegmentUid,
) {
  return sourceBacklinksBySegmentUid[segment.uid] ??
    sourceBacklinksBySegmentUid[logicalSegmentUid(segment)] ?? [];
}

function isPdfTextLayerTarget(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest('.pdf-text-layer, [data-pdf-translation-region]'));
}

export function findPdfAnnotationAtPoint(
  annotations: readonly Annotation[],
  pageRect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  clientX: number,
  clientY: number,
): { annotation: Annotation; rect: AnnotationTextSelection['rects'][number] } | null {
  if (pageRect.width <= 0 || pageRect.height <= 0) return null;
  const x = ((clientX - pageRect.left) / pageRect.width) * 1000;
  const y = ((clientY - pageRect.top) / pageRect.height) * 1000;
  let closest: { annotation: Annotation; rect: AnnotationTextSelection['rects'][number] } | null = null;
  for (const annotation of annotations) {
    for (const rect of annotation.text_selection?.rects ?? []) {
      if (x < rect[0] || x >= rect[2] || y < rect[1] || y >= rect[3]) continue;
      if (!closest || regionArea(rect) < regionArea(closest.rect)) {
        closest = { annotation, rect };
      }
    }
  }
  return closest;
}

function regionArea(bbox: readonly [number, number, number, number]) {
  return Math.max(0, bbox[2] - bbox[0]) * Math.max(0, bbox[3] - bbox[1]);
}

function compareHitRegions(
  left: PageSegments["regions"][number],
  right: PageSegments["regions"][number],
) {
  return (
    hitRegionPriority(right) - hitRegionPriority(left) ||
    regionArea(left.bbox) - regionArea(right.bbox)
  );
}

function hitRegionPriority(region: PageSegments["regions"][number]) {
  const role = region.sourceSegment.block_role;
  if (role === "caption" || role === "footnote") {
    return 2;
  }
  if (region.sourceSegment.visual_group_id) {
    return 1;
  }
  return 0;
}

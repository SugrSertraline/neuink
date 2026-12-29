import { PaperReferencesProvider } from '../navigation/PaperReferences';
import { useReflowPinWrap } from './useReflowPinWrap';
import { ReaderPinnedSegments } from '../pins/ReaderPinnedSegments';
import { ReflowSpotlight } from './ReflowStudy';
import { ReflowSelectionActions, type IdeaSelection } from './ReflowSelectionActions';
import { SelectionIdeaDialog } from './SelectionIdeaDialog';
import type { AssistantContextAddOptions } from '@/shared/types/assistant';
import { ReflowSentenceAction } from './ReflowSentenceAction';
import { useReflowTextSelection } from './useReflowTextSelection';
import { useReflowReadingNavigation } from '../navigation/useReflowReadingNavigation';
import { reflowJumpTarget } from '../../sourceJump';
import type { PdfJumpRequest } from '../../types';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { useReflowControls } from './useReflowControls';
import type { CSSProperties } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";

import { hoverInteractionBlocked, useHoverDismiss } from '@/components/ui/hover-interactions';
import { ParagraphTranslationProvider } from './ParagraphTranslationContext';
import { ReflowSegmentPreferencesProvider } from './ReflowSegmentPreferences';
import { useToast } from "@/shared/hooks/useToast";
import type { TranslatedSegment } from "@/shared/ipc/workspaceApi";
import type { ReflowComponentPreferences } from "@/shared/lib/readerPreferences";
import type { Annotation, SegmentBlockNote, SourceSegment } from "@/shared/types/domain";

import {
  logicalSegmentUid,
  groupSegmentsByPage,
  inferPageCount
} from "../pdf-reader/readerUtils";
import { SegmentRail } from "../pdf-reader/SegmentRail";
import { SegmentRailLayout } from "../pdf-reader/SegmentRailLayout";
import { PDF_RAIL_WIDTH } from "../pdf-reader/readerConstants";
import { useReadingActivityTracker } from "../pdf-reader/useReadingActivityTracker";
import type { SourceBacklinksBySegmentUid } from "../../types";
import type { SourceBacklink } from "../../types";
import {
  buildReflowSegmentGroups
} from "./buildReflowBlocks";
import {
  buildReflowGroupIndex,
  estimateReflowGroupSize,
  reflowColumnWidth,
  REFLOW_DEFAULT_WIDTH,
} from "./reflowVirtualization";

export type ReflowTranslationMode = "source" | "translation" | "bilingual" | "sentences";

import { ReflowSegmentGroupView } from './ReflowSegmentGroupView';
import {
  ReflowSourcePreview,
  previewStateForPointer,
  type ReflowPreviewPointerState,
  type ReflowPreviewPosition
} from './ReflowSourcePreview';
import {
  isReflowGroupVisible,
  ReflowComponentPreferencesProvider,
  reflowGroupEstimateScale
} from './ReflowComponentPreferencesContext';

export function ReflowReader({
  entryTitle = '',
  controls, recordCards, recordUids,
  activeSegmentUid,
  annotationsBySegmentUid,
  entryId,
  flashSegmentUid,
  hoverPreviewEnabled,
  hoverPreviewShowOriginal,
  hoverPreviewShowTranslation,
  hoverPreviewShowNote,
  hoverPreviewShowAnnotation,
  paperReferenceHoverEnabled = true,
  notesBySegmentUid,
  pdfDocument,
  reflowBackgroundColor,
  reflowComponents,
  reflowFontSize,
  reflowTranslationMode,
  hiddenSegmentUids,
  segments,
  sourceLinkCountBySegmentUid,
  sourceBacklinksBySegmentUid,
  scrollToSegmentUid,
  scrollRequestKey,
  scrollSentenceIndex,
  localScrollRequest = false,
  jumpRequest,
  translationBySegmentUid,
  workspaceRoot,
  onActivateSegment,
  altClickOpensNote = false,
  onOpenSegmentAnnotation,
  onOpenSegmentWorkspace,
  onOpenSegmentNote,
  onRequirePdfDocument,
  pdfPreviewError,
  onRetryPdfPreview,
  onHideSegment,
  onAddSourceLink,
  onCopyContent,
  onCopySourceLink,
  onOpenSourceBacklink,
  onAddAssistantContext,
  onTranslateSegment,
  onExtractCard,
  autoTranslateTextSelection = false,
  onTranslateTextSelection,
}: {
  controls?: ReturnType<typeof useReflowControls>;
  entryTitle?: string;
  recordCards?: { uid: string; panel: ReactElement }[];
  recordUids?: readonly string[];
  activeSegmentUid: string | null;
  annotationsBySegmentUid: Map<string, Annotation[]>;
  entryId: string;
  flashSegmentUid: string | null;
  hoverPreviewEnabled: boolean;
  hoverPreviewShowOriginal: boolean;
  hoverPreviewShowTranslation: boolean;
  hoverPreviewShowNote: boolean;
  hoverPreviewShowAnnotation: boolean;
  paperReferenceHoverEnabled?: boolean;
  notesBySegmentUid: Map<string, SegmentBlockNote>;
  pdfDocument: PDFDocumentProxy | null;
  reflowBackgroundColor: string;
  reflowComponents: ReflowComponentPreferences;
  reflowFontSize: number;
  reflowTranslationMode: ReflowTranslationMode;
  hiddenSegmentUids: Set<string>;
  segments: SourceSegment[];
  sourceLinkCountBySegmentUid: Map<string, number>;
  sourceBacklinksBySegmentUid: SourceBacklinksBySegmentUid;
  scrollToSegmentUid?: string | null;
  scrollRequestKey?: number;
  scrollSentenceIndex?: number;
  localScrollRequest?: boolean;
  jumpRequest?: PdfJumpRequest | null;
  translationBySegmentUid: Map<string, TranslatedSegment>;
  workspaceRoot: string | null;
  onActivateSegment: (
    segment: SourceSegment,
    options?: { jumpToPdf?: boolean },
  ) => void;
  altClickOpensNote?: boolean;
  onOpenSegmentAnnotation: (segment: SourceSegment) => void;
  onOpenSegmentWorkspace?: (segment: SourceSegment) => void;
  onOpenSegmentNote: (segment: SourceSegment, toggle?: boolean) => void;
  onRequirePdfDocument: () => void;
  pdfPreviewError?: string | null;
  onRetryPdfPreview?: () => void;
  onHideSegment: (segment: SourceSegment) => void;
  onAddSourceLink?: (segment: SourceSegment) => void;
  onCopyContent: (segment: SourceSegment) => void;
  onCopySourceLink: (segment: SourceSegment) => void;
  onOpenSourceBacklink: (backlink: SourceBacklink) => void;
  onAddAssistantContext?: (segment: SourceSegment, options?: AssistantContextAddOptions) => void;
  onTranslateSegment?: (segment: SourceSegment) => void;
  onExtractCard?: import('../selectionCardEligibility').ExtractCardHandler;
  autoTranslateTextSelection?: boolean;
  onTranslateTextSelection?: (input: { segment: SourceSegment; text: string }) => Promise<string>;
}) {
  const { notify } = useToast();
  const unavailableJumpRef = useRef<string | null>(null);
  const segmentGroups = useMemo(
    () => buildReflowSegmentGroups(segments),
    [segments],
  );
  const visibleSegmentGroups = useMemo(
    () =>
      segmentGroups.filter(
        (segmentGroup) =>
          !hiddenSegmentUids.has(segmentGroup.body.uid) &&
          isReflowGroupVisible(segmentGroup, reflowComponents),
      ),
    [hiddenSegmentUids, reflowComponents, segmentGroups],
  );
  const visibleSegments = useMemo(
    () => visibleSegmentGroups.flatMap((segmentGroup) => segmentGroup.segments),
    [visibleSegmentGroups],
  );
  const pageCount = useMemo(() => inferPageCount(segments), [segments]);
  const pages = useMemo(
    () => groupSegmentsByPage(visibleSegments, pageCount),
    [pageCount, visibleSegments],
  );
  const groupIndexBySegmentUid = useMemo(
    () => buildReflowGroupIndex(visibleSegmentGroups),
    [visibleSegmentGroups],
  );
  const previewMoveRef = useRef<
    ((position: ReflowPreviewPosition) => void) | null
  >(null);
  const reflowScrollRef = useRef<HTMLDivElement | null>(null);
  const setViewport = controls?.setViewport;
  const bindViewport = useCallback((element: HTMLDivElement | null) => {
    reflowScrollRef.current = element;
    setViewport?.(element);
  }, [setViewport]);
  // Measure the record with its source row, including list items and figure captions.
  const recordsByRow = new Map<number, ReactElement[]>();
  for (const { uid, panel } of recordCards ?? []) {
    const row = groupIndexBySegmentUid.get(uid);
    if (row === undefined) continue;
    const records = recordsByRow.get(row);
    if (records) records.push(panel);
    else recordsByRow.set(row, [panel]);
  }
  const paperWidth = controls?.width ? reflowColumnWidth(controls.column, controls.zoom) : undefined;
  // Use the existing left margin first. Only reserve the missing space beside the rail.
  const actionInset = controls && paperWidth ? Math.max(0, 28 - (controls.column.available - paperWidth) / 2) : 0;
  // Reserve only the rows that own open cards in addition to the visible window.
  const rangeExtractor = useMemo(() => {
    const pinned = recordUids?.map(uid => groupIndexBySegmentUid.get(uid)).filter((i): i is number => i !== undefined);
    if (!pinned?.length) return defaultRangeExtractor;
    return (range: Range) => [...new Set([...defaultRangeExtractor(range), ...pinned])].sort((a, b) => a - b);
  }, [recordUids, groupIndexBySegmentUid]);
  const readingSurfaceRef = useRef<HTMLElement | null>(null);
  const resumedReadingStateKeyRef = useRef<string | null>(null);
  const [focusedSentence, setFocusedSentence] = useState<{ segmentUid: string; index: number; requestKey: number } | null>(null);
  const activateSegment = useCallback<NonNullable<typeof onActivateSegment>>((segment, options) => {
    setFocusedSentence(null);
    onActivateSegment(segment, options);
  }, [onActivateSegment]);
  const [preview, setPreview] = useState<{
    initialPosition: ReflowPreviewPosition;
    relatedImagePath?: string | null;
    segment: SourceSegment;
  } | null>(null);
  // Keep the previous row offsets intact until the reading anchor has been captured.
  const getItemKey = useCallback((index: number) => visibleSegmentGroups[index]?.id ?? index, [visibleSegmentGroups]);
  const rowVirtualizer = useVirtualizer({
    rangeExtractor,
    count: visibleSegmentGroups.length,
    estimateSize: (index) =>
      estimateReflowGroupSize(
        visibleSegmentGroups[index],
        reflowTranslationMode,
        paperWidth && paperWidth - actionInset,
        reflowFontSize,
      ) * (reflowFontSize / 16) * reflowGroupEstimateScale(
        visibleSegmentGroups[index],
        reflowComponents
      ),
    getItemKey,
    getScrollElement: () => reflowScrollRef.current,
    overscan: 6,
  });
  const [wrapLayer, setWrapLayer] = useState<HTMLDivElement | null>(null);
  useReflowPinWrap(wrapLayer, reflowScrollRef, rowVirtualizer);
  const remeasureRows = useCallback(() => {
    const scroll = reflowScrollRef.current;
    if (!scroll) return;
    const center = scroll.clientHeight / 2 - 24;
    const middle = scroll.scrollTop + center;
    const anchor = scroll.scrollTop > 0 ? rowVirtualizer.getVirtualItemForOffset(middle) : null;
    const offset = anchor?.size ? (middle - anchor.start) / anchor.size : 0;
    // During a width change there is exactly one scroll correction. Per-row corrections
    // would otherwise accumulate with the reader's own anchor on rapid wheel events.
    const adjust = rowVirtualizer.shouldAdjustScrollPositionOnItemSizeChange;
    rowVirtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false;
    try {
      rowVirtualizer.measure();
      rowVirtualizer.getTotalSize();
      readingSurfaceRef.current?.querySelectorAll<HTMLElement>('[data-reflow-virtual-item]').forEach(row => {
        if (rowVirtualizer.isScrolling) rowVirtualizer.resizeItem(Number(row.dataset.index), row.offsetHeight);
        else rowVirtualizer.measureElement(row);
      });
      const height = rowVirtualizer.getTotalSize();
      if (!scroll.clientWidth) return;
      const next = anchor && rowVirtualizer.measurementsCache[anchor.index];
      if (next && next.key === anchor.key) {
        // The next render can mount rows above the viewport before the native
        // scroll event. Let their size corrections start at the new position.
        const surface = readingSurfaceRef.current;
        if (surface) surface.style.height = `${height}px`;
        scroll.scrollTop = next.start + offset * next.size - center;
        rowVirtualizer.scrollOffset = scroll.scrollTop;
      }
    } finally {
      rowVirtualizer.shouldAdjustScrollPositionOnItemSizeChange = adjust;
    }
  }, [rowVirtualizer]);
  useLayoutEffect(() => {
    remeasureRows();
  }, [paperWidth, actionInset, reflowComponents, reflowFontSize, reflowTranslationMode, remeasureRows, rowVirtualizer]);
  const managedWidth = Boolean(controls);
  useEffect(() => {
    const surface = readingSurfaceRef.current;
    if (managedWidth || !surface || typeof ResizeObserver === 'undefined') return;
    let previousWidth: number | null = null;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      // Minimized windows can report a zero-sized reading surface. Keep the
      // measured rows so restoring the same width does not rebuild the paper.
      if (width <= 0) return;
      if (previousWidth !== null && width !== previousWidth) remeasureRows();
      previousWidth = width;
    });
    observer.observe(surface);
    return () => observer.disconnect();
  }, [managedWidth, remeasureRows]);
  const navigation = useReflowReadingNavigation(reflowScrollRef, visibleSegmentGroups, rowVirtualizer, groupIndexBySegmentUid);
  const linkedSentenceUid = navigation.linkedTarget?.segmentUid ?? scrollToSegmentUid;
  const linkedSentenceIndex = navigation.linkedTarget ? navigation.linkedTarget.sentenceIndex : scrollSentenceIndex;
  const linkedSentenceRequest = navigation.linkedTarget?.requestKey ?? scrollRequestKey;
  const textSelection = useReflowTextSelection(reflowScrollRef, visibleSegments, Boolean(onExtractCard));
  const [idea, setIdea] = useState<IdeaSelection | null>(null);
  const virtualRows = rowVirtualizer.getVirtualItems();
  const scrollTop = reflowScrollRef.current?.scrollTop ?? 0;
  const viewportBottom = scrollTop + (reflowScrollRef.current?.clientHeight ?? 0);
  const currentRow = virtualRows.find(row => row.end > scrollTop + 1 && row.start < viewportBottom);
  const readingUid = currentRow && visibleSegmentGroups[currentRow.index]?.body.uid;
  const visiblePageIndexes = useMemo(
    () => [...new Set(
      virtualRows
        .filter((row) => row.end >= scrollTop && row.start <= viewportBottom)
        .flatMap((row) => visibleSegmentGroups[row.index]?.segments.map((segment) => segment.page_idx) ?? [])
    )].sort((left, right) => left - right),
    [scrollTop, viewportBottom, virtualRows, visibleSegmentGroups]
  );
  const savedReadingState = useReadingActivityTracker({
    enabled: visibleSegmentGroups.length > 0,
    entryId,
    mode: "reflow",
    pageCount,
    scrollRef: reflowScrollRef,
    visiblePageIndexes,
    workspaceRoot,
  });
  const setPage = controls?.setPage, setContent = controls?.setContent;
  useLayoutEffect(() => {
    setContent?.(visibleSegments);
  }, [setContent, visibleSegments]);
  useEffect(() => {
    const viewport = reflowScrollRef.current;
    if (!viewport || !setPage || !visibleSegmentGroups.length) return;
    const update = () => {
      const atEnd = viewport.scrollTop > 0 && viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1;
      const row = rowVirtualizer.getVirtualItemForOffset(Math.max(0, viewport.scrollTop + 1));
      const group = visibleSegmentGroups[atEnd ? visibleSegmentGroups.length - 1 : row?.index ?? 0];
      if (group) setPage(group.body.page_idx + 1);
    };
    update();
    viewport.addEventListener('scroll', update, { passive: true });
    return () => viewport.removeEventListener('scroll', update);
  }, [rowVirtualizer, visibleSegmentGroups, setPage, paperWidth]);
  useEffect(() => {
    if (navigation.hasRetainedPosition || jumpRequest || scrollToSegmentUid || !savedReadingState || savedReadingState.current_page_idx === null) {
      return;
    }
    const resumeKey = `${entryId}:${savedReadingState.document_hash ?? "none"}`;
    if (resumedReadingStateKeyRef.current === resumeKey) {
      return;
    }
    const groupIndex = visibleSegmentGroups.findIndex((group) =>
      group.segments.some((segment) => segment.page_idx >= savedReadingState.current_page_idx!)
    );
    if (groupIndex >= 0) {
      resumedReadingStateKeyRef.current = resumeKey;
      rowVirtualizer.scrollToIndex(groupIndex, { align: "start" });
    }
  }, [entryId, navigation.hasRetainedPosition, jumpRequest, scrollToSegmentUid, rowVirtualizer, savedReadingState, visibleSegmentGroups]);
  useEffect(() => {
    if (!jumpRequest && !scrollToSegmentUid) return;
    const jumpKey = jumpRequest ? `${entryId}:source:${jumpRequest.requestKey}` : `${entryId}:${scrollToSegmentUid}:${scrollRequestKey}`;
    if (navigation.isJumpHandled?.(jumpKey)) return;
    const target = jumpRequest ? reflowJumpTarget(visibleSegmentGroups, jumpRequest) : null;
    const segmentUid = (jumpRequest ? target?.segmentUid : scrollToSegmentUid) ?? undefined;
    const groupIndex = segmentUid ? groupIndexBySegmentUid.get(segmentUid) : undefined;
    if (groupIndex !== undefined) {
      const localOnly = localScrollRequest || Boolean(jumpRequest?.targetSurfaceKey);
      navigation.markJumpHandled?.(jumpKey, { localOnly });
      if (navigation.navigate) navigation.navigate({ pageIdx: visibleSegmentGroups[groupIndex].body.page_idx, segmentUid, ...(localOnly ? { focus: false } : {}) }, { localOnly });
      else rowVirtualizer.scrollToIndex(groupIndex, { align: 'center' });
    } else if (jumpRequest && unavailableJumpRef.current !== jumpKey) {
      unavailableJumpRef.current = jumpKey;
      notify({ tone: 'default', title: `第 ${jumpRequest.pageIdx + 1} 页没有可定位的重排内容`,
        description: '该页内容可能已隐藏或未解析，请恢复隐藏内容后重新定位，或手动切换到 PDF 查看。' });
    }
  }, [entryId, groupIndexBySegmentUid, rowVirtualizer, scrollRequestKey, scrollToSegmentUid, localScrollRequest, jumpRequest, visibleSegmentGroups, notify]);
  useEffect(() => {
    if (!linkedSentenceUid || linkedSentenceIndex === undefined || linkedSentenceRequest === undefined) {
      setFocusedSentence(null);
      return;
    }
    const focus = { segmentUid: linkedSentenceUid, index: linkedSentenceIndex, requestKey: linkedSentenceRequest };
    setFocusedSentence(focus);
    let attempts = 0;
    let seekTimer: number | null = null;
    const seek = () => {
      const container = reflowScrollRef.current;
      const target = Array.from(container?.querySelectorAll<HTMLElement>('[data-reading-sentence-index]') ?? [])
        .find(element => element.dataset.readingSegmentUid === focus.segmentUid &&
          Number(element.dataset.readingSentenceIndex) <= focus.index &&
          focus.index < Number(element.dataset.readingSentenceEndIndex ?? Number(element.dataset.readingSentenceIndex) + 1));
      if (container && target) {
        const bounds = container.getBoundingClientRect();
        const scale = bounds.width / (container.offsetWidth || bounds.width) || 1;
        const distance = (target.getBoundingClientRect().top - bounds.top - bounds.height / 3) / scale;
        container.scrollTo({ top: container.scrollTop + distance, behavior: navigation.linkedTarget ? 'auto' : 'smooth' });
      } else if (++attempts < 24) seekTimer = window.setTimeout(seek, 50);
    };
    seekTimer = window.setTimeout(seek, 0);
    return () => { if (seekTimer !== null) window.clearTimeout(seekTimer); };
  }, [linkedSentenceRequest, linkedSentenceIndex, linkedSentenceUid]);
  const updatePreview = useCallback(
    (next: ReflowPreviewPointerState | null) => {
      if (!hoverPreviewEnabled || !next || hoverInteractionBlocked()) {
        setPreview(null);
        return;
      }

      previewMoveRef.current?.(next.position);
      setPreview((current) => previewStateForPointer(current, next));
    },
    [hoverPreviewEnabled],
  );

  useHoverDismiss(() => setPreview(null), hoverPreviewEnabled);

  useEffect(() => {
    if (!hoverPreviewEnabled) {
      setPreview(null);
    }
  }, [hoverPreviewEnabled]);

  return (
    <PaperReferencesProvider segments={segments} entryId={entryId} workspaceRoot={workspaceRoot} pdfDocument={pdfDocument} hoverEnabled={paperReferenceHoverEnabled} onRequirePdfDocument={onRequirePdfDocument} pdfPreviewError={pdfPreviewError} onRetryPdfPreview={onRetryPdfPreview}>
    <ReflowComponentPreferencesProvider value={reflowComponents}>
    <ParagraphTranslationProvider root={workspaceRoot} entryId={entryId}>
    <ReflowSegmentPreferencesProvider root={workspaceRoot} entryId={entryId}>
    <div className="reflow-reader-pane relative h-full min-h-0 min-w-0 overflow-hidden">
      <ReaderPinnedSegments entryId={entryId} workspaceRoot={workspaceRoot} reflow wrapLayerRef={setWrapLayer} onRequirePdfDocument={onRequirePdfDocument}
        figures={visibleSegments} pdfError={pdfPreviewError} onRetryPdf={onRetryPdfPreview}
        pdfDocument={pdfDocument} scrollRef={reflowScrollRef}
        onLocate={segment => {
          const index = groupIndexBySegmentUid.get(segment.uid);
          if (index === undefined) return false;
          rowVirtualizer.scrollToIndex(index, { align: 'start' });
          return true;
        }}>
      <SegmentRailLayout
      rail={
        <SegmentRail
          activeSegmentUid={readingUid ?? activeSegmentUid}
          annotationsBySegmentUid={annotationsBySegmentUid}
          flashSegmentUid={flashSegmentUid}
          notesBySegmentUid={notesBySegmentUid}
          pages={pages}
          selectedSegmentUid={activeSegmentUid}
          onJumpToSegment={(segmentUid) => {
            const groupIndex = groupIndexBySegmentUid.get(segmentUid);
            if (groupIndex === undefined) return;
            navigation.beginUserNavigation?.();
            navigation.remember?.();
            rowVirtualizer.scrollToIndex(groupIndex, { align: "start" });
          }}
        />
      }
    >
      <div
        ref={bindViewport}
        data-reader-scroll
        onPointerUp={() => { textSelection.capture(); setPreview(null); }}
        onKeyUp={event => { if (event.shiftKey) { textSelection.capture(); setPreview(null); } }}
        tabIndex={-1}
        className="reflow-document-scroll h-full min-h-0 min-w-0 overflow-auto [overflow-anchor:none]"
        data-reflow-background-color={reflowBackgroundColor}
        style={reflowSurfaceStyle(reflowBackgroundColor)}
      >
        <div data-reflow-document-stage className="relative min-h-full py-6"
          style={{ marginLeft: PDF_RAIL_WIDTH, paddingInline: controls ? 0 : 48 }}>
        <article
          ref={readingSurfaceRef}
          data-reflow-total-groups={visibleSegmentGroups.length}
          data-reflow-font-size={reflowFontSize}
          className="reflow-reading-surface relative mx-auto w-full min-w-0"
          style={{ '--reflow-preferred-font-size': `${reflowFontSize}px`, maxWidth: paperWidth ?? REFLOW_DEFAULT_WIDTH, height: rowVirtualizer.getTotalSize() } as CSSProperties}
        >
        <ReflowSpotlight groups={visibleSegmentGroups}>
        {visibleSegmentGroups.length > 0 ? (
          virtualRows.map((virtualRow) => {
            const segmentGroup = visibleSegmentGroups[virtualRow.index];
            return (
              <div
                data-index={virtualRow.index}
                data-reflow-virtual-item
                key={segmentGroup.id}
                ref={rowVirtualizer.measureElement}
                className="absolute left-0 top-0 w-full"
                style={{ transform: `translateY(${virtualRow.start}px)`, paddingInlineStart: actionInset }}
              >
                <ReflowSegmentGroupView
                  activeSegmentUid={activeSegmentUid}
                  flashSegmentUid={flashSegmentUid ?? navigation.flashUid}
                  focusedSentenceIndex={focusedSentence?.segmentUid === segmentGroup.body.uid ? focusedSentence.index : undefined}
                  sentenceLinked={linkedSentenceIndex !== undefined && linkedSentenceUid === segmentGroup.body.uid}
                  active={segmentGroup.segments.some(
                    (segment) => segment.uid === activeSegmentUid,
                  )}
                  annotationsBySegmentUid={annotationsBySegmentUid}
                  entryId={entryId}
                  flashed={segmentGroup.segments.some(
                    (segment) => segment.uid === flashSegmentUid || segment.uid === navigation.flashUid,
                  )}
                  hoverPreviewEnabled={hoverPreviewEnabled}
                  notesBySegmentUid={notesBySegmentUid}
                  pdfDocument={pdfDocument}
                  pdfPreviewError={pdfPreviewError}
                  onRetryPdfPreview={onRetryPdfPreview}
                  reflowTranslationMode={reflowTranslationMode}
                  segmentGroup={segmentGroup}
                  translationBySegmentUid={translationBySegmentUid}
                  sourceLinkCountBySegmentUid={sourceLinkCountBySegmentUid}
                  sourceBacklinksBySegmentUid={sourceBacklinksBySegmentUid}
                  workspaceRoot={workspaceRoot}
                  onActivateSegment={activateSegment}
                  recordOpen={recordUids?.includes(segmentGroup.body.uid)}
                  altClickOpensNote={altClickOpensNote}
                  onOpenSegmentAnnotation={onOpenSegmentAnnotation}
                  onOpenSegmentWorkspace={onOpenSegmentWorkspace}
                  onOpenSegmentNote={onOpenSegmentNote}
                  onPreviewChange={updatePreview}
                  onRequirePdfDocument={onRequirePdfDocument}
                  onHideSegment={onHideSegment}
                  onAddSourceLink={onAddSourceLink}
                  onCopyContent={onCopyContent}
                  onCopySourceLink={onCopySourceLink}
                  onOpenSourceBacklink={onOpenSourceBacklink}
                  onAddAssistantContext={onAddAssistantContext}
                  onTranslateSegment={onTranslateSegment}
                />
                {recordsByRow.get(virtualRow.index)}
              </div>
            );
          })
        ) : (
          <div className="rounded-md border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
            此 Entry 尚未解析出可显示的正文。
          </div>
        )}
        </ReflowSpotlight>
        </article>
        </div>
      </div>
      </SegmentRailLayout>
      </ReaderPinnedSegments>

      {onTranslateTextSelection && !textSelection.pending && !idea && !preview && <ReflowSentenceAction
        root={reflowScrollRef} translate={range => textSelection.selectSentence(range, true)} />}
      <ReflowSelectionActions autoTranslate={autoTranslateTextSelection || textSelection.pending?.translate}
        onExpandSentence={textSelection.expandSentence}
        pending={textSelection.pending} onClose={textSelection.close} onTranslate={onTranslateTextSelection}
        onExtractCard={onExtractCard}
        onIdea={selection => { setIdea(selection); textSelection.close(); }}
        onAsk={onAddAssistantContext ? ({ segment, text }, intent) => {
          onAddAssistantContext(segment, { selectionText: text,
            draftQuestion: intent === 'explain' ? '请解释刚刚选中的这段内容，并结合原文说明。' : undefined });
          textSelection.close();
        } : undefined} />

      {idea && <SelectionIdeaDialog selection={idea} entryId={entryId} entryTitle={entryTitle} close={() => setIdea(null)} />}
      {preview && !textSelection.pending && !idea ? (
        <ReflowSourcePreview
          annotations={
            annotationsBySegmentUid.get(logicalSegmentUid(preview.segment)) ??
            annotationsBySegmentUid.get(preview.segment.uid) ??
            []
          }
          initialPosition={preview.initialPosition}
          noteText={
            notesBySegmentUid.get(logicalSegmentUid(preview.segment))?.text ??
            notesBySegmentUid.get(preview.segment.uid)?.text ??
            null
          }
          relatedImagePath={preview.relatedImagePath}
          segment={preview.segment}
          showAnnotation={hoverPreviewShowAnnotation}
          showNote={hoverPreviewShowNote}
          showOriginal={hoverPreviewShowOriginal}
          showTranslation={hoverPreviewShowTranslation}
          translatedText={
            translationBySegmentUid.get(logicalSegmentUid(preview.segment))?.translated_text ??
            translationBySegmentUid.get(preview.segment.uid)?.translated_text ??
            null
          }
          pdfDocument={pdfDocument}
          sourceEntryId={entryId}
          workspaceRoot={workspaceRoot}
          onMoveReady={(move) => {
            previewMoveRef.current = move;
          }}
        />
      ) : null}
    </div>
    </ReflowSegmentPreferencesProvider>
    </ParagraphTranslationProvider>
    </ReflowComponentPreferencesProvider>
    </PaperReferencesProvider>
  );
}

function reflowSurfaceStyle(backgroundColor: string): CSSProperties {
  const dark = isDarkHexColor(backgroundColor);
  const foreground = dark ? '#f8fafc' : '#172033';

  return {
    '--background': backgroundColor,
    '--border': `color-mix(in srgb, ${backgroundColor} 80%, ${foreground})`,
    '--card': backgroundColor,
    '--card-foreground': foreground,
    '--foreground': foreground,
    '--muted': `color-mix(in srgb, ${backgroundColor} 90%, ${foreground})`,
    '--muted-foreground': dark ? '#cbd5e1' : '#697386',
    backgroundColor,
    color: foreground,
  } as CSSProperties;
}

function isDarkHexColor(color: string) {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!match) return false;

  const [red, green, blue] = match.slice(1).map((value) => Number.parseInt(value, 16));
  return (red * 299 + green * 587 + blue * 114) / 1000 < 140;
}

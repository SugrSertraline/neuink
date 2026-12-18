import { ExperimentPanelProvider } from './experiment/ExperimentPanel';
import { AnnotationDeleteContext } from '@/modules/annotations/components/QuickAnnotationDelete';
import { useClickBurst } from '@/shared/hooks/useClickBurst';
import { ReaderLoading } from './ReaderLoading';
import { workspaceStorageIdentity } from '@/shared/lib/workspaceStorageIdentity';
import { PaperReferencesProvider } from './navigation/PaperReferences';
import type { ComponentProps } from 'react';
import { ReadingNavigationScope, segmentTarget, useReadingNavigation } from './navigation/ReadingNavigation';
import { ReadingNavigationControls } from './navigation/ReadingNavigationControls';
import { usePdfReadingNavigation } from './navigation/usePdfReadingNavigation';
import { readingAssistantContext } from './readingAssistantContext';
import { metric } from '@/shared/lib/performanceLog';
import { buildSegmentNoteLookup } from './pdf-reader/segmentNoteLookup';
import { useReadingSession } from '../parallel-reading/ReadingSessionContext';
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  openPdfFile,
  revealPdfFile,
  saveNoteAssetBytes,
  type PdfReaderResponse,
} from "@/shared/ipc/workspaceApi";
import { Button } from "@/components/ui/button";
import { useToast } from "@/shared/hooks/useToast";
import { useAppearance } from '@/shared/components/AppearanceProvider';
import { canHighlightPdfRegion, type ReaderPreferences } from "@/shared/lib/readerPreferences";
import type {
  Annotation,
  AnnotationId,
  AnnotationImportance,
  AnnotationTextSelection,
  SegmentBlockNote,
  SourceLink,
  SourceSegment,
} from "@/shared/types/domain";
import type {
  AssistantContextAddOptions,
  AssistantActiveSegment,
  AssistantContextInput,
} from "@/shared/types/assistant";

import type { LibraryEntry } from "../../library/components/LibrarySidebar";
import { SegmentAnnotationEditor } from "../../annotations/components/SegmentAnnotationEditor";
import type {
  MarkdownNoteTarget,
  PdfJumpRequest,
  SourceBacklink,
  SourceBacklinksBySegmentUid,
} from "../types";
import { FloatingSegmentPanel } from "./pdf-reader/FloatingSegmentPanel";
import { RecordSentenceProvider } from "./pdf-reader/recordSentenceLink";
import { useRecordMemory } from "./useRecordMemory";
import { PdfReaderDocumentPane } from "./pdf-reader/PdfReaderDocumentPane";
import { effectivePdfBookMode } from './pdf-reader/pdfReadingMode';
import { ReaderMessage } from "./pdf-reader/ReaderMessage";
import {
  findSegmentByLogicalOrRealUid,
} from "./pdf-reader/pdfReaderSupport";
import { mergePdfAnnotationAnchorSegments } from "./pdf-reader/pdfPageAnnotations";
import { ReaderToolbar } from "./pdf-reader/ReaderToolbar";
import { ReaderSurfaceFrame } from "./ReaderSurfaceFrame";
import { BlockNotePanel } from "./pdf-reader/BlockNotePanel";
import { SegmentRail } from "./pdf-reader/SegmentRail";
import { SegmentRailLayout } from "./pdf-reader/SegmentRailLayout";
import {
  PDF_RAIL_WIDTH,
  pdfRecordInset, pdfRecordWidth,
  PDF_ZOOM_STEP,
} from "./pdf-reader/readerConstants";
import type { PageSegments } from "./pdf-reader/types";
import {
  groupSegmentsByPage,
  inferPageCount,
  logicalSegmentUid,
  recordSideForSegment,
  scrollToPage,
  scrollToPdfRect,
  scrollToSegment
} from "./pdf-reader/readerUtils";
import { usePdfBytes } from "./pdf-reader/usePdfBytes";
import { usePdfDocument } from "./pdf-reader/usePdfDocument";
import { usePdfReaderData } from "./pdf-reader/usePdfReaderData";
import { usePdfReaderZoom } from "./pdf-reader/usePdfReaderZoom";
import { isVisualSegment } from "./pdf-reader/usePdfVisualDetail";
import { useReadingActivityTracker } from "./pdf-reader/useReadingActivityTracker";
import { usePdfAnnotationActions } from "./pdf-reader/usePdfAnnotationActions";
import { usePdfSegmentNavigation } from "./pdf-reader/usePdfSegmentNavigation";
import { usePdfSourceJump } from './pdf-reader/usePdfSourceJump';
import { usePdfSourceLinkActions } from "./pdf-reader/usePdfSourceLinkActions";
import { usePdfTextSearch } from "./pdf-reader/usePdfTextSearch";
import { usePdfTranslationController } from "./pdf-reader/usePdfTranslationController";
import { usePdfViewportMetrics } from "./pdf-reader/usePdfViewportMetrics";
import { useEntryTagSuggestions } from "./pdf-reader/useEntryTagSuggestions";
import { useSegmentNoteDraft } from "./pdf-reader/useSegmentNoteDraft";
import { useGuardedSegmentAction } from "./useGuardedSegmentAction";
import {
  discardSegmentEditorsBeforeClose,
  hasUnsavedSegmentEditors,
  saveSegmentEditorsBeforeClose,
} from "./segmentEditorDirtyRegistry";
import { translateTextSelection } from "../translation/entryTranslation";
import { ReadingSelectionToolbarProvider } from './pdf-reader/ReadingSelectionToolbarProvider';
import { textSelectionAnnotationDraft, type TextSelectionAnnotationInput } from './pdf-reader/textSelectionAnnotation';
import { TranslationTaskDialog } from "../translation/TranslationTaskDialog";
import { PaperExportDialog } from "../export/PaperExportDialog";
import { UnsavedSegmentChangesDialog } from "./pdf-reader/UnsavedSegmentChangesDialog";

type MineruPdfReaderProps = {
  entry: LibraryEntry;
  editorScopeKey: string;
  workspaceRoot: string | null;
  jumpRequest: PdfJumpRequest | null;
  recordReloadKey: number;
  reloadKey: number;
  pairedMarkdownNoteTarget: MarkdownNoteTarget | null;
  sharedSegmentNoteDrafts: Record<string, string>;
  sourceBacklinksBySegmentUid: SourceBacklinksBySegmentUid;
  readerPreferences: ReaderPreferences;
  onReaderPreferencesChange: (preferences: ReaderPreferences) => void;
  onApplyEntryTagPaths: (
    entryId: string,
    tagPaths: string[],
  ) => Promise<unknown> | unknown;
  onCreateMarkdownSourceLink: (
    entryId: string,
    noteId: string,
    sourceEntryId: string,
    segmentUid: string,
  ) => Promise<SourceLink>;
  onImportMarkdownNoteSegmentAsset: (
    entryId: string,
    noteId: string,
    sourceEntryId: string,
    segmentUid: string,
  ) => Promise<{ markdown_path: string; file_path: string }>;
  onReadPdfReader: (entryId: string) => Promise<PdfReaderResponse>;
  onRefreshEntries?: () => Promise<void>;
  onRetryPdfParse: (entryId: string) => Promise<void> | void;
  onStartPdfParse: (entryId: string) => Promise<void> | void;
  onExtractCard?: import('./selectionCardEligibility').ExtractCardHandler;
  onOpenSourceBacklink: (backlink: SourceBacklink) => void;
  onOpenSegmentNotesSurface: (segmentUid: string, mode?: 'note' | 'annotation') => void;
  onOpenAnnotationsSurface: (segmentUid: string) => void;
  onAddAssistantContext?: (
    context: AssistantContextInput,
    options?: AssistantContextAddOptions,
  ) => void;
  onActiveSegmentChange?: (segment: AssistantActiveSegment | null) => void;
  sentenceLinkEnabled?: boolean;
  syncOnlyOnSegmentClick?: boolean;
  onSaveSegmentNote: (
    entryId: string,
    segmentUid: string,
    text: string,
  ) => Promise<SegmentBlockNote[]>;
  onSharedSegmentNoteDraftChange: (segmentUid: string, text: string | null) => void;
  onSaveAnnotation: (
    entryId: string,
    annotation: {
      annotationId?: AnnotationId | null;
      content: string;
      importance: AnnotationImportance;
      kind: string;
      segmentUid: string;
      textSelection?: AnnotationTextSelection | null;
    },
  ) => Promise<Annotation[]>;
  onDeleteAnnotation: (
    entryId: string,
    annotationId: AnnotationId,
  ) => Promise<Annotation[]>;
  onExportTranslationNote: (
    entryId: string,
    title: string,
    markdown: string,
  ) => Promise<void>;
  onQueuePendingSourceLinkInsertion: (
    entryId: string,
    noteId: string,
    link: SourceLink,
  ) => void;
  onQueuePendingNoteImageInsertion: (
    entryId: string,
    noteId: string,
    image: { alt?: string | null; id: string; markdownPath: string },
  ) => void;
};

function MineruPdfReaderBody({
  entry,
  editorScopeKey,
  workspaceRoot,
  jumpRequest: externalJumpRequest,
  recordReloadKey,
  reloadKey,
  pairedMarkdownNoteTarget,
  sharedSegmentNoteDrafts,
  sourceBacklinksBySegmentUid,
  readerPreferences,
  onReaderPreferencesChange,
  onApplyEntryTagPaths,
  onCreateMarkdownSourceLink,
  onImportMarkdownNoteSegmentAsset,
  onReadPdfReader,
  onRefreshEntries,
  onRetryPdfParse,
  onStartPdfParse,
  onExtractCard,
  onOpenSourceBacklink,
  onOpenSegmentNotesSurface,
  onOpenAnnotationsSurface,
  onAddAssistantContext,
  onActiveSegmentChange,
  sentenceLinkEnabled = false,
  syncOnlyOnSegmentClick = false,
  onDeleteAnnotation,
  onExportTranslationNote,
  onQueuePendingSourceLinkInsertion,
  onQueuePendingNoteImageInsertion,
  onSaveSegmentNote,
  onSharedSegmentNoteDraftChange,
  onSaveAnnotation,
}: MineruPdfReaderProps) {
  const { dismiss, notify } = useToast();
  const {
    annotations: savedAnnotations,
    loadState,
    retry: retryPdfReaderData,
    segmentNotes,
    setAnnotations,
    setSegmentNotes,
  } = usePdfReaderData({
    entry,
    onReadPdfReader,
    recordReloadKey,
    reloadKey,
  });
  const readingSession = useReadingSession();
  const { appearance } = useAppearance();
  const bookMode = effectivePdfBookMode(appearance, readerPreferences);
  const jumpRequest = readingSession?.jump ?? externalJumpRequest;
  const [hoveredSegmentUid, setHoveredSegmentUid] = useState<string | null>(
    null,
  );
  const [paperExportOpen, setPaperExportOpen] = useState(false);
  const [segmentOverlayOpen, setSegmentOverlayOpen] = useState(false);
  const [confirmSegmentCloseOpen, setConfirmSegmentCloseOpen] = useState(false);
  const [segmentCloseBusy, setSegmentCloseBusy] = useState(false);
  const [noteMode, setNoteMode] = useState<"segment" | "annotation">(
    "segment",
  );
  const [parseRetryBusy, setParseRetryBusy] = useState(false);
  const [visiblePageIndexes, setVisiblePageIndexes] = useState<number[]>([]);
  const parseStatusToastRef = useRef<{ key: string; id: string } | null>(null);
  const resumedReadingStateKeyRef = useRef<string | null>(null);

  const {
    annotations,
    busy: annotationBusy,
    focusId: annotationFocusId,
    save: saveAnnotation,
    scheduleDelete: scheduleAnnotationDelete,
    setFocusId: setAnnotationFocusId,
  } = usePdfAnnotationActions({
    annotations: savedAnnotations,
    entryId: entry.id,
    onDeleteAnnotation,
    onSaveAnnotation,
    setAnnotations,
  });

  const pdfPath = loadState.status === "ready" ? loadState.data.pdf_path : null;
  const pdfBytesState = usePdfBytes(pdfPath, entry.pdfContentHash);
  const pdfState = usePdfDocument(
    pdfBytesState.status === "ready" ? pdfBytesState.bytes : null,
  );

  const segments = loadState.status === "ready" ? loadState.data.segments : [];
  const navigableSegments = useMemo(
    () => mergePdfAnnotationAnchorSegments(segments, annotations),
    [annotations, segments],
  );
  const {
    apply: applyRecommendedTags,
    busy: tagSuggestionBusy,
    error: tagSuggestionError,
    generate: generateRecommendedTags,
    generatedAt: tagSuggestionGeneratedAt,
    disabledReason: tagSuggestionDisabledReason,
    phase: tagSuggestionPhase,
    showInReader: showTagSuggestionsInReader,
    discard: dismissTagSuggestions,
    open: tagSuggestionsOpen,
    recommendations: recommendedTags,
    selectedPaths: selectedSuggestedTagPaths,
    setOpen: setTagSuggestionsOpen,
    toggleRecommendation: toggleRecommendedTag,
  } = useEntryTagSuggestions({
    entry,
    onApplyEntryTagPaths,
    workspaceRoot,
  });
  const notesBySegmentUid = useMemo(() => buildSegmentNoteLookup(segmentNotes, segments), [segmentNotes, segments]);
  const annotationsBySegmentUid = useMemo(() => {
    const next = new Map<string, Annotation[]>();
    for (const annotation of annotations) {
      const current = next.get(annotation.segment_uid) ?? [];
      current.push(annotation);
      next.set(annotation.segment_uid, current);
    }
    return next;
  }, [annotations]);
  const {
    copy: copySourceLink,
    copyContent,
    createFromSegment: createSourceLinkForMarkdownNote,
  } = usePdfSourceLinkActions({
    activeTarget: pairedMarkdownNoteTarget,
    entryId: entry.id,
    entryTitle: entry.title,
    onCreateMarkdownSourceLink,
    onQueuePendingSourceLinkInsertion,
  });
  const {
    noteBusy,
    noteDirty,
    discardNote,
    noteText,
    saveNote,
    selectedSegment,
    selectSegment,
    updateNoteText,
  } = useSegmentNoteDraft({
    workspaceRoot,
    onReveal: () => { setNoteMode('segment'); setSegmentOverlayOpen(true); },
    draftScopeKey: editorScopeKey,
    entryId: entry.id,
    notesBySegmentUid,
    onSegmentNotesSaved: setSegmentNotes,
    onSaveSegmentNote,
    onSharedDraftChange: onSharedSegmentNoteDraftChange,
    sharedDrafts: sharedSegmentNoteDrafts,
  });

  const {
    bySegmentUid: translationBySegmentUid,
    exportTranslation,
    pause: pauseTranslation,
    cancel: cancelTranslation,
    resume: resumeTranslation,
    translationPaused,
    stopPending: translationStopPending,
    setTaskOpen: setTranslationTaskOpen,
    start: startTranslation,
    taskOpen: translationTaskOpen,
    translateSegment: translateSingleSegment,
    translatingSegmentUid,
    translation,
    translationBusy,
    translationDetail,
    translationJobProgress,
    translationMessage,
    translationMode,
    visible: translationVisible,
  } = usePdfTranslationController({
    entryId: entry.id,
    entryTitle: entry.title,
    loadReady: loadState.status === "ready",
    onExportTranslationNote,
    segments,
    workspaceRoot,
  });
  const { activeScrollSegmentUid, bindPdfScrollElement, pdfScrollRef, pdfViewportWidth } =
    usePdfViewportMetrics({ segments });
  const pageCount =
    pdfState.status === "ready"
      ? pdfState.document.numPages
      : inferPageCount(segments);

  const pages = useMemo(
    () => groupSegmentsByPage(segments, pageCount),
    [pageCount, segments],
  );
  const byRecordUid = useMemo(() => new Map(pages.flatMap(page =>
    page.regions.map(({ segment }) => [segment.uid, segment] as const))), [pages]);
  const recordMemory = useRecordMemory({
    workspaceRoot, entryId: entry.id, documentId: entry.pdfContentHash || entry.pdfFileName,
    surface: 'pdf',
    findSegment: uid => byRecordUid.get(uid) ?? (selectedSegment?.uid === uid ? selectedSegment : null),
    ready: loadState.status === "ready" && pdfState.status === "ready" && segments.length > 0,
    allowRestore: !jumpRequest && !syncOnlyOnSegmentClick && !selectedSegment,
    openUid: segmentOverlayOpen ? selectedSegment?.uid ?? null : null,
    canClose: () => {
      if (!hasUnsavedSegmentEditors(editorScopeKey)) return true;
      setConfirmSegmentCloseOpen(true);
      return false;
    },
    onSharedClose: () => closeSegmentOverlayNow(),
    restore: segment => {
      if (!selectSegment(segment)) return;
      setNoteMode("segment");
      setSegmentOverlayOpen(true);
    },
  });

  const [pendingRecord, setPendingRecord] = useState<{ entryId: string; segment: SourceSegment; origin: { x: number; y: number } } | null>(null);
  const clickOpensRecord = readerPreferences.segmentNoteOpenGesture === 'single' && !syncOnlyOnSegmentClick;
  // Reuse the same keyed panel on commit. Preview geometry immediately, persist only on confirmation.
  const pendingSegment = clickOpensRecord && pendingRecord?.entryId === entry.id ? pendingRecord.segment : null;
  const staged = pendingSegment && !recordMemory.panels.some(card =>
    logicalSegmentUid(card.segment) === logicalSegmentUid(pendingSegment)) ? pendingSegment : null;
  const recordAnchorUids = useMemo(() => staged ? [...recordMemory.panelUids, staged.uid] : recordMemory.panelUids,
    [recordMemory.panelUids, staged]);
  const visibleCards = staged
    ? [...recordMemory.panels, { segment: staged, active: false, closing: false }]
    : recordMemory.panels;
  // Keep a figure under the pointer until we know whether the user double-clicked.
  // Its provisional card can paint immediately, but only a committed card resizes the paper.
  const layoutCards = visibleCards.filter(card => !card.closing && !(card.segment === staged && isVisualSegment(card.segment)));
  const fitRecord = !bookMode && layoutCards.length > 0;
  const recordWidth = pdfRecordWidth(pdfViewportWidth);
  const repeatedReset = useClickBurst();
  const [cardReset, setCardReset] = useState(0);
  const sideFor = (segment: SourceSegment, spread: boolean) =>
    recordMemory.preference(segment.uid).side ??
      recordSideForSegment(segment, spread && (segment.page_idx % 2 === 1 || segment.page_idx + 1 < pageCount));
  // The book renderer already fits both columns to the available width.
  const effectivePageDisplayMode = pageCount === 1 ? 'single' : readerPreferences.pageDisplayMode;
  const recordSpace = fitRecord ? pdfRecordInset(recordWidth) * 2 : 0;
  const {
    handleCtrlWheelZoom, resetCardZoom,
    pageWidth,
    renderWidth,
    updateZoom,
    zoom,
    zoomSuppressRegions,
  } = usePdfReaderZoom({
    entryId: entry.id,
    onInteractionStart: () => setHoveredSegmentUid(null),
    viewportWidth: pdfViewportWidth,
    recordSpace,
    fitRecord,
    pageDisplayMode: effectivePageDisplayMode,
  });
  const {
    flashSegment,
    flashSegmentUid,
    restartSegmentHighlight,
    scrollToMountedOrPendingSegment,
  } = usePdfSegmentNavigation({
    entryId: entry.id,
    entryTitle: entry.title,
    layoutVersion: pageWidth,
    onActiveSegmentChange,
    pdfScrollRef,
  });

  const readingNavigation = useReadingNavigation();
  const rememberReadingPosition = readingNavigation?.remember;
  const beginUserNavigation = readingNavigation?.beginUserNavigation;
  const hasRetainedPosition = readingNavigation?.hasRetainedPosition;
  const isJumpHandled = readingNavigation?.isJumpHandled;
  const markJumpHandled = readingNavigation?.markJumpHandled;
  usePdfReadingNavigation(pdfScrollRef, segments, pdfState.status === 'ready', restartSegmentHighlight,
    { value: zoom, restore: value => updateZoom(() => value) });

  const rows = useMemo(() => {
    if (effectivePageDisplayMode === 'dual') {
      const result: PageSegments[][] = [];
      for (let i = 0; i < pages.length; i += 2) {
        result.push(pages.slice(i, i + 2));
      }
      return result;
    }
    return pages.map((p) => [p]);
  }, [pages, effectivePageDisplayMode]);

  const currentPageIdx = Math.min(
    Math.max(0, pageCount - 1),
    visiblePageIndexes[0] ?? 0,
  );
  const pdfTextSearch = usePdfTextSearch(
    pdfState.status === "ready" ? pdfState.document : null,
    currentPageIdx,
  );

  const goToPageNumber = useCallback(
    (pageNumber: number) => {
      beginUserNavigation?.();
      const requestedPageIdx = Math.min(pageCount - 1, Math.max(0, pageNumber - 1));
      const pageIdx = effectivePageDisplayMode === 'dual'
        ? Math.floor(requestedPageIdx / 2) * 2
        : requestedPageIdx;
      rememberReadingPosition?.();
      scrollToPage(pageIdx, pdfScrollRef.current);
    },
    [pageCount, pdfScrollRef, effectivePageDisplayMode, rememberReadingPosition, beginUserNavigation],
  );

  useEffect(() => {
    if (!pdfTextSearch.activeMatch) return;
    rememberReadingPosition?.();
    scrollToPage(pdfTextSearch.activeMatch.pageIdx, pdfScrollRef.current);
  }, [pdfScrollRef, pdfTextSearch.activeMatch, rememberReadingPosition]);

  const openOriginalPdf = useCallback(async () => {
    if (!pdfPath) return;
    try {
      await openPdfFile(pdfPath);
    } catch (caught) {
      notify({
        tone: "danger",
        title: "无法使用系统打开 PDF",
        description: caught instanceof Error ? caught.message : String(caught),
      });
    }
  }, [notify, pdfPath]);

  const revealOriginalPdf = useCallback(async () => {
    if (!pdfPath) return;
    try {
      await revealPdfFile(pdfPath);
    } catch (caught) {
      notify({
        tone: "danger",
        title: "无法显示 PDF 文件",
        description: caught instanceof Error ? caught.message : String(caught),
      });
    }
  }, [notify, pdfPath]);

  const savedReadingState = useReadingActivityTracker({
    enabled: pdfState.status === "ready",
    entryId: entry.id,
    mode: "pdf",
    pageCount,
    scrollRef: pdfScrollRef,
    visiblePageIndexes,
    workspaceRoot,
  });
  const resumeBookmarkRef = useRef<{ key: string; page: number | null } | null>(null);
  const bookmarkKey = `${workspaceRoot}:${entry.id}`;
  if (resumeBookmarkRef.current?.key !== bookmarkKey) resumeBookmarkRef.current = null;
  if (!resumeBookmarkRef.current && savedReadingState?.entry_id === entry.id) {
    resumeBookmarkRef.current = { key: bookmarkKey, page: savedReadingState.current_page_idx };
  }

  useEffect(() => {
    if (
      pdfState.status !== "ready" ||
      hasRetainedPosition ||
      !savedReadingState ||
      savedReadingState.current_page_idx === null ||
      jumpRequest
    ) {
      return;
    }
    const resumeKey = `${entry.id}:${savedReadingState.document_hash ?? "none"}`;
    if (resumedReadingStateKeyRef.current === resumeKey) {
      return;
    }
    let frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => {
        resumedReadingStateKeyRef.current = resumeKey;
        scrollToPage(savedReadingState.current_page_idx ?? 0, pdfScrollRef.current);
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [entry.id, hasRetainedPosition, jumpRequest, pdfScrollRef, pdfState.status, savedReadingState]);

  const parseStatus = entry.status;
  const parseMessage = entry.parseMessage;
  useEffect(() => {
    const currentToast = parseStatusToastRef.current;
    if (entry.status === "Parsed" || entry.status !== "Failed") {
      if (currentToast) {
        dismiss(currentToast.id);
        parseStatusToastRef.current = null;
      }
      return;
    }

    if (!entry.pdfFileName) {
      return;
    }

    const key = `${entry.id}:${parseStatus}:${parseMessage ?? ""}`;
    if (currentToast?.key === key) {
      return;
    }

    if (currentToast) {
      dismiss(currentToast.id);
    }

    const id = notify({
      durationMs: 8000,
      tone: 'danger',
      title: 'PDF 解析失败',
      description: parseMessage || '解析任务失败，请检查解析服务配置后重新提交。',
    });
    parseStatusToastRef.current = { id, key };

    return () => {
      if (parseStatusToastRef.current?.id === id) {
        dismiss(id);
        parseStatusToastRef.current = null;
      }
    };
  }, [
    dismiss,
    entry.id,
    entry.pdfFileName,
    entry.status,
    notify,
    parseMessage,
    parseStatus,
  ]);

  const activateSegment = (
    segment: SourceSegment,
    options: { mode?: "segment" | "annotation"; localOnly?: boolean; sentenceIndex?: number } = {},
  ) => {
    if (
      selectedSegment &&
      logicalSegmentUid(selectedSegment) !== logicalSegmentUid(segment) &&
      hasUnsavedSegmentEditors(editorScopeKey)
    ) {
      notify({
        tone: "default",
        title: "当前修改尚未保存",
        description: "请先保存或放弃当前片段的修改，再切换片段。",
      });
      return false;
    }
    if (!selectSegment(segment)) return false;
    setAnnotationFocusId(null);
    setNoteMode(options.mode ?? "segment");
    if (options.localOnly) restartSegmentHighlight(segment.uid);
    else flashSegment(segment, options.sentenceIndex);
    return true;
  };

  const closeSegmentOverlayNow = useCallback(() => {
    setSegmentOverlayOpen(false);
    setAnnotationFocusId(null);
  }, []);
  const closeSegmentOverlay = useCallback(() => {
    if (hasUnsavedSegmentEditors(editorScopeKey)) {
      setConfirmSegmentCloseOpen(true);
      return;
    }
    closeSegmentOverlayNow();
  }, [closeSegmentOverlayNow, editorScopeKey]);
  const discardAndCloseSegmentOverlay = useCallback(() => {
    discardSegmentEditorsBeforeClose(editorScopeKey);
    setConfirmSegmentCloseOpen(false);
    closeSegmentOverlayNow();
  }, [closeSegmentOverlayNow, editorScopeKey]);
  const saveAndCloseSegmentOverlay = useCallback(async () => {
    if (segmentCloseBusy) return;
    setSegmentCloseBusy(true);
    try {
      if (await saveSegmentEditorsBeforeClose(editorScopeKey)) {
        setConfirmSegmentCloseOpen(false);
        closeSegmentOverlayNow();
      }
    } finally {
      setSegmentCloseBusy(false);
    }
  }, [closeSegmentOverlayNow, editorScopeKey, segmentCloseBusy]);

  const previewRecord = useCallback((segment: SourceSegment, origin: { x: number; y: number }) => {
    if (hasUnsavedSegmentEditors(editorScopeKey)) return;
    const pending = { entryId: entry.id, segment, origin };
    setPendingRecord(pending);
    return () => setPendingRecord(current => current === pending ? null : current);
  }, [entry.id, editorScopeKey]);

  const toggleSegment = (segment: SourceSegment, sentenceIndex?: number) => {
    if (!clickOpensRecord && !syncOnlyOnSegmentClick) {
      readingNavigation?.linkTarget({ ...segmentTarget(segment), sentenceIndex });
      return;
    }
    const currentSegmentUid = selectedSegment
      ? logicalSegmentUid(selectedSegment)
      : null;
    const nextSegmentUid = logicalSegmentUid(segment);
    const existing = recordMemory.panels.find(card => !card.active && !card.closing && logicalSegmentUid(card.segment) === nextSegmentUid);
    if (existing && clickOpensRecord && readerPreferences.closeSegmentOverlayOnSameSegmentClick) {
      recordMemory.closeOther(existing.segment.uid);
      return;
    }

    if (
      !syncOnlyOnSegmentClick && readerPreferences.closeSegmentOverlayOnSameSegmentClick &&
      segmentOverlayOpen &&
      currentSegmentUid === nextSegmentUid
    ) {
      closeSegmentOverlay();
      return;
    }

    if (!activateSegment(segment, {
      mode: "segment",
      sentenceIndex,
    })) return;
    readingNavigation?.linkTarget({ ...segmentTarget(segment), sentenceIndex });
    if (clickOpensRecord) {
      setSegmentOverlayOpen(true);
    }
  };
  const guardedToggleSegment = useGuardedSegmentAction(toggleSegment);

  const openSegmentNotePane = (segment: SourceSegment, toggle = false) => {
    const open = toggle && recordMemory.panels.find(card => !card.closing &&
      logicalSegmentUid(card.segment) === logicalSegmentUid(segment));
    if (open) {
      if (open.active) closeSegmentOverlay();
      else recordMemory.closeOther(open.segment.uid);
      return;
    }
    const start = performance.now();
    if (!activateSegment(segment, { mode: "segment" })) return;
    requestAnimationFrame(() => metric('panel.note.frame', performance.now() - start));
    setSegmentOverlayOpen(true);
  };

  const openSegmentAnnotationPane = (segment: SourceSegment, annotationId?: string) => {
    const start = performance.now();
    if (!activateSegment(segment, { mode: "annotation" })) return;
    requestAnimationFrame(() => metric('panel.annotation.frame', performance.now() - start));
    setAnnotationFocusId(annotationId ?? null);
    setSegmentOverlayOpen(true);
  };

  const createTextSelectionAnnotation = useCallback(
    async (input: TextSelectionAnnotationInput) =>
      Boolean(await saveAnnotation(textSelectionAnnotationDraft(input, annotations))),
    [annotations, saveAnnotation],
  );
  const focusPdfAnnotation = useCallback(
    (annotation: Annotation, segment: SourceSegment) => {
      const pageIdx =
        annotation.text_selection?.page_idx ??
        annotation.segment_snapshot?.page_idx ??
        segment.page_idx;
      const rect =
        annotation.text_selection?.rects[0] ??
        annotation.segment_snapshot?.bbox ??
        segment.bbox;

      rememberReadingPosition?.();
      setAnnotationFocusId(annotation.annotation_id);
      restartSegmentHighlight(segment.uid);
      window.requestAnimationFrame(() => {
        if (!scrollToPdfRect(pageIdx, rect, pdfScrollRef.current)) {
          scrollToMountedOrPendingSegment(segment);
        }
      });
    },
    [pdfScrollRef, restartSegmentHighlight, scrollToMountedOrPendingSegment, rememberReadingPosition],
  );
  const translateSelectedText = useCallback(
    ({ segment, text }: { segment: SourceSegment; text: string }) =>
      translateTextSelection({
        context: segment.markdown ?? segment.text,
        entryId: entry.id,
        entryTitle: entry.title,
        root: workspaceRoot,
        text
      }),
    [entry.id, entry.title, workspaceRoot]
  );

  const insertSegmentImageIntoMarkdownNote = useCallback(
    async (segment: SourceSegment) => {
      const target = pairedMarkdownNoteTarget;
      if (!target) {
        notify({
          tone: "danger",
          title: "没有可插入的笔记",
          description: "请先打开或分屏一个 Markdown 笔记。",
        });
        return;
      }
      try {
        let markdownPath: string | null = null;
        if (workspaceRoot && pdfState.status === "ready") {
          const screenshot = await capturePdfSegmentScreenshot(
            pdfState.document,
            pageWidth,
            segment,
          );
          const imported = await saveNoteAssetBytes(
            workspaceRoot,
            target.entryId,
            target.noteId,
            "image/png",
            screenshot.dataBase64,
            `segment-${segment.uid}.png`,
          );
          markdownPath = imported.markdown_path;
        }
        if (!markdownPath && segment.asset_path) {
          const imported = await onImportMarkdownNoteSegmentAsset(
            target.entryId,
            target.noteId,
            entry.id,
            segment.uid,
          );
          markdownPath = imported.markdown_path;
        }
        if (!markdownPath) {
          throw new Error("当前片段没有可截图的 PDF 区域，也没有解析出的原始图片。");
        }
        onQueuePendingNoteImageInsertion(target.entryId, target.noteId, {
          alt: segment.text.trim().slice(0, 80) || segment.segment_type,
          id: `${segment.uid}:${Date.now()}`,
          markdownPath,
        });
      } catch (caught) {
        notify({
          tone: "danger",
          title: "片段图片插入失败",
          description: caught instanceof Error ? caught.message : String(caught),
        });
      }
    },
    [
      entry.id,
      notify,
      onImportMarkdownNoteSegmentAsset,
      onQueuePendingNoteImageInsertion,
      pageWidth,
      pairedMarkdownNoteTarget,
      pdfState,
      workspaceRoot,
    ],
  );

  const sourceLinkHint =
    pairedMarkdownNoteTarget || readingSession?.note
      ? undefined
      : readingSession ? '点击顶部“笔记”，打开可编辑的文档笔记后添加来源。'
      : "请用分屏打开笔记，再添加来源。";

  usePdfSourceJump({ entryId: entry.id, request: jumpRequest,
    ready: loadState.status === 'ready' && pdfState.status === 'ready', isHandled: isJumpHandled, markHandled: markJumpHandled,
    navigate: jumpRequest => {
    if (jumpRequest.kind === 'page') {
      rememberReadingPosition?.();
      scrollToPage(jumpRequest.pageIdx, pdfScrollRef.current);
      return true;
    }
    const segment = findSegmentByLogicalOrRealUid(
      navigableSegments,
      jumpRequest.segmentUid,
    );
    if (!segment) {
      rememberReadingPosition?.();
      scrollToPage(jumpRequest.pageIdx, pdfScrollRef.current);
      return true;
    }

    if (!activateSegment(segment, { localOnly: Boolean(jumpRequest.targetSurfaceKey) })) return false;
    if (jumpRequest.kind === "annotation") {
      const annotation = annotations.find(
        (candidate) => candidate.annotation_id === jumpRequest.annotationId,
      );
      setNoteMode("annotation");
      setAnnotationFocusId(jumpRequest.annotationId);
      onOpenAnnotationsSurface(logicalSegmentUid(segment));
      if (annotation) {
        focusPdfAnnotation(annotation, segment);
        return true;
      }
    }
    scrollToMountedOrPendingSegment(segment);
    return true;
  } });

  const saveSegmentNote = async () => {
    return Boolean(await saveNote());
  };

  const switchReaderPanelMode = (mode: "segment" | "annotation") => {
    setNoteMode(mode);
    setSegmentOverlayOpen(true);
  };

  const addSegmentToAssistantContext = (
    segment: SourceSegment,
    options?: AssistantContextAddOptions,
  ) => {
    onAddAssistantContext?.(
      readingAssistantContext(entry, segment, options),
      options,
    );
    restartSegmentHighlight(segment.uid);
  };

  const retryPdfParse = async () => {
    if (parseRetryBusy) {
      return;
    }
    setParseRetryBusy(true);
    try {
      await onRetryPdfParse(entry.id);
      notify({
        title: "已加入解析队列",
        description: "可在左侧条目库的解析队列中查看进度、调整等待顺序。",
      });
    } catch (caught) {
      notify({
        tone: "danger",
        title: "重新解析失败",
        description: caught instanceof Error ? caught.message : String(caught),
      });
    } finally {
      setParseRetryBusy(false);
    }
  };

  const startPdfParse = async () => {
    if (parseRetryBusy) return;
    setParseRetryBusy(true);
    try {
      await onStartPdfParse(entry.id);
      notify({ title: '已加入解析队列', description: '可在左侧条目库的解析队列中查看进度、调整等待顺序。' });
    } catch (caught) {
      notify({ tone: 'danger', title: '开始解析失败', description: caught instanceof Error ? caught.message : String(caught) });
    } finally {
      setParseRetryBusy(false);
    }
  };


  if (!entry.pdfFileName) {
    return (
      <ReaderMessage title="无 PDF" description="这个条目还没有导入 PDF。" />
    );
  }

  if (loadState.status === "loading" || loadState.status === "idle") {
    return (
      <ReaderLoading />
    );
  }

  if (loadState.status === "error") {
    return (
      <ReaderMessage
        title="无法打开 PDF"
        description={loadState.error}
        tone="danger"
        action={
          <Button size="sm" type="button" variant="outline" onClick={retryPdfReaderData}>
            重新加载
          </Button>
        }
      />
    );
  }

  const segmentPanel = visibleCards.map(({ segment, active, closing }) => {
    const activate = () => {
      if (active) return true;
      if (!activateSegment(segment, { localOnly: true })) return false;
      setSegmentOverlayOpen(true);
      return true;
    };
    const side = sideFor(segment, effectivePageDisplayMode === 'dual');
    const move = (next: 'left' | 'right' | null) => recordMemory.moveOther(segment.uid, next);
    return <FloatingSegmentPanel key={segment.uid} closing={closing}
      previewOrigin={segment === staged ? pendingRecord?.origin : undefined}
      onClose={active ? closeSegmentOverlay : () => recordMemory.closeOther(segment.uid)} open
      resetVersion={cardReset} compact={!bookMode} preferredSide={side} compactWidth={recordWidth}
      onSideChange={bookMode ? undefined : move} onResetSide={() => move(null)}
      storageKey="neuink.reader.segmentPanel.pdf" layoutVersion={pageWidth}
      label="片段记录" sourceSegmentUid={segment.uid}>
      <BlockNotePanel
        initialView={recordMemory.preference(segment.uid).view}
        onViewChange={active ? recordMemory.changeView : view => recordMemory.changeOtherView(segment.uid, view)}
        onActivate={activate}
        textScale={fitRecord ? 1 : zoom}
        onDiscardNote={discardNote}
        annotations={annotationsBySegmentUid.get(logicalSegmentUid(segment))
          ?? annotationsBySegmentUid.get(segment.uid) ?? []}
        onOpenAnnotation={id => {
          if (!activate()) return;
          setAnnotationFocusId(id ?? null);
          setNoteMode("annotation");
        }}
        busy={active && noteBusy}
        dirty={active && noteDirty}
        noteText={active ? noteText : notesBySegmentUid.get(logicalSegmentUid(segment))?.text ?? ""}
        segment={segment}
        sourceEntryId={entry.id}
        translatedText={
          translationBySegmentUid.get(segment.uid)?.translated_text
          ?? translationBySegmentUid.get(logicalSegmentUid(segment))?.translated_text
          ?? null
        }
        workspaceRoot={workspaceRoot}
        onNoteTextChange={updateNoteText}
        onSave={saveSegmentNote}
      />
      {active && noteMode === "annotation" && (
        <SegmentAnnotationEditor
          compact dialogMode
          annotations={annotations}
          busy={annotationBusy}
          draftScopeKey={editorScopeKey}
          pdfDocument={pdfState.status === "ready" ? pdfState.document : null}
          selectedAnnotationId={annotationFocusId}
          showModeSwitch={false}
          showCloseButton={false}
          relatedSegmentUids={navigableSegments
            .filter(
              (item) =>
                logicalSegmentUid(item) === logicalSegmentUid(segment),
            )
            .map((segment) => segment.uid)}
          segments={navigableSegments}
          segment={segment}
          sourceEntryId={entry.id}
          workspaceRoot={workspaceRoot}
          onClose={() => {
            setAnnotationFocusId(null);
            setNoteMode("segment");
          }}
          onDelete={scheduleAnnotationDelete}
          onModeChange={switchReaderPanelMode}
          onSave={saveAnnotation}
          onSelectAnnotation={(annotation) =>
            focusPdfAnnotation(annotation, segment)
          }
        />
      )}
    </FloatingSegmentPanel>;
  });

  return (
    <AnnotationDeleteContext.Provider value={annotationBusy ? null : scheduleAnnotationDelete}>
    <PaperReferencesProvider segments={segments} entryId={entry.id} workspaceRoot={workspaceRoot} pdfDocument={pdfState.status === "ready" ? pdfState.document : null} hoverEnabled={readerPreferences.paperReferenceHoverEnabled && !readingSession?.resizing}>
    <ReaderSurfaceFrame className="pdf-reader-surface bg-muted/30" toolbar={
      <ReaderToolbar
        workspaceRoot={workspaceRoot}
        titleCheckReloadKey={reloadKey}
        onRefreshEntries={onRefreshEntries}
        paperSegments={segments}
        navigation={<ReadingNavigationControls segments={segments} entryId={entry.id} workspaceRoot={workspaceRoot} />}
        currentPage={currentPageIdx + 1}
        effectivePageDisplayMode={effectivePageDisplayMode}
        entry={entry}
        pageCount={pageCount}
        segmentCount={segments.length}
        recommendedTags={recommendedTags}
        selectedRecommendedTagPaths={[...selectedSuggestedTagPaths]}
        tagSuggestionBusy={tagSuggestionBusy}
        tagSuggestionError={tagSuggestionError}
        tagSuggestionDisabledReason={tagSuggestionDisabledReason}
        tagSuggestionGeneratedAt={tagSuggestionGeneratedAt}
        tagSuggestionPhase={tagSuggestionPhase}
        showTagSuggestionsInReader={showTagSuggestionsInReader}
        onGenerateRecommendedTags={() => void generateRecommendedTags()}
        tagSuggestionsOpen={tagSuggestionsOpen}
        translation={translation}
        translationBusy={translationBusy}
        translationMessage={translationMessage}
        zoom={zoom}
        readerPreferences={readerPreferences}
        searchActiveMatchNumber={pdfTextSearch.activeMatchIndex + 1}
        searchMatchCount={pdfTextSearch.matches.length}
        searchQuery={pdfTextSearch.query}
        searchStatus={pdfTextSearch.status}
        onCurrentPageChange={goToPageNumber}
        onExportTranslation={() => void exportTranslation()}
        onExportPaper={() => setPaperExportOpen(true)}
        onApplyRecommendedTags={applyRecommendedTags}
        onDismissRecommendedTags={dismissTagSuggestions}
        onRecommendedTagToggle={toggleRecommendedTag}
        onPauseTranslation={() => void pauseTranslation()}
        onCancelTranslation={() => void cancelTranslation()}
        onResumeTranslation={() => void resumeTranslation()}
        translationStopPending={translationStopPending}
        onOpenTranslationTask={() => setTranslationTaskOpen(true)}
        onOpenPdf={pdfPath ? () => void openOriginalPdf() : undefined}
        onReaderPreferencesChange={onReaderPreferencesChange}
        onRetryPdfParse={() => void retryPdfParse()}
        onRevealPdf={pdfPath ? () => void revealOriginalPdf() : undefined}
        onSearchNext={() => { beginUserNavigation?.(); pdfTextSearch.nextMatch(); }}
        onSearchPrevious={() => { beginUserNavigation?.(); pdfTextSearch.previousMatch(); }}
        onSearchQueryChange={(query) => { beginUserNavigation?.(); pdfTextSearch.setQuery(query); }}
        onStartPdfParse={() => void startPdfParse()}
        reparseBusy={parseRetryBusy}
        onTagSuggestionsOpenChange={setTagSuggestionsOpen}
        onZoomIn={() => { beginUserNavigation?.(); updateZoom((currentZoom) => currentZoom + PDF_ZOOM_STEP); }}
        onZoomOut={() => { beginUserNavigation?.(); updateZoom((currentZoom) => currentZoom - PDF_ZOOM_STEP); }}
        onResetCards={fitRecord ? () => {
          if (repeatedReset(entry.id)) return;
          for (const { segment } of layoutCards) recordMemory.moveOther(segment.uid, null);
          resetCardZoom();
          setCardReset(value => value + 1);
        } : undefined}
        onZoomReset={() => { beginUserNavigation?.(); updateZoom(() => 1); }}
        onCenterPage={() => {
          const viewport = pdfScrollRef.current;
          if (!viewport) return;
          beginUserNavigation?.();
          viewport.scrollLeft = Math.max(0, (viewport.scrollWidth - viewport.clientWidth) / 2);
        }}
      />
    }>
      <PaperExportDialog
        entryId={entry.id}
        entryTitle={entry.title}
        workspaceRoot={workspaceRoot}
        open={paperExportOpen}
        onOpenChange={setPaperExportOpen}
        onCreateTranslationNote={!translationBusy && translation ? exportTranslation : undefined}
      />
      <TranslationTaskDialog
        stopPending={translationStopPending}
        onPause={translationBusy ? () => void pauseTranslation() : undefined}
        onCancel={translationBusy || translationPaused ? () => void cancelTranslation() : undefined}
        onResume={translationPaused ? () => void resumeTranslation() : undefined}
        exportContext={{ entryId: entry.id, entryTitle: entry.title, workspaceRoot }}
        busy={translationBusy || translatingSegmentUid !== null}
        detail={translationDetail}
        message={translationMessage}
        open={translationTaskOpen}
        progress={translationJobProgress}
        segments={segments}
        translation={translation}
        onOpenChange={setTranslationTaskOpen}
        onTranslate={async (selected, mode) => {
          await startTranslation("resume", {
            force: mode === "force",
            segmentUids: selected.map((segment) => segment.uid),
          });
        }}
      />


      <UnsavedSegmentChangesDialog
        busy={segmentCloseBusy}
        open={confirmSegmentCloseOpen}
        onCancel={() => setConfirmSegmentCloseOpen(false)}
        onDiscard={discardAndCloseSegmentOverlay}
        onSave={() => void saveAndCloseSegmentOverlay()}
      />

      <div
        data-reader-body
        className="relative isolate grid h-full min-h-0 min-w-0 overflow-hidden"
        style={{
          gridTemplateColumns: "minmax(0, 1fr)",
          gridTemplateRows: "minmax(0, 1fr)",
        }}
      >
        <SegmentRailLayout
          overlay={bookMode ? segmentPanel : undefined}
          rail={
            <SegmentRail
              onOpenNote={segment => { scrollToMountedOrPendingSegment(segment); openSegmentNotePane(segment); }}
              onOpenAnnotation={(segment, id) => { scrollToMountedOrPendingSegment(segment); openSegmentAnnotationPane(segment, id); }}
              flashSegmentUid={flashSegmentUid}
              activeSegmentUid={activeScrollSegmentUid}
              annotationsBySegmentUid={annotationsBySegmentUid}
              notesBySegmentUid={notesBySegmentUid}
              pages={pages}
              selectedSegmentUid={
                selectedSegment ? logicalSegmentUid(selectedSegment) : null
              }
              onJumpToSegment={(segmentUid) => {
                beginUserNavigation?.();
                const segment = findSegmentByLogicalOrRealUid(
                  segments,
                  segmentUid,
                );

                if (segment) {
                  scrollToMountedOrPendingSegment(segment);
                  return;
                }

                rememberReadingPosition?.();
                scrollToSegment(segmentUid, pdfScrollRef.current);
              }}
            />
          }
        >

          <PdfReaderDocumentPane
            noteOverlay={!bookMode ? segmentPanel : undefined}
            recordAnchorUids={bookMode ? undefined : recordAnchorUids}
            cardReset={cardReset} recordWidth={fitRecord ? recordWidth : 0}
            openedPanelSegmentUid={segmentOverlayOpen && selectedSegment ? logicalSegmentUid(selectedSegment) : undefined}
            openedPanel={segmentOverlayOpen ? (noteMode === "annotation" ? "annotation" : "segment") : undefined}
            activeAnnotationId={annotationFocusId}
            activeSearchPageIdx={pdfTextSearch.activeMatch?.pageIdx ?? null}
            autoTranslateTextSelection={readerPreferences.autoTranslateTextSelection}
            entry={entry}
            flashSegmentUid={flashSegmentUid}
            hoveredSegmentUid={hoveredSegmentUid}
            annotationsBySegmentUid={annotationsBySegmentUid}
            notesBySegmentUid={notesBySegmentUid}
            rows={rows}
            searchMatchCountsByPage={pdfTextSearch.matchCountsByPage}
            searchQuery={pdfTextSearch.query}
            pageWidth={pageWidth}
            renderWidth={renderWidth}
            bookMode={bookMode}
            zoom={zoom}
            resumePageIdx={resumeBookmarkRef.current?.page}
            leftInset={PDF_RAIL_WIDTH}
            hoverPreviewEnabled={readerPreferences.hoverPreviewEnabled && !readingSession?.resizing}
            hoverPreviewFontSize={readerPreferences.pdfHoverPreviewFontSize}
            hoverPreviewSize={readerPreferences.pdfHoverPreviewSize}
            hoverPreviewShowRegion={readerPreferences.hoverPreviewShowRegion}
            hoverRegionOnly={canHighlightPdfRegion(readerPreferences) && readerPreferences.hoverPreviewShowRegion &&
              !readerPreferences.hoverPreviewEnabled && !readingSession?.resizing}
            hoverPreviewShowOriginal={readerPreferences.hoverPreviewShowOriginal}
            hoverPreviewShowNote={readerPreferences.hoverPreviewShowNote}
            hoverPreviewShowAnnotation={readerPreferences.hoverPreviewShowAnnotation}
            inlineAnnotationHoverEnabled={readerPreferences.inlineAnnotationHoverEnabled}
            hoverPreviewShowTranslation={readerPreferences.hoverPreviewShowTranslation}
            sentenceHoverShowOriginal={readerPreferences.pdfSentenceHoverShowOriginal}
            sentenceHoverShowTranslation={readerPreferences.pdfSentenceHoverShowTranslation}
            pdfScrollRef={pdfScrollRef}
            pdfState={pdfState}
            pdfAvailable={Boolean(pdfPath)}
            pdfBytesState={pdfBytesState}
            bindPdfScrollElement={bindPdfScrollElement}
            showRegions={readerPreferences.showRegions}
            sourceLinkHint={sourceLinkHint}
            sourceBacklinksBySegmentUid={sourceBacklinksBySegmentUid}
            suppressRegions={zoomSuppressRegions || Boolean(readingSession?.resizing)}
            translationBySegmentUid={translationBySegmentUid}
            translationStatus={translation?.status ?? null}
            translationMode={translationMode}
            translationVisible={translationVisible}
            workspaceRoot={workspaceRoot}
            onCtrlWheelZoom={handleCtrlWheelZoom}
            onOpenPdf={pdfPath ? () => void openOriginalPdf() : undefined}
            onRevealPdf={pdfPath ? () => void revealOriginalPdf() : undefined}
            onOpenSegmentAnnotation={openSegmentAnnotationPane}
            onOpenSegmentNote={openSegmentNotePane}
            onOpenSegmentWorkspace={(segment) =>
              onOpenSegmentNotesSurface(logicalSegmentUid(segment), "note")
            }
            onOpenSourceBacklink={onOpenSourceBacklink}
            onCopyContent={copyContent}
            onCopySourceLink={copySourceLink}
            onInsertSegmentImage={
              !readingSession && pairedMarkdownNoteTarget ? insertSegmentImageIntoMarkdownNote : undefined
            }
            onTranslateSegment={!translationBusy ? translateSingleSegment : undefined}
            onAddSourceLink={readingSession ? (readingSession.note ? createSourceLinkForMarkdownNote : undefined) : pairedMarkdownNoteTarget ? createSourceLinkForMarkdownNote : undefined}
            onAddAssistantContext={addSegmentToAssistantContext}
            // Open records stay visible while selecting text or clicking paper/viewport whitespace.
            // The panel close button remains the explicit, draft-guarded dismissal route.
            onCloseSegmentOverlay={() => {}}
            onCreateTextSelectionAnnotation={createTextSelectionAnnotation}
            onExtractCard={onExtractCard}
            onTranslateTextSelection={translateSelectedText}
            onPreviewRecord={previewRecord}
            onToggleSegment={guardedToggleSegment}
            clickOpensRecord={clickOpensRecord}
            sentenceLinkEnabled={sentenceLinkEnabled}
            sentenceHoverEnabled={readerPreferences.hoverPreviewEnabled && readerPreferences.pdfSentenceHoverEnabled && ((readerPreferences.hoverPreviewShowOriginal && readerPreferences.pdfSentenceHoverShowOriginal) || (readerPreferences.hoverPreviewShowTranslation && readerPreferences.pdfSentenceHoverShowTranslation)) && !readingSession?.resizing}
            onVisiblePageIndexesChange={setVisiblePageIndexes}
            altClickOpensNote={
              readerPreferences.segmentNoteOpenGesture === 'modifier' && !syncOnlyOnSegmentClick
            }
          />
        </SegmentRailLayout>
      </div>

    </ReaderSurfaceFrame>
    </PaperReferencesProvider>
    </AnnotationDeleteContext.Provider>
  );
}

async function capturePdfSegmentScreenshot(
  pdfDocument: PDFDocumentProxy,
  pageWidth: number,
  segment: SourceSegment,
) {
  if (!segment.bbox) {
    throw new Error("当前片段没有可截图的 PDF 区域。");
  }

  const page = await pdfDocument.getPage(segment.page_idx + 1);
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = pageWidth / baseViewport.width;
  const viewport = page.getViewport({ scale });
  const outputScale = window.devicePixelRatio || 1;
  const fullCanvas = document.createElement("canvas");
  const fullContext = fullCanvas.getContext("2d");
  if (!fullContext) {
    throw new Error("无法创建 PDF 截图画布。");
  }

  fullCanvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
  fullCanvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
  const renderTask = page.render({
    canvas: fullCanvas,
    canvasContext: fullContext,
    viewport,
    transform:
      outputScale === 1
        ? undefined
        : [outputScale, 0, 0, outputScale, 0, 0],
  });
  await renderTask.promise;

  const [x0, y0, x1, y1] = segment.bbox;
  const sx0 = clampCanvasCoordinate((x0 / 1000) * fullCanvas.width, fullCanvas.width);
  const sy0 = clampCanvasCoordinate((y0 / 1000) * fullCanvas.height, fullCanvas.height);
  const sx1 = clampCanvasCoordinate((x1 / 1000) * fullCanvas.width, fullCanvas.width);
  const sy1 = clampCanvasCoordinate((y1 / 1000) * fullCanvas.height, fullCanvas.height);
  const sx = Math.min(sx0, sx1);
  const sy = Math.min(sy0, sy1);
  const sw = Math.max(1, Math.abs(sx1 - sx0));
  const sh = Math.max(1, Math.abs(sy1 - sy0));
  const cropCanvas = document.createElement("canvas");
  const cropContext = cropCanvas.getContext("2d");
  if (!cropContext) {
    throw new Error("无法创建片段截图画布。");
  }

  cropCanvas.width = sw;
  cropCanvas.height = sh;
  cropContext.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  const dataUrl = cropCanvas.toDataURL("image/png");
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex < 0) {
    throw new Error("片段截图编码失败。");
  }
  return { dataBase64: dataUrl.slice(commaIndex + 1) };
}

function clampCanvasCoordinate(value: number, max: number) {
  return Math.min(Math.max(0, Math.round(value)), max);
}

export function MineruPdfReader(props: ComponentProps<typeof MineruPdfReaderBody>) {
  const key = JSON.stringify(['pdf', props.workspaceRoot ? workspaceStorageIdentity(props.workspaceRoot) : null, props.entry.id, props.entry.pdfFileName]);
  return <ReadingNavigationScope key={key} retentionKey={key}>
    <ReadingSelectionToolbarProvider>
      <ExperimentPanelProvider><RecordSentenceProvider><MineruPdfReaderBody {...props} /></RecordSentenceProvider></ExperimentPanelProvider>
    </ReadingSelectionToolbarProvider>
  </ReadingNavigationScope>;
}

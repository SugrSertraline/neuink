import { ReaderLoading } from './pdf-reader/ReaderLoading';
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
import type { ReaderPreferences } from "@/shared/lib/readerPreferences";
import type {
  Annotation,
  AnnotationId,
  AnnotationImportance,
  AnnotationTextSelection,
  NoteDocument,
  SegmentBlockNote,
  SourceLink,
  SourceSegment,
} from "@/shared/types/domain";
import type {
  AssistantContextAddOptions,
  AssistantActiveSegment,
  AssistantContextInput,
} from "@/shared/types/assistant";
import type { SourceLinkOpenTarget } from "../../notes/editor/SourceLinkNode";

import type { LibraryEntry } from "../../library/components/LibrarySidebar";
import { SegmentAnnotationEditor } from "../../annotations/components/SegmentAnnotationEditor";
import type {
  MarkdownNoteTarget,
  PdfJumpRequest,
  SidePaneState,
  SourceBacklink,
  SourceBacklinksBySegmentUid,
} from "../types";
import { GlobalMarkdownNotePane } from "./pdf-reader/GlobalMarkdownNotePane";
import { FloatingSegmentPanel } from "./pdf-reader/FloatingSegmentPanel";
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
  pdfRecordInset,
  PDF_ZOOM_STEP,
} from "./pdf-reader/readerConstants";
import type { PageSegments } from "./pdf-reader/types";
import {
  groupSegmentsByPage,
  hasNoteText,
  inferPageCount,
  logicalSegmentUid,
  recordSideForSegment,
  scrollToPage,
  scrollToPdfRect,
  scrollToSegment,
} from "./pdf-reader/readerUtils";
import { usePdfBytes } from "./pdf-reader/usePdfBytes";
import { usePdfDocument } from "./pdf-reader/usePdfDocument";
import { usePdfReaderData } from "./pdf-reader/usePdfReaderData";
import { usePdfReaderZoom } from "./pdf-reader/usePdfReaderZoom";
import { useReadingActivityTracker } from "./pdf-reader/useReadingActivityTracker";
import { usePdfAnnotationActions } from "./pdf-reader/usePdfAnnotationActions";
import { usePdfSegmentNavigation } from "./pdf-reader/usePdfSegmentNavigation";
import { usePdfSourceJump } from './pdf-reader/usePdfSourceJump';
import { usePdfSourceLinkActions } from "./pdf-reader/usePdfSourceLinkActions";
import { usePdfTextSearch } from "./pdf-reader/usePdfTextSearch";
import { usePdfTranslationController } from "./pdf-reader/usePdfTranslationController";
import { usePdfViewportMetrics } from "./pdf-reader/usePdfViewportMetrics";
import { useEntryTagSuggestions } from "./pdf-reader/useEntryTagSuggestions";
import {
  NOTE_PANE_MAX_WIDTH,
  NOTE_PANE_MIN_WIDTH,
  useResizableNotePane,
} from "./pdf-reader/useResizableNotePane";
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
  markdownNoteRefreshById: Record<string, number>;
  jumpRequest: PdfJumpRequest | null;
  recordReloadKey: number;
  reloadKey: number;
  pairedMarkdownNoteTarget: MarkdownNoteTarget | null;
  sharedSegmentNoteDrafts: Record<string, string>;
  pendingSourceLinkInsertion: {
    entryId: string;
    noteId: string;
    link: SourceLink;
  } | null;
  pendingNoteImageInsertion: {
    alt?: string | null;
    entryId: string;
    id: string;
    markdownPath: string;
    noteId: string;
  } | null;
  sourceBacklinksBySegmentUid: SourceBacklinksBySegmentUid;
  sidePane: SidePaneState;
  sidePaneEntry: LibraryEntry | null;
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
  onReadMarkdownNote: (
    entryId: string,
    noteId: string,
  ) => Promise<NoteDocument>;
  onReadPdfReader: (entryId: string) => Promise<PdfReaderResponse>;
  onRefreshEntries?: () => Promise<void>;
  onRetryPdfParse: (entryId: string) => Promise<void> | void;
  onStartPdfParse: (entryId: string) => Promise<void> | void;
  onCloseSidePane: () => void;
  onOpenSourceLink: (target: SourceLinkOpenTarget) => void;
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
  onConsumePendingSourceLinkInsertion: (
    entryId: string,
    noteId: string,
    linkId: string,
  ) => void;
  onConsumePendingNoteImageInsertion: (
    entryId: string,
    noteId: string,
    imageId: string,
  ) => void;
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
  onToggleSidePanePinned: () => void;
  onSaveMarkdownNote: (
    entryId: string,
    noteId: string,
    title: string,
    markdown: string,
    links?: SourceLink[] | null,
    expectedRevision?: string | null,
  ) => Promise<NoteDocument>;
};

function MineruPdfReaderBody({
  entry,
  editorScopeKey,
  workspaceRoot,
  markdownNoteRefreshById,
  jumpRequest: externalJumpRequest,
  recordReloadKey,
  reloadKey,
  pairedMarkdownNoteTarget,
  sharedSegmentNoteDrafts,
  pendingSourceLinkInsertion,
  pendingNoteImageInsertion,
  sourceBacklinksBySegmentUid,
  sidePane,
  sidePaneEntry,
  readerPreferences,
  onReaderPreferencesChange,
  onApplyEntryTagPaths,
  onCreateMarkdownSourceLink,
  onImportMarkdownNoteSegmentAsset,
  onReadMarkdownNote,
  onReadPdfReader,
  onRefreshEntries,
  onRetryPdfParse,
  onStartPdfParse,
  onCloseSidePane,
  onOpenSourceLink,
  onOpenSourceBacklink,
  onOpenSegmentNotesSurface,
  onOpenAnnotationsSurface,
  onAddAssistantContext,
  onActiveSegmentChange,
  sentenceLinkEnabled = false,
  syncOnlyOnSegmentClick = false,
  onConsumePendingSourceLinkInsertion,
  onConsumePendingNoteImageInsertion,
  onDeleteAnnotation,
  onExportTranslationNote,
  onQueuePendingSourceLinkInsertion,
  onQueuePendingNoteImageInsertion,
  onToggleSidePanePinned,
  onSaveSegmentNote,
  onSharedSegmentNoteDraftChange,
  onSaveAnnotation,
  onSaveMarkdownNote,
}: MineruPdfReaderProps) {
  const { dismiss, notify } = useToast();
  const {
    annotations,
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
  const [notePaneOpen, setNotePaneOpen] = useState(false);
  const [paperExportOpen, setPaperExportOpen] = useState(false);
  const [segmentOverlayOpen, setSegmentOverlayOpen] = useState(false);
  const [confirmSegmentCloseOpen, setConfirmSegmentCloseOpen] = useState(false);
  const [segmentCloseBusy, setSegmentCloseBusy] = useState(false);
  const {
    previewWidth: notePaneResizePreviewWidth,
    resizeWithKeyboard: resizeNotePaneWithKeyboard,
    startResize: startNotePaneResize,
    width: notePaneWidth,
  } = useResizableNotePane();
  const [noteMode, setNoteMode] = useState<"segment" | "annotation" | "global">(
    "segment",
  );
  const [parseRetryBusy, setParseRetryBusy] = useState(false);
  const [visiblePageIndexes, setVisiblePageIndexes] = useState<number[]>([]);
  const parseStatusToastRef = useRef<{ key: string; id: string } | null>(null);
  const resumedReadingStateKeyRef = useRef<string | null>(null);

  const {
    busy: annotationBusy,
    focusId: annotationFocusId,
    save: saveAnnotation,
    scheduleDelete: scheduleAnnotationDelete,
    setFocusId: setAnnotationFocusId,
  } = usePdfAnnotationActions({
    annotations,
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
  const sidePaneNoteTarget =
    sidePane.target?.kind === "markdown-note" ? sidePane.target : null;
  const globalNote = useMemo(() => {
    if (!sidePaneNoteTarget || !sidePaneEntry) {
      return null;
    }

    return (
      sidePaneEntry.contents.find(
        (content) =>
          content.kind === "note" && content.note_id === sidePaneNoteTarget.noteId,
      ) ?? null
    );
  }, [sidePaneEntry, sidePaneNoteTarget]);
  const sidePaneMarkdownNoteTarget = useMemo<MarkdownNoteTarget | null>(() => {
    if (!sidePaneNoteTarget || !globalNote) {
      return null;
    }

    return {
      entryId: sidePaneNoteTarget.entryId,
      entryTitle: sidePaneEntry?.title ?? entry.title,
      noteId: sidePaneNoteTarget.noteId,
      noteTitle: globalNote.title,
    };
  }, [entry.title, globalNote, sidePaneEntry?.title, sidePaneNoteTarget]);
  const activeMarkdownNoteTarget =
    pairedMarkdownNoteTarget ?? sidePaneMarkdownNoteTarget;
  const {
    clipboard: sourceClipboard,
    copy: copySourceLink,
    copyContent,
    createFromSegment: createSourceLinkForMarkdownNote,
    insertCopied: insertCopiedSourceLink,
  } = usePdfSourceLinkActions({
    activeTarget: activeMarkdownNoteTarget,
    entryId: entry.id,
    entryTitle: entry.title,
    onCreateMarkdownSourceLink,
    onEnsureNotePaneOpen: () => {
      if (!pairedMarkdownNoteTarget) {
        setNotePaneOpen(true);
        setNoteMode("global");
        setSegmentOverlayOpen(false);
      }
    },
    onQueuePendingSourceLinkInsertion,
  });
  // A workspace-paired note is the visible citation target. Keeping the older
  // embedded note pane open at the same time creates a third pane and makes the
  // insertion target ambiguous.
  const globalNotePaneOpen = notePaneOpen && Boolean(globalNote) && !pairedMarkdownNoteTarget && !readingSession;
  const pendingSourceLinkForGlobalNote =
    globalNote &&
    sidePaneNoteTarget &&
    pendingSourceLinkInsertion?.entryId === sidePaneNoteTarget.entryId &&
    pendingSourceLinkInsertion.noteId === sidePaneNoteTarget.noteId
      ? pendingSourceLinkInsertion.link
      : null;
  const pendingNoteImageForGlobalNote =
    globalNote &&
    sidePaneNoteTarget &&
    pendingNoteImageInsertion?.entryId === sidePaneNoteTarget.entryId &&
    pendingNoteImageInsertion.noteId === sidePaneNoteTarget.noteId
      ? pendingNoteImageInsertion
      : null;
  const segmentOverlayVisible = segmentOverlayOpen && noteMode !== "global";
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
    usePdfViewportMetrics({
      notePaneOpen: globalNotePaneOpen,
      segments,
    });
  const [manualRecordSide, setRecordSide] = useState<'left' | 'right' | null>(null);
  const fitRecord = !bookMode && segmentOverlayVisible && Boolean(selectedSegment);
  const recordWidth = Math.min(280, Math.max(260, Math.floor((pdfViewportWidth - PDF_RAIL_WIDTH) * 0.36)));
  // Extremely narrow split panes can pan instead of collapsing the paper to one pixel.
  const paperViewport = fitRecord ? Math.max(300, pdfViewportWidth - pdfRecordInset(recordWidth)) : pdfViewportWidth;
  const effectivePageDisplayMode = (bookMode || fitRecord) && paperViewport < 860
    ? 'single' : readerPreferences.pageDisplayMode;
  const {
    handleCtrlWheelZoom,
    pageWidth,
    updateZoom,
    zoom,
    zoomSuppressRegions,
  } = usePdfReaderZoom({
    entryId: entry.id,
    onInteractionStart: () => setHoveredSegmentUid(null),
    viewportWidth: paperViewport,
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
  const pageCount =
    pdfState.status === "ready"
      ? pdfState.document.numPages
      : inferPageCount(segments);

  const pairedPage = effectivePageDisplayMode === 'dual' && !!selectedSegment &&
    (selectedSegment.page_idx % 2 === 1 || selectedSegment.page_idx + 1 < pageCount);
  const recordSide = manualRecordSide ?? recordSideForSegment(selectedSegment, pairedPage);

  const pages = useMemo(
    () => groupSegmentsByPage(segments, pageCount),
    [pageCount, segments],
  );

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

    const isFailed = true;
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

  useEffect(() => {
    if (sidePaneNoteTarget && globalNote) {
      setNotePaneOpen(true);
      setNoteMode("global");
      setSegmentOverlayOpen(false);
    }
  }, [globalNote, sidePane.requestKey, sidePaneNoteTarget]);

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
    if (!segmentOverlayVisible || selectedSegment?.uid !== segment.uid) setRecordSide(null);
    setAnnotationFocusId(null);
    setNoteMode(options.mode ?? "segment");
    if (options.localOnly) restartSegmentHighlight(segment.uid);
    else flashSegment(segment, options.sentenceIndex);
    return true;
  };

  const closeSegmentOverlayNow = useCallback(() => {
    setSegmentOverlayOpen(false);
    setRecordSide(null);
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

  const toggleSegment = (segment: SourceSegment, sentenceIndex?: number) => {
    const currentSegmentUid = selectedSegment
      ? logicalSegmentUid(selectedSegment)
      : null;
    const nextSegmentUid = logicalSegmentUid(segment);

    if (
      !syncOnlyOnSegmentClick && readerPreferences.closeSegmentOverlayOnSameSegmentClick &&
      segmentOverlayOpen &&
      currentSegmentUid === nextSegmentUid
    ) {
      closeSegmentOverlay();
      return;
    }

    if (!activateSegment(segment, {
      mode: noteMode === "annotation" ? "annotation" : "segment",
      sentenceIndex,
    })) return;
    readingNavigation?.linkTarget({ ...segmentTarget(segment), sentenceIndex });
    if (readerPreferences.segmentNoteOpenGesture === 'single' && !syncOnlyOnSegmentClick) {
      setSegmentOverlayOpen(true);
    }
  };
  const guardedToggleSegment = useGuardedSegmentAction(toggleSegment);

  const openSegmentNotePane = (segment: SourceSegment) => {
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
      const target = activeMarkdownNoteTarget;
      if (!target) {
        notify({
          tone: "danger",
          title: "没有可插入的笔记",
          description: "请先打开或分屏一个 Markdown 笔记。",
        });
        return;
      }
      try {
        if (!pairedMarkdownNoteTarget) {
          setNotePaneOpen(true);
          setNoteMode("global");
          setSegmentOverlayOpen(false);
        }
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
      activeMarkdownNoteTarget,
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
    activeMarkdownNoteTarget || readingSession?.note
      ? undefined
      : readingSession ? '点击顶部“笔记”，打开可编辑的文档笔记后添加来源。'
      : globalNote
        ? "要添加到笔记，请在左侧用分屏按钮打开笔记。"
        : "要添加到笔记，请先在左侧新建笔记，并用分屏按钮打开。";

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

  const switchReaderPanelMode = useCallback(
    (mode: "segment" | "annotation" | "global") => {
      setNoteMode(mode);
      if (mode === "global") {
        setSegmentOverlayOpen(false);
        if (globalNote) {
          setNotePaneOpen(true);
        }
        return;
      }
      setSegmentOverlayOpen(true);
    },
    [globalNote],
  );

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

  const recordContent = selectedSegment ? (
    <>
      <BlockNotePanel
        textScale={zoom}
        onDiscardNote={discardNote}
        annotations={annotationsBySegmentUid.get(logicalSegmentUid(selectedSegment))
          ?? annotationsBySegmentUid.get(selectedSegment.uid) ?? []}
        onOpenAnnotation={id => {
          setAnnotationFocusId(id ?? null);
          setNoteMode("annotation");
        }}
        showModeSwitch={false}
        annotationCount={
          annotationsBySegmentUid.get(selectedSegment.uid)?.length ?? 0
        }
        busy={noteBusy}
        dirty={noteDirty}
        noteText={noteText}
        pdfDocument={pdfState.status === "ready" ? pdfState.document : null}
        segment={selectedSegment}
        showCloseButton={false}
        sourceEntryId={entry.id}
        translatedText={
          translationBySegmentUid.get(selectedSegment.uid)?.translated_text
          ?? translationBySegmentUid.get(logicalSegmentUid(selectedSegment))?.translated_text
          ?? null
        }
        workspaceRoot={workspaceRoot}
        onClose={closeSegmentOverlay}
        onModeChange={switchReaderPanelMode}
        onNoteTextChange={updateNoteText}
        onSave={saveSegmentNote}
      />
      {noteMode === "annotation" && (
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
              (segment) =>
                logicalSegmentUid(segment) === logicalSegmentUid(selectedSegment),
            )
            .map((segment) => segment.uid)}
          segments={navigableSegments}
          segment={selectedSegment}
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
            focusPdfAnnotation(annotation, selectedSegment)
          }
        />
      )}
    </>
  ) : null;
  const segmentPanel = selectedSegment && segmentOverlayVisible ? (
    <FloatingSegmentPanel onClose={closeSegmentOverlay} open={segmentOverlayVisible}
      compact={!bookMode} preferredSide={recordSide} compactWidth={recordWidth}
      onSideChange={bookMode ? undefined : setRecordSide} onResetSide={() => setRecordSide(null)}
      storageKey="neuink.reader.segmentPanel.pdf" layoutVersion={pageWidth}
      label="片段记录" sourceSegmentUid={selectedSegment.uid}>
      {recordContent}
    </FloatingSegmentPanel>
  ) : null;

  return (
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
        onApplyRecommendedTags={() => void applyRecommendedTags()}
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
        className={`relative grid h-full min-h-0 min-w-0 overflow-hidden ${notePaneResizePreviewWidth !== null ? "is-note-pane-resizing" : ""}`}
        style={{
          gridTemplateColumns: [
            "minmax(0, 1fr)",
            globalNotePaneOpen ? `8px ${notePaneWidth}px` : "",
          ].filter(Boolean).join(" "),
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
            recordWidth={fitRecord ? recordWidth : 0}
            recordSide={recordSide}
            openedPanel={segmentOverlayVisible ? (noteMode === "annotation" ? "annotation" : "segment") : undefined}
            openedPanelSegmentUid={segmentOverlayVisible && selectedSegment ? logicalSegmentUid(selectedSegment) : undefined}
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
            bookMode={bookMode}
            zoom={zoom}
            resumePageIdx={resumeBookmarkRef.current?.page}
            leftInset={PDF_RAIL_WIDTH}
            hoverPreviewEnabled={readerPreferences.hoverPreviewEnabled && !readingSession?.resizing}
            hoverPreviewFontSize={readerPreferences.pdfHoverPreviewFontSize}
            hoverPreviewSize={readerPreferences.pdfHoverPreviewSize}
            hoverPreviewShowRegion={readerPreferences.hoverPreviewShowRegion}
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
              !readingSession && activeMarkdownNoteTarget ? insertSegmentImageIntoMarkdownNote : undefined
            }
            onTranslateSegment={!translationBusy ? translateSingleSegment : undefined}
            onAddSourceLink={readingSession ? (readingSession.note ? createSourceLinkForMarkdownNote : undefined) : activeMarkdownNoteTarget ? createSourceLinkForMarkdownNote : undefined}
            onAddAssistantContext={addSegmentToAssistantContext}
            // Open records stay visible while selecting text or clicking paper/viewport whitespace.
            // The panel close button remains the explicit, draft-guarded dismissal route.
            onCloseSegmentOverlay={() => {}}
            onCreateTextSelectionAnnotation={createTextSelectionAnnotation}
            onTranslateTextSelection={translateSelectedText}
            onToggleSegment={guardedToggleSegment}
            sentenceLinkEnabled={sentenceLinkEnabled}
            sentenceHoverEnabled={readerPreferences.hoverPreviewEnabled && readerPreferences.pdfSentenceHoverEnabled && ((readerPreferences.hoverPreviewShowOriginal && readerPreferences.pdfSentenceHoverShowOriginal) || (readerPreferences.hoverPreviewShowTranslation && readerPreferences.pdfSentenceHoverShowTranslation)) && !readingSession?.resizing}
            onVisiblePageIndexesChange={setVisiblePageIndexes}
            altClickOpensNote={
              readerPreferences.segmentNoteOpenGesture === 'modifier' && !syncOnlyOnSegmentClick
            }
          />
        </SegmentRailLayout>

        {globalNotePaneOpen ? (
          <div
            aria-label="调整右侧笔记宽度"
            aria-valuemax={NOTE_PANE_MAX_WIDTH}
            aria-valuemin={NOTE_PANE_MIN_WIDTH}
            aria-valuenow={notePaneWidth}
            className="app-note-pane-resizer"
            role="separator"
            tabIndex={0}
            title="拖动调整右侧笔记宽度"
            onKeyDown={resizeNotePaneWithKeyboard}
            onPointerDown={startNotePaneResize}
          />
        ) : null}
        {notePaneResizePreviewWidth !== null ? (
          <div
            aria-hidden="true"
            className="app-note-pane-resize-preview"
            style={{ right: `${notePaneResizePreviewWidth + 4}px` }}
          />
        ) : null}

        {globalNotePaneOpen && globalNote ? (
          <GlobalMarkdownNotePane
            annotationAvailable={Boolean(selectedSegment)}
            entryId={sidePaneNoteTarget?.entryId ?? entry.id}
            entryTitle={sidePaneEntry?.title ?? entry.title}
            fallbackTitle={globalNote.title}
            pinned={sidePane.pinned}
            copiedSourceLabel={
              sourceClipboard
                ? `${sourceClipboard.sourceEntryTitle} · p.${sourceClipboard.pageIdx + 1}`
                : null
            }
            noteId={globalNote.note_id}
            pdfDocument={pdfState.status === "ready" ? pdfState.document : null}
            noteRefreshKey={
              markdownNoteRefreshById[
                `${sidePaneNoteTarget?.entryId ?? entry.id}:${globalNote.note_id}`
              ] ?? 0
            }
            segmentAvailable={Boolean(selectedSegment)}
            sourceLinkToInsert={pendingSourceLinkForGlobalNote}
            noteImageToInsert={pendingNoteImageForGlobalNote}
            workspaceRoot={workspaceRoot}
            onClose={() => {
              setNotePaneOpen(false);
              onCloseSidePane();
            }}
            onLoadNote={() =>
              onReadMarkdownNote(sidePaneNoteTarget?.entryId ?? entry.id, globalNote.note_id)
            }
            onModeChange={switchReaderPanelMode}
            onOpenSourceLink={onOpenSourceLink}
            onNoteImageInserted={(imageId) => {
              onConsumePendingNoteImageInsertion(
                sidePaneNoteTarget?.entryId ?? entry.id,
                globalNote.note_id,
                imageId,
              );
            }}
            onCreateSourceLinkFromPaste={(sourceEntryId, segmentUid) =>
              onCreateMarkdownSourceLink(
                sidePaneNoteTarget?.entryId ?? entry.id,
                globalNote.note_id,
                sourceEntryId,
                segmentUid,
              )
            }
            onSaveNote={(title, markdown, links, expectedRevision) =>
              onSaveMarkdownNote(
                sidePaneNoteTarget?.entryId ?? entry.id,
                globalNote.note_id,
                title,
                markdown,
                links,
                expectedRevision,
              )
            }
            onInsertCopiedSource={insertCopiedSourceLink}
            onSourceLinkInserted={(link) => {
              onConsumePendingSourceLinkInsertion(
                sidePaneNoteTarget?.entryId ?? entry.id,
                globalNote.note_id,
                link.link_id,
              );
            }}
            onTogglePinned={onToggleSidePanePinned}
          />
        ) : null}
      </div>

    </ReaderSurfaceFrame>
    </PaperReferencesProvider>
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
  return <ReadingNavigationScope key={key} retentionKey={key}><ReadingSelectionToolbarProvider><MineruPdfReaderBody {...props} /></ReadingSelectionToolbarProvider></ReadingNavigationScope>;
}

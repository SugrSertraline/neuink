import { readFieldDefinitions, type FieldDefinition } from '@/shared/ipc/fieldDefinitionsApi';
import { Button } from '@/components/ui/button';
import { FieldDefinitionsPage } from '@/modules/library/components/FieldDefinitionsPage';
import { RecoveryDailyEditor } from '@/app/RecoveryDailyEditor';
import { RecoveryCenter } from '@/app/useRecoveryCenter';
import { recoverySurface } from '@/app/editRecoveryNavigation';

import { ReaderLoading } from './pdf-reader/ReaderLoading';
import { OtherSourceImportPage } from '@/modules/import/OtherSourceImportPage';
import type { LibrarySourceSync } from '@/modules/import/useLibrarySourceSync';
import type { LibrarySourceCatalog } from '@/modules/library/useLibrarySourceCatalog';
import { ReadingStateRetention } from './navigation/ReadingStateRetention';
import { ReadingViewSession } from './navigation/ReadingViewSession';
import { readingViewStorageKey } from './navigation/readingViewStorage';
import { jumpForSurface } from '../sourceJump';
import { BrowserSurface, type BrowserSurfaceMetadata } from '@/modules/browser/BrowserSurface';
import { AssistantReplyReader } from '@/modules/assistant/components/AssistantReplyReader';
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent
} from 'react';
import type { WorkspacePaneId, WorkspaceSurface, WorkspaceSurfaceLayout } from '@/app/workspaceSurface';
import { NoteReviewPage } from '@/modules/assistant/review/NoteReviewPage';
import { entryContentId, entryContentSurface, surfaceKey, noteSurface } from '@/app/workspaceSurface';
import { useWorkspaceNotes } from '@/modules/notes/WorkspaceNotesContext';
import { RelationsPage } from '@/modules/relations/RelationsPage';
import { RelationReturnFrame } from '@/modules/relations/RelationReturnFrame';
import { WorkspaceSurfaceDeck } from './WorkspaceSurfaceDeck';
import { EmptyWorkspace } from '@/app/EmptyWorkspace';
import { NewTabPage, type NewTabDestination } from '@/app/NewTabPage';
import { DailyDashboard } from '@/modules/daily/DailyDashboard';
import { IdeationWorkspace } from '@/modules/ideation/IdeationWorkspace';
import { OwnedNoteSurfaceView } from '@/modules/notes/components/OwnedNoteSurfaceView';
import { TagDetailsView } from '@/modules/library/components/TagDetailsView';
import { ReadingSessionContext, type ReadingNoteBinding } from '../parallel-reading/ReadingSessionContext';
import { noteTargetKey } from '@/shared/lib/noteOwner';
import { TagReadingWorkspaceView } from '../parallel-reading/TagReadingWorkspaceView';
import {
  readerKind,
  resolveWorkspaceSurfacePair,
  type WorkspaceReaderSurfaceKind
} from '@/app/workspaceSurfacePairing';
import {
  clampWorkspaceSplitLeftWidth,
  getWorkspaceSplitMinimums,
  getWorkspaceSplitWidthBounds
} from '@/app/workspaceSplit';
import type { CreateEntryRequest, CreateEntryResult } from '@/shared/hooks/useWorkspace';
import type { AnnotationCatalogRecord, PdfReaderResponse } from '@/shared/ipc/workspaceApi';
import type {
  AssistantActiveSegment,
  AssistantContextAddOptions,
  AssistantContextInput
} from '@/shared/types/assistant';
import type {
  Annotation,
  AnnotationId,
  AnnotationImportance,
  AnnotationTextSelection,
  NoteDocument,
  SegmentBlockNote,
  SourceLink
} from '@/shared/types/domain';
import type { SourceLinkOpenTarget } from '../../notes/editor/SourceLinkNode';
import type { TagMeta, TrashItem } from '@/shared/types/domain';
import type {
  MarkdownNoteTarget,
  PdfJumpRequest,
  SidePaneState,
  SourceBacklink,
} from '../types';
import type { AppThemePreset, AppThemePresetId } from '@/shared/lib/themePresets';
import type { UiScale } from '@/shared/lib/uiScale';
import type { ReaderPreferences } from '@/shared/lib/readerPreferences';

import type { LibraryEntry, LibraryView } from '../../library/components/LibrarySidebar';
import { TagEditorPage } from '../../library/components/TagEditorPage';
import { CreateEntryPanel } from './CreateEntryPanel';
import { MineruClientImportGuide } from './MineruClientImportGuide';
import { EntryLibraryView } from './EntryLibraryView';
import type { PdfParseAction } from '@/modules/library/components/PdfParseButton';
import type { EntryPdfHandlers } from '@/modules/library/components/EntryPdfActions';
import { SourceLinksSurface } from './SourceLinksSurface';
import { isHeavyReaderSurface } from './readerRetention';
import { useHeavyReaderRetention } from './useHeavyReaderRetention';
import { hasUnsavedSegmentEditors } from './segmentEditorDirtyRegistry';
import { useSourceBacklinks } from './useSourceBacklinks';
import { setSegmentNoteBookmark } from '@/shared/ipc/workspaceApi';
import { SEGMENT_BOOKMARK_CHANGED } from '@/shared/ipc/noteCatalogApi';

const SettingsPanel = lazy(() => import('../../settings/components/SettingsPanel')
  .then((module) => ({ default: module.SettingsPanel })));
const EntryWorkspaceView = lazy(() => import('./EntryWorkspaceView')
  .then((module) => ({ default: module.EntryWorkspaceView })));

type ReaderPaneProps = EntryPdfHandlers & {
  onUpdateBrowser?: (id: string, url: string, title: string, metadata?: BrowserSurfaceMetadata) => void;
  librarySection: 'papers' | 'notes';
  onLibrarySectionChange: (section: 'papers' | 'notes') => void;
  onOpenTagLibrary: (tagId: string, section?: 'papers' | 'notes') => void;
  onOpenTagReading: (tagId: string) => void;
  onUpdateTagDescription: (id: string, value: string, expected: string) => Promise<TagMeta>;
  onOpenTrash: () => void;
  onRestoreTagArchive: (archiveId: string) => Promise<number>;
  surfaceLayout: WorkspaceSurfaceLayout;
  onOpenSurface: (surface: WorkspaceSurface, pane?: WorkspacePaneId) => void;
  onReplaceNewTab: (id: string, destination: NewTabDestination) => void;
  onFocusSurface: (pane: WorkspacePaneId) => void;
  activeTag: string | null;
  annotationRecords: AnnotationCatalogRecord[];
  markdownNoteRefreshById: Record<string, number>;
  pdfJumpByEntryId: Record<string, PdfJumpRequest | null>;
  pdfReaderReloadByEntryId: Record<string, number>;
  sidePane: SidePaneState;
  entries: LibraryEntry[];
  trashedEntries: LibraryEntry[];
  trashItems: TrashItem[];
  isRefreshingParseStatus: boolean;
  libraryView: LibraryView;
  onLibraryViewChange: (view: LibraryView) => void;
  onClearLibraryFilters: () => void;
  libraryFilterResetKey: number;
  recentReadingEntryIds: string[];
  selectedEntryId: string | null;
  status: 'loading' | 'ready' | 'error';
  tags: TagMeta[];
  themePreset: AppThemePresetId;
  themePresets: AppThemePreset[];
  uiScale: UiScale;
  workspaceRoot: string | null;
  onCreateEntry: (request: CreateEntryRequest) => Promise<CreateEntryResult | undefined>;
  onMineruImported?: () => Promise<void> | void;
  librarySourceSync?: LibrarySourceSync;
  librarySourceCatalog?: LibrarySourceCatalog;
  mineruDrop?: { path: string; nonce: number } | null;
  onMineruDropConsumed?: () => void;
  onCreateEntryFinished: (result: CreateEntryResult) => void;
  onOpenMineruClientGuide: () => void;
  onCreateMarkdownSourceLink: (
    entryId: string,
    noteId: string,
    sourceEntryId: string,
    segmentUid: string
  ) => Promise<SourceLink>;
  onImportMarkdownNoteSegmentAsset: (
    entryId: string,
    noteId: string,
    sourceEntryId: string,
    segmentUid: string
  ) => Promise<{ markdown_path: string; file_path: string }>;
  onCreateTagPath: (path: string) => Promise<void> | void;
  onDeleteEntry: (entryId: string) => Promise<void> | void;
  onDeleteMarkdownNote: (entryId: string, noteId: string) => Promise<void> | void;
  onDeleteTag: (tagId: string) => Promise<void> | void;
  onOpenCreateEntryTab: () => void;
  onOpenEntryExplorer: (entryId: string, explicitContentId?: 'overview') => void;
  onOpenEntryInSidePane: (entryId: string) => void;
  onOpenEntryNote: (entryId: string, noteId: string) => void;
  onOpenAnnotation: (record: AnnotationCatalogRecord) => void;
  onCloseSidePane: () => void;
  onOpenSourceLink: (target: SourceLinkOpenTarget) => void;
  onPurgeEntry: (entryId: string) => Promise<void> | void;
  onEmptyEntryTrash: (entryId: string) => Promise<void> | void;
  onPurgeTrashItem: (entryId: string, trashId: string) => Promise<void> | void;
  parserEndpoint: string;
  parserApiKey: string;
  readerPreferences: ReaderPreferences;
  onParserEndpointChange: (value: string) => void;
  onParserApiKeyChange: (value: string) => void;
  onReaderPreferencesChange: (preferences: ReaderPreferences) => void;
  onThemePresetChange: (value: AppThemePresetId) => void;
  onUiScaleChange: (value: UiScale) => void;
  onRenameTag: (tagId: string, name: string) => Promise<void> | void;
  onRefreshParseStatus: () => Promise<void> | void;
  onRetryPdfParse: (entryId: string) => Promise<void> | void;
  onStartPdfParse: (entryId: string) => Promise<void> | void;
  pdfParseAction?: PdfParseAction;
  onRefreshAnnotations: () => Promise<unknown> | unknown;
  onBeforeWorkspaceChange: () => Promise<void>;
  onCreateWorkspaceRoot: (root: string) => Promise<void>;
  onResetWorkspaceRoot: () => Promise<void>;
  onReadPdfReader: (entryId: string, recordsOnly?: boolean) => Promise<PdfReaderResponse>;
  onReadMarkdownNote: (entryId: string, noteId: string) => Promise<NoteDocument>;
  onToggleSidePanePinned: () => void;
  onRestoreEntry: (entryId: string) => Promise<void> | void;
  onRestoreTrashItem: (entryId: string, trashId: string) => Promise<void> | void;
  onAddAssistantContext?: (
    context: AssistantContextInput,
    options?: AssistantContextAddOptions
  ) => void;
  onActiveSegmentChange?: (segment: AssistantActiveSegment | null) => void;
  onApplyEntryTagPaths: (entryId: string, tagPaths: string[]) => Promise<unknown> | unknown;
  onUpdateEntry: (
    entryId: string,
    request: { fields: Record<string, string>; tagPaths: string[]; title: string }
  ) => Promise<unknown> | unknown;
  onRefreshEntries: () => Promise<void>;
  onExportTranslationNote: (entryId: string, title: string, markdown: string) => Promise<void>;
  onSaveSegmentNote: (entryId: string, segmentUid: string, text: string) => Promise<SegmentBlockNote[]>;
  onDeleteSegmentNote: (entryId: string, segmentUid: string) => Promise<SegmentBlockNote[]>;
  onSaveAnnotation: (entryId: string, annotation: {
    annotationId?: AnnotationId | null;
    content: string;
    importance: AnnotationImportance;
    kind: string;
    segmentUid: string;
    textSelection?: AnnotationTextSelection | null;
  }) => Promise<Annotation[]>;
  onDeleteAnnotation: (entryId: string, annotationId: AnnotationId) => Promise<Annotation[]>;
  onSaveMarkdownNote: (
    entryId: string,
    noteId: string,
    title: string,
    markdown: string,
    links?: SourceLink[] | null,
    expectedRevision?: string | null
  ) => Promise<NoteDocument>;
  onSelectEntry: (id: string) => void;
  onSelectTag: (tag: string | null) => void;
  onSwitchWorkspaceRoot: (root: string) => Promise<void>;
  onWorkspaceSplitLeftWidthChange: (width: number) => void;
  onWorkspaceSplitLeftWidthPreview: (width: number) => void;
  workspaceSplitLeftWidth: number | null;
};

type LinkedReaderSegment = {
  mode: 'note' | 'annotation';
  requestKey: number;
  segmentUid: string;
  source: 'pdf' | 'segment-notes' | 'reflow';
};

export function ReaderPane({
  onUpdateBrowser,
  onUpdateTagDescription,
  onOpenTrash,
  onRestoreTagArchive,
  surfaceLayout,
  onOpenSurface,
  onReplaceNewTab,
  onFocusSurface,
  activeTag,
  annotationRecords,
  markdownNoteRefreshById,
  pdfJumpByEntryId,
  pdfReaderReloadByEntryId,
  sidePane,
  entries,
  trashedEntries,
  trashItems,
  isRefreshingParseStatus,
  librarySection, onLibrarySectionChange, onOpenTagLibrary, onOpenTagReading,
  libraryView,
  onLibraryViewChange, onClearLibraryFilters,
  libraryFilterResetKey,
  recentReadingEntryIds,
  selectedEntryId,
  status,
  tags,
  themePreset,
  themePresets,
  uiScale,
  workspaceRoot,
  onCreateEntry,
  onMineruImported,
  librarySourceSync,
  librarySourceCatalog,
  mineruDrop,
  onMineruDropConsumed,
  onCreateEntryFinished,
  onOpenMineruClientGuide,
  onCreateMarkdownSourceLink,
  onImportMarkdownNoteSegmentAsset,
  onCreateTagPath,
  onDeleteEntry,
  onDeleteMarkdownNote,
  onDeleteTag,
  onOpenCreateEntryTab,
  onOpenEntryExplorer,
  onOpenEntryInSidePane,
  onOpenEntryNote,
  onOpenAnnotation,
  onCloseSidePane,
  onOpenSourceLink,
  onPurgeEntry,
  onEmptyEntryTrash,
  onPurgeTrashItem,
  parserEndpoint,
  parserApiKey,
  readerPreferences,
  onParserEndpointChange,
  onParserApiKeyChange,
  onReaderPreferencesChange,
  onThemePresetChange,
  onUiScaleChange,
  onRenameTag,
  onRefreshParseStatus,
  onRetryPdfParse,
  onStartPdfParse,
  pdfParseAction,
  onRefreshAnnotations,
  onBeforeWorkspaceChange,
  onCreateWorkspaceRoot,
  onResetWorkspaceRoot,
  onReadPdfReader,
  onReadMarkdownNote,
  onToggleSidePanePinned,
  onRestoreEntry,
  onRestoreTrashItem,
  onAddAssistantContext,
  onActiveSegmentChange,
  onApplyEntryTagPaths,
  onUpdateEntry,
  onRefreshEntries,
  onFetchPdf,
  onAttachPdf,
  onCreatePdfVersion,
  onImportMineruClientResult,
  onReplaceReadingPdf,
  onExportTranslationNote,
  onSaveSegmentNote,
  onDeleteSegmentNote,
  onSaveAnnotation,
  onDeleteAnnotation,
  onSaveMarkdownNote,
  onSelectEntry,
  onSelectTag,
  onSwitchWorkspaceRoot,
  onWorkspaceSplitLeftWidthChange,
  onWorkspaceSplitLeftWidthPreview,
  workspaceSplitLeftWidth
}: ReaderPaneProps) {
  const [pendingSourceLinkInsertion, setPendingSourceLinkInsertion] = useState<{
    entryId: string;
    noteId: string;
    link: SourceLink;
  } | null>(null);
  const [pendingNoteImageInsertion, setPendingNoteImageInsertion] = useState<{
    alt?: string | null;
    entryId: string;
    id: string;
    markdownPath: string;
    noteId: string;
  } | null>(null);
  const [linkedSegmentByEntryId, setLinkedSegmentByEntryId] = useState<
    Record<string, LinkedReaderSegment | null>
  >({});
  const [linkedPdfJumpByEntryId, setLinkedPdfJumpByEntryId] = useState<
    Record<string, PdfJumpRequest | null>
  >({});
  const [linkedReflowSegmentByEntryId, setLinkedReflowSegmentByEntryId] = useState<
    Record<string, { requestKey: number; segmentUid: string; sentenceIndex?: number } | null>
  >({});
  const [segmentNoteReloadByEntryId, setSegmentNoteReloadByEntryId] = useState<
    Record<string, number>
  >({});
  useEffect(() => {
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<{ root: string; entryId: string }>).detail;
      if (detail?.root === workspaceRoot) setSegmentNoteReloadByEntryId(current => ({ ...current, [detail.entryId]: (current[detail.entryId] ?? 0) + 1 }));
    };
    window.addEventListener(SEGMENT_BOOKMARK_CHANGED, changed);
    return () => window.removeEventListener(SEGMENT_BOOKMARK_CHANGED, changed);
  }, [workspaceRoot]);
  const [segmentNoteDraftsByEntryId, setSegmentNoteDraftsByEntryId] = useState<
    Record<string, Record<string, string>>
  >({});
  const segmentDraftsRef = useRef(segmentNoteDraftsByEntryId);
  const savedSegmentTextRef = useRef(new Map<string, string>());
  const segmentWritesRef = useRef(new Map<string, Promise<unknown>>());
  useEffect(() => {
    segmentDraftsRef.current = {}; setSegmentNoteDraftsByEntryId({}); savedSegmentTextRef.current.clear();
  }, [workspaceRoot]);
  const linkedRequestKeyRef = useRef(0);
  const previousPdfJumpByEntryIdRef = useRef(pdfJumpByEntryId);
  const noteCatalog = useWorkspaceNotes();
  const [relationOrigins, setRelationOrigins] = useState<Set<string>>(() => new Set());
  useEffect(() => setRelationOrigins(new Set()), [workspaceRoot]);
  const markRelationOrigin = (surface: WorkspaceSurface) => setRelationOrigins(current => new Set([...current, surfaceKey(surface)]));
  const hasRelationsPage = [...surfaceLayout.leftTabs, ...surfaceLayout.rightTabs].some(surface => surface.kind === 'relations');
  const sourceBacklinksByEntryId = useSourceBacklinks(entries, markdownNoteRefreshById, onReadMarkdownNote, noteCatalog?.catalog.notes);
  const [noteBindings, setNoteBindings] = useState<Record<string, ReadingNoteBinding | null>>({});
  const [isWorkspaceSplitResizing, setIsWorkspaceSplitResizing] = useState(false);
  const [workspaceSplitPreviewLeft, setWorkspaceSplitPreviewLeft] = useState<number | null>(null);
  const workspaceSplitPreviewRef = useRef<HTMLDivElement | null>(null);
  const workspaceSplitResizeCleanupRef = useRef<(() => void) | null>(null);
  const expiredHeavySurfaceKeys = useHeavyReaderRetention(surfaceLayout);

  const nextLinkedRequestKey = () => {
    linkedRequestKeyRef.current += 1;
    return linkedRequestKeyRef.current;
  };

  const focusLinkedSegment = (
    entryId: string,
    segmentUid: string,
    source: LinkedReaderSegment['source'],
    mode?: LinkedReaderSegment['mode']
  ) => {
    setLinkedSegmentByEntryId((current) => ({
      ...current,
      [entryId]: {
        mode: mode ?? current[entryId]?.mode ?? 'note',
        requestKey: nextLinkedRequestKey(),
        segmentUid,
        source
      }
    }));
  };

  const saveLinkedSegmentNote = async (entryId: string, segmentUid: string, text: string) => {
    const key = JSON.stringify([workspaceRoot, entryId, segmentUid]);
    const previous = segmentWritesRef.current.get(key);
    const operation = (async () => {
      if (previous) await previous.catch(() => undefined);
      const live = segmentDraftsRef.current[entryId]?.[segmentUid];
      if (live !== undefined && live !== text) throw new Error('另一侧已更新片段草稿，请确认最新内容后重新保存。');
      const result = await onSaveSegmentNote(entryId, segmentUid, text);
      savedSegmentTextRef.current.set(key, text);
      return result;
    })();
    segmentWritesRef.current.set(key, operation);
    let notes: Awaited<ReturnType<typeof onSaveSegmentNote>>;
    try { notes = await operation; }
    finally { if (segmentWritesRef.current.get(key) === operation) segmentWritesRef.current.delete(key); }
    setSegmentNoteReloadByEntryId((current) => ({
      ...current,
      [entryId]: (current[entryId] ?? 0) + 1
    }));
    return notes;
  };

  const deleteLinkedSegmentNote = async (entryId: string, segmentUid: string) => {
    const key = JSON.stringify([workspaceRoot, entryId, segmentUid]);
    const previous = segmentWritesRef.current.get(key);
    const operation = (async () => {
      if (previous) await previous.catch(() => undefined);
      const notes = await onDeleteSegmentNote(entryId, segmentUid);
      savedSegmentTextRef.current.set(key, '');
      return notes;
    })();
    segmentWritesRef.current.set(key, operation);
    let notes: Awaited<ReturnType<typeof onDeleteSegmentNote>>;
    try { notes = await operation; }
    finally { if (segmentWritesRef.current.get(key) === operation) segmentWritesRef.current.delete(key); }
    setSegmentNoteReloadByEntryId((current) => ({
      ...current,
      [entryId]: (current[entryId] ?? 0) + 1
    }));
    return notes;
  };

  const saveLinkedAnnotation: ReaderPaneProps['onSaveAnnotation'] = async (entryId, annotation) => {
    const annotations = await onSaveAnnotation(entryId, annotation);
    setSegmentNoteReloadByEntryId((current) => ({
      ...current,
      [entryId]: (current[entryId] ?? 0) + 1
    }));
    return annotations;
  };

  const deleteLinkedAnnotation: ReaderPaneProps['onDeleteAnnotation'] = async (entryId, annotationId) => {
    const annotations = await onDeleteAnnotation(entryId, annotationId);
    setSegmentNoteReloadByEntryId((current) => ({
      ...current,
      [entryId]: (current[entryId] ?? 0) + 1
    }));
    return annotations;
  };

  const updateLinkedSegmentNoteDraft = (
    entryId: string,
    segmentUid: string,
    text: string | null
  ) => {
    const nextText = text ?? savedSegmentTextRef.current.get(JSON.stringify([workspaceRoot, entryId, segmentUid])) ?? null;
    const update = (current: typeof segmentNoteDraftsByEntryId) => {
      const entryDrafts = { ...(current[entryId] ?? {}) };
      if (nextText === null) {
        delete entryDrafts[segmentUid];
      } else {
        entryDrafts[segmentUid] = nextText;
      }
      return { ...current, [entryId]: entryDrafts };
    };
    segmentDraftsRef.current = update(segmentDraftsRef.current);
    setSegmentNoteDraftsByEntryId(segmentDraftsRef.current);
  };

  useEffect(() => {
    const previous = previousPdfJumpByEntryIdRef.current;
    const changedEntryIds = Object.keys(pdfJumpByEntryId).filter(
      (entryId) => previous[entryId] !== pdfJumpByEntryId[entryId]
    );
    previousPdfJumpByEntryIdRef.current = pdfJumpByEntryId;
    if (changedEntryIds.length === 0) {
      return;
    }
    setLinkedPdfJumpByEntryId((current) => {
      const next = { ...current };
      for (const entryId of changedEntryIds) {
        delete next[entryId];
      }
      return next;
    });
    setLinkedReflowSegmentByEntryId((current) => {
      const next = { ...current };
      for (const entryId of changedEntryIds) {
        if (pdfJumpByEntryId[entryId]?.targetSurfaceKey) delete next[entryId];
      }
      return next;
    });
  }, [pdfJumpByEntryId]);


  useEffect(() => () => {
    workspaceSplitResizeCleanupRef.current?.();
    workspaceSplitResizeCleanupRef.current = null;
  }, []);

  useEffect(() => {
    window.dispatchEvent(new Event('neuink:reader-surface-change'));
  }, [surfaceLayout.focusedPane, surfaceLayout.left, surfaceLayout.right]);

  const workspaceSplitMinimums = surfaceLayout.right
    ? getWorkspaceSplitMinimums(surfaceLayout.left, surfaceLayout.right)
    : null;

  const startWorkspaceSplitResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }

    const container = event.currentTarget.parentElement;
    if (!container) {
      return;
    }

    event.preventDefault();
    workspaceSplitResizeCleanupRef.current?.();
    const divider = event.currentTarget;
    const bounds = container.getBoundingClientRect();
    const pointerId = event.pointerId;
    const originalWidth = workspaceSplitLeftWidth ?? Math.round(bounds.width / 2);
    const getNextWidth = (clientX: number) =>
      clampWorkspaceSplitLeftWidth(
        clientX - bounds.left,
        bounds.width,
        workspaceSplitMinimums ?? undefined
      );
    let pendingWidth = getNextWidth(event.clientX);
    let animationFrame: number | null = null;
    let finished = false;

    divider.setPointerCapture(pointerId);
    setIsWorkspaceSplitResizing(true);
    setWorkspaceSplitPreviewLeft(pendingWidth);
    document.body.classList.add('is-workspace-split-resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handlePointerMove = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) {
        return;
      }
      pendingWidth = getNextWidth(pointerEvent.clientX);
      if (animationFrame !== null) {
        return;
      }
      animationFrame = window.requestAnimationFrame(() => {
        animationFrame = null;
        onWorkspaceSplitLeftWidthPreview(pendingWidth);
        workspaceSplitPreviewRef.current?.style.setProperty(
          'transform',
          `translate3d(${pendingWidth}px, 0, 0)`
        );
      });
    };
    const cleanupResize = () => {
      if (finished) return;
      finished = true;
      if (animationFrame !== null) {
        window.cancelAnimationFrame(animationFrame);
        animationFrame = null;
      }
      document.body.classList.remove('is-workspace-split-resizing');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('keydown', handleKeyDown);
      if (divider.hasPointerCapture(pointerId)) {
        divider.releasePointerCapture(pointerId);
      }
      workspaceSplitResizeCleanupRef.current = null;
    };
    const finishResize = (commit: boolean) => {
      if (finished) return;
      const finalWidth = commit ? pendingWidth : originalWidth;
      cleanupResize();
      onWorkspaceSplitLeftWidthPreview(finalWidth);
      setIsWorkspaceSplitResizing(false);
      setWorkspaceSplitPreviewLeft(null);
      if (commit) onWorkspaceSplitLeftWidthChange(pendingWidth);
      window.dispatchEvent(new Event('neuink:reader-surface-change'));
    };
    const handlePointerUp = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId === pointerId) {
        finishResize(true);
      }
    };
    const handlePointerCancel = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId === pointerId) finishResize(false);
    };
    const handleWindowBlur = () => finishResize(false);
    const handleKeyDown = (keyboardEvent: KeyboardEvent) => {
      if (keyboardEvent.key === 'Escape') finishResize(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('keydown', handleKeyDown);
    workspaceSplitResizeCleanupRef.current = () => finishResize(false);
  };
  const resizeWorkspaceSplitWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      return;
    }

    const container = event.currentTarget.parentElement;
    if (!container) {
      return;
    }

    event.preventDefault();
    const bounds = container.getBoundingClientRect();
    const widthBounds = getWorkspaceSplitWidthBounds(
      bounds.width,
      workspaceSplitMinimums ?? undefined
    );
    const currentWidth = workspaceSplitLeftWidth ?? Math.round(bounds.width / 2);
    const nextWidth = event.key === 'Home'
      ? widthBounds.minLeftWidth
      : event.key === 'End'
        ? widthBounds.maxLeftWidth
        : currentWidth + (event.key === 'ArrowLeft' ? -24 : 24);
    const width = clampWorkspaceSplitLeftWidth(
      nextWidth,
      bounds.width,
      workspaceSplitMinimums ?? undefined
    );
    onWorkspaceSplitLeftWidthPreview(width);
    onWorkspaceSplitLeftWidthChange(width);
  };
  const renderLibraryView = (standalone = false) =>
    <EntryLibraryView
        onApplyEntryTagPaths={onApplyEntryTagPaths}
        pdfParseAction={pdfParseAction}
        onOpenDailyDashboard={() => onOpenSurface({ kind: 'daily-dashboard' })}
        librarySourceSync={librarySourceSync}
        librarySourceCatalog={librarySourceCatalog}
        onOpenRelations={() => onOpenSurface({ kind: 'relations' })}
        activeTag={activeTag}
        section={librarySection} onSectionChange={onLibrarySectionChange}
        onUpdateTagDescription={onUpdateTagDescription}
        onOpenTagNote={(target, label) => onOpenSurface(noteSurface(target, label))}
        onOpenTrash={onOpenTrash}
        entries={entries}
        standalone={standalone}
        trashedEntries={trashedEntries}
        trashItems={trashItems}
        isRefreshingParseStatus={isRefreshingParseStatus}
        libraryView={libraryView}
        onSelectView={onLibraryViewChange}
        onClearFilters={onClearLibraryFilters}
        onManageTags={() => onOpenSurface({ kind: 'tag-editor' })}
        onManageFields={() => onOpenSurface({ kind: 'field-editor' })}
        filterResetKey={libraryFilterResetKey}
        recentReadingEntryIds={recentReadingEntryIds}
        selectedEntryId={selectedEntryId}
        status={status}
        tags={tags}
        workspaceRoot={workspaceRoot}
        onDeleteEntry={onDeleteEntry}
        onOpenCreateEntryTab={onOpenCreateEntryTab}
        onOpenEntryExplorer={onOpenEntryExplorer}
        onOpenEntryInSidePane={onOpenEntryInSidePane}
        onRestoreTagArchive={onRestoreTagArchive}
        onPurgeEntry={onPurgeEntry}
        onPurgeTrashItem={onPurgeTrashItem}
        onRefreshParseStatus={onRefreshParseStatus}
        onRefreshEntries={onRefreshEntries}
        onReparseEntry={onRetryPdfParse}
        onRestoreEntry={onRestoreEntry}
        onRestoreTrashItem={onRestoreTrashItem}
        onSelectEntry={onSelectEntry}
        onSelectTag={onSelectTag}
        onUpdateEntry={onUpdateEntry}
      />;
  const resolveMarkdownNoteTarget = (tabId: string | null): MarkdownNoteTarget | null => {
    if (!tabId) {
      return null;
    }

    const parsed = parseEntryContentTab(tabId);
    if (!parsed || !parsed.contentId.startsWith('note:')) {
      return null;
    }

    const noteId = parsed.contentId.slice('note:'.length);
    const noteEntry = entries.find((item) => item.id === parsed.entryId);
    const note =
      noteEntry?.contents.find((content) => content.kind === 'note' && content.note_id === noteId) ?? null;

    if (!noteEntry || !note || note.kind !== 'note') {
      return null;
    }

    return {
      entryId: noteEntry.id,
      entryTitle: noteEntry.title,
      noteId: note.note_id,
      noteTitle: note.title
    };
  };

  const consumePendingSourceLinkInsertion = (entryId: string, noteId: string, linkId: string) => {
    setPendingSourceLinkInsertion((current) => {
      if (!current) {
        return current;
      }
      if (current.entryId !== entryId || current.noteId !== noteId || current.link.link_id !== linkId) {
        return current;
      }
      return null;
    });
  };

  const consumePendingNoteImageInsertion = (entryId: string, noteId: string, imageId: string) => {
    setPendingNoteImageInsertion((current) => {
      if (!current) {
        return current;
      }
      if (current.entryId !== entryId || current.noteId !== noteId || current.id !== imageId) {
        return current;
      }
      return null;
    });
  };

  const renderEntryWorkspaceView = (
    tabId: string | null,
    siblingTabId: string | null = null,
    standalone = false,
    pane: WorkspacePaneId = 'left',
    focusedSegmentUid?: string,
    initialRecordMode: 'note' | 'annotation' = 'note',
    editorScopeOverride?: string,
    editRequestId?: string
  ) => {
    if (!tabId) {
      return standalone ? <EmptyPane /> : null;
    }

    const parsed = parseEntryContentTab(tabId);
    if (!parsed) {
      return standalone ? <EmptyPane /> : null;
    }

    const openEntry = entries.find((item) => item.id === parsed.entryId);
    if (!openEntry) {
      return standalone ? <EmptyPane /> : null;
    }

    const sidePaneEntry =
      sidePane.target?.kind === 'markdown-note'
        ? entries.find((item) => item.id === sidePane.target?.entryId) ?? null
        : null;
    const linkedSegment = linkedSegmentByEntryId[openEntry.id] ?? null;
    const siblingParsed = siblingTabId ? parseEntryContentTab(siblingTabId) : null;
    const currentSurface = entryContentSurface(parsed.entryId, parsed.contentId);
    const siblingSurface = siblingParsed
      ? entryContentSurface(siblingParsed.entryId, siblingParsed.contentId)
      : null;
    const pairing = siblingSurface
      ? resolveWorkspaceSurfacePair(currentSurface, siblingSurface)
      : null;
    const pairedMarkdownNoteTarget = pairing?.relation === 'citation'
      ? resolveMarkdownNoteTarget(siblingTabId)
      : null;
    const pairedPdfPane = Boolean(
      pairing?.sameEntry && siblingSurface?.kind === 'pdf'
    );
    const pairedReflowPane = Boolean(
      pairing?.sameEntry && siblingSurface?.kind === 'reflow'
    );
    const linkedReaderKind: WorkspaceReaderSurfaceKind | null =
      pairing?.relation === 'record-sync' ? readerKind(siblingSurface) : null;
    const linkedPdfJump = linkedPdfJumpByEntryId[parsed.entryId] ?? null;
    const externalPdfJump = jumpForSurface(pdfJumpByEntryId[parsed.entryId] ?? null, editorScopeOverride ?? surfaceKey(currentSurface));

    return (
      <Suspense fallback={<ReaderLoading />}>
      <EntryWorkspaceView
        editRequestId={editRequestId}
        activeContentId={parsed.contentId}
        entry={openEntry}
        standalone={standalone}
        workspaceRoot={workspaceRoot}
        tabValue={tabId}
        editorScopeKey={editorScopeOverride ?? surfaceKey(currentSurface)}
        markdownNoteRefreshById={markdownNoteRefreshById}
        pdfJumpRequest={pairing?.relation === 'reader-sync' ? externalPdfJump : linkedPdfJump ?? externalPdfJump}
        pdfReaderReloadKey={pdfReaderReloadByEntryId[parsed.entryId] ?? 0}
        segmentRecordReloadKey={segmentNoteReloadByEntryId[parsed.entryId] ?? 0}
        pairedMarkdownNoteTarget={pairedMarkdownNoteTarget}
        focusedSegmentUid={focusedSegmentUid}
        initialRecordMode={initialRecordMode}
        linkedSegment={linkedSegment}
        reflowSyncSegment={pairing?.relation === 'reader-sync' ? null : linkedReflowSegmentByEntryId[openEntry.id] ?? null}
        splitReaderLinked={pairing?.relation === 'reader-sync'}
        segmentRecordsLinkedReader={linkedReaderKind}
        sharedSegmentNoteDrafts={segmentNoteDraftsByEntryId[openEntry.id] ?? {}}
	        pendingSourceLinkInsertion={pendingSourceLinkInsertion}
	        pendingNoteImageInsertion={pendingNoteImageInsertion}
	        sourceBacklinksBySegmentUid={sourceBacklinksByEntryId[openEntry.id] ?? {}}
	        sidePane={sidePane}
        sidePaneEntry={sidePaneEntry}
        readerPreferences={readerPreferences}
        tags={tags}
        trashItems={trashItems.filter(
          (item) => item.entry_id === openEntry.id && item.kind !== 'entry' && !item.parent_entry_trashed
        )}
        onReaderPreferencesChange={onReaderPreferencesChange}
        onOpenContent={(contentId) =>
          onOpenSurface(entryContentSurface(openEntry.id, contentId, (() => {
            const origin = (pane === 'left' ? surfaceLayout.leftTabs : surfaceLayout.rightTabs).find((item) => surfaceKey(item) === surfaceKey(currentSurface));
            return origin && 'contextTagId' in origin ? origin.contextTagId : undefined;
          })()), pane)
        }
        onApplyEntryTagPaths={onApplyEntryTagPaths}
        onUpdateEntry={onUpdateEntry}
        onRefreshEntries={onRefreshEntries}
        onFetchPdf={onFetchPdf} onAttachPdf={onAttachPdf}
        onCreatePdfVersion={onCreatePdfVersion}
        onImportMineruClientResult={onImportMineruClientResult}
        onReplaceReadingPdf={onReplaceReadingPdf}
        onCreateMarkdownSourceLink={onCreateMarkdownSourceLink}
        onImportMarkdownNoteSegmentAsset={onImportMarkdownNoteSegmentAsset}
        onReadMarkdownNote={onReadMarkdownNote}
        onReadPdfReader={onReadPdfReader}
        onRetryPdfParse={onRetryPdfParse}
        onStartPdfParse={onStartPdfParse}
        onCloseSidePane={onCloseSidePane}
	        onOpenSourceLink={onOpenSourceLink}
	        onOpenSourceBacklink={(backlink) => backlink.noteTarget ? onOpenSurface(noteSurface(backlink.noteTarget, backlink.noteTitle), pane === 'left' ? 'right' : 'left') : backlink.noteEntryId && onOpenEntryNote(backlink.noteEntryId, backlink.noteId)}
	        onOpenSegmentNotesSurface={(segmentUid, mode = 'note') => {
          focusLinkedSegment(
            openEntry.id,
            segmentUid,
            parsed.contentId === 'reflow' ? 'reflow' : 'pdf',
            mode
          );
          onOpenSurface(
            { kind: 'segment-notes', entryId: openEntry.id, mode, segmentUid },
            pane === 'left' ? 'right' : 'left'
          );
        }}
	        onOpenAnnotationsSurface={(segmentUid) => {
          focusLinkedSegment(openEntry.id, segmentUid, 'pdf', 'annotation');
          onOpenSurface(
            { kind: 'segment-notes', entryId: openEntry.id, mode: 'annotation', segmentUid },
            pane === 'left' ? 'right' : 'left'
          );
        }}
	        onShowAllSegmentNotes={() => onOpenSurface({ kind: 'segment-notes', entryId: openEntry.id }, pane)}
	        onAddAssistantContext={onAddAssistantContext}
        onActiveSegmentChange={(segment) => {
          onActiveSegmentChange?.(segment);
          if (segment) {
            focusLinkedSegment(segment.entryId, segment.segmentUid, 'pdf');
          }
        }}
        onReflowSegmentClick={(segmentUid) => {
          focusLinkedSegment(openEntry.id, segmentUid, 'reflow');
        }}
        onFocusLinkedSegment={(segmentUid, mode) => {
          focusLinkedSegment(openEntry.id, segmentUid, 'segment-notes', mode);
          if (pairedReflowPane) {
            setLinkedReflowSegmentByEntryId((current) => ({
              ...current,
              [openEntry.id]: { requestKey: nextLinkedRequestKey(), segmentUid }
            }));
          }
        }}
        onSharedSegmentNoteDraftChange={(segmentUid, text) =>
          updateLinkedSegmentNoteDraft(openEntry.id, segmentUid, text)
        }
        onLocateSegmentInPdf={(segmentUid, pageIdx) => {
          focusLinkedSegment(openEntry.id, segmentUid, 'segment-notes');
          if (pairedReflowPane) {
            setLinkedReflowSegmentByEntryId((current) => ({
              ...current,
              [openEntry.id]: { requestKey: nextLinkedRequestKey(), segmentUid }
            }));
            return;
          }
          setLinkedPdfJumpByEntryId((current) => ({
            ...current,
            [openEntry.id]: {
              kind: 'segment',
              pageIdx,
              requestKey: nextLinkedRequestKey(),
              segmentUid
            }
          }));
          if (!pairedPdfPane) {
            onOpenSurface(
              { kind: 'pdf', entryId: openEntry.id },
              pane === 'left' ? 'right' : 'left'
            );
          }
        }}
        onLocateAnnotationInPdf={(annotationId, segmentUid, pageIdx) => {
          focusLinkedSegment(openEntry.id, segmentUid, 'segment-notes', 'annotation');
          setLinkedPdfJumpByEntryId((current) => ({
            ...current,
            [openEntry.id]: {
              kind: 'annotation',
              annotationId,
              pageIdx,
              requestKey: nextLinkedRequestKey(),
              segmentUid,
            },
          }));
          if (!pairedPdfPane) {
            onOpenSurface(
              { kind: 'pdf', entryId: openEntry.id },
              pane === 'left' ? 'right' : 'left',
            );
          }
        }}
        onConsumePendingSourceLinkInsertion={consumePendingSourceLinkInsertion}
        onConsumePendingNoteImageInsertion={consumePendingNoteImageInsertion}
        onDeleteAnnotation={deleteLinkedAnnotation}
        onExportTranslationNote={onExportTranslationNote}
        onQueuePendingSourceLinkInsertion={(entryId, noteId, link) =>
          setPendingSourceLinkInsertion({ entryId, noteId, link })
        }
        onQueuePendingNoteImageInsertion={(entryId, noteId, image) =>
          setPendingNoteImageInsertion({ entryId, noteId, ...image })
        }
        onToggleSidePanePinned={onToggleSidePanePinned}
        onSaveMarkdownNote={onSaveMarkdownNote}
        onSaveAnnotation={saveLinkedAnnotation}
        onSaveSegmentNote={saveLinkedSegmentNote}
        onSetSegmentBookmark={async (uid, bookmarked) => {
          if (!workspaceRoot) throw new Error('请先打开资料库');
          const notes = await setSegmentNoteBookmark(workspaceRoot, parsed.entryId, uid, bookmarked);
          return notes;
        }}
        onDeleteSegmentNote={deleteLinkedSegmentNote}
        onEmptyEntryTrash={onEmptyEntryTrash}
        onPurgeEntry={onPurgeEntry}
        onPurgeTrashItem={onPurgeTrashItem}
        onRestoreEntry={onRestoreEntry}
        onRestoreTrashItem={onRestoreTrashItem}
      />
      </Suspense>
    );
  };
  const renderCreateEntryPanel = () => (
    <CreateEntryPanel
      parserEndpoint={parserEndpoint}
      tags={tags}
      onCreateEntry={onCreateEntry}
      mineruDrop={mineruDrop}
      onMineruDropConsumed={onMineruDropConsumed}
      onCreateEntryFinished={onCreateEntryFinished}
      onOpenMineruClientGuide={onOpenMineruClientGuide}
    />
  );
  const renderTagEditorPage = () => (
    <TagEditorPage
      workspaceRoot={workspaceRoot}
      onRestoreTagArchive={onRestoreTagArchive}
      activeTag={activeTag}
      entries={entries}
      tags={tags}
      onCreateTagPath={onCreateTagPath}
      onDeleteTag={onDeleteTag}
      onRenameTag={onRenameTag}
      onSelectTag={onSelectTag}
    />
  );
  const renderSettingsPanel = (surface: Extract<WorkspaceSurface, { kind: 'settings' }>) => (
    <SettingsPanel
      navigationTarget={surface.target}
      onOpenMineruClientGuide={onOpenMineruClientGuide}
      parserEndpoint={parserEndpoint}
      parserApiKey={parserApiKey}
      readerPreferences={readerPreferences}
      themePreset={themePreset}
      themePresets={themePresets}
      uiScale={uiScale}
      onParserEndpointChange={onParserEndpointChange}
      onParserApiKeyChange={onParserApiKeyChange}
      onReaderPreferencesChange={onReaderPreferencesChange}
      workspaceRoot={workspaceRoot}
      onBeforeWorkspaceChange={onBeforeWorkspaceChange}
      onCreateWorkspaceRoot={onCreateWorkspaceRoot}
      onResetWorkspaceRoot={onResetWorkspaceRoot}
      onThemePresetChange={onThemePresetChange}
      onUiScaleChange={onUiScaleChange}
      onSwitchWorkspaceRoot={onSwitchWorkspaceRoot}
    />
  );
  const renderSurface = (surface: WorkspaceSurface, sibling: WorkspaceSurface | null, pane: WorkspacePaneId) => {
    if (surface.kind === 'assistant-reply') return <AssistantReplyReader message={surface.message} />;
    if (surface.kind === 'browser') return <BrowserSurface id={surface.id} initialUrl={surface.url}
      active={surfaceLayout[pane]?.kind === 'browser' && surfaceKey(surfaceLayout[pane]!) === surfaceKey(surface)}
      onFocus={() => onFocusSurface(pane)}
      onChange={(url, title, metadata) => onUpdateBrowser?.(surface.id, url, title, metadata)} />;
    if (surface.kind === 'note-review') return <NoteReviewPage key={surface.proposalId} proposalId={surface.proposalId} onOpenNote={onOpenEntryNote} />;
    if (surface.kind === 'tag-details') return <TagDetailsView key={`${workspaceRoot}:${surface.tagId}`} root={workspaceRoot} tagId={surface.tagId} tags={tags} entries={entries} initialView={surface.view}
      onDescription={onUpdateTagDescription} onOpenNote={(target, label) => onOpenSurface(noteSurface(target, label), pane)}
      onOpenEntry={(entry) => onOpenSurface({ kind: 'entry-overview', entryId: entry.id, contextTagId: surface.tagId }, pane)}
      onReading={() => onOpenTagReading(surface.tagId)}
      onManage={() => { onSelectTag(surface.tagId); onOpenSurface({ kind: 'tag-editor' }, pane); }} onTrash={onOpenTrash} />;
    if (surface.kind === 'owned-note') return <OwnedNoteSurfaceView key={`${workspaceRoot}:${noteTargetKey(surface.target)}`} root={workspaceRoot} target={surface.target} tags={tags} label={surface.label}
      onSource={onOpenSourceLink} onSaveEntryNote={onSaveMarkdownNote} onBinding={(key, binding) => setNoteBindings((current) => ({ ...current, [key]: binding }))}
      onOwner={() => { if (surface.target.owner.kind === 'tag_reading') onOpenTagLibrary(surface.target.owner.tag_id, 'notes'); else if (surface.target.owner.kind === 'daily') onOpenSurface({ kind: 'daily-dashboard' }); }} />;
    if (surface.kind === 'tag-reading') {
      return <TagReadingWorkspaceView key={`${workspaceRoot}:${surface.tagId}`}
        root={workspaceRoot} tagId={surface.tagId} tags={tags} pane={pane}
        onOpenNote={(target) => onOpenSurface(noteSurface(target), pane === 'left' ? 'right' : 'left')}
        entries={entries} onSaveEntryNote={onSaveMarkdownNote} onRefreshEntries={onRefreshParseStatus} onOpenSourceLink={onOpenSourceLink}
        active={surfaceLayout.focusedPane === pane && surfaceKey(surfaceLayout[pane] ?? { kind: 'library' }) === surfaceKey(surface)}
        availableEntryIds={new Set(entries.map((entry) => entry.id))}
        refreshKey={JSON.stringify([tags.map((tag) => [tag.id, tag.parent_id, tag.updated_at]), entries.map((entry) => [entry.id, entry.tagIds, entry.status, entry.updatedAt])])}
        renderReader={(entryId, mode, scopeKey) => renderEntryWorkspaceView(`entry-content:${entryId}|${mode}`, null, true, pane, undefined, 'note', scopeKey)}
        onOpenLibrary={() => onOpenSurface({ kind: 'library' }, pane)} />;
    }
    if (surface.kind === 'source-links') {
      const backlinks = Object.values(sourceBacklinksByEntryId[surface.entryId] ?? {}).flat();
      const entry = entries.find((item) => item.id === surface.entryId);
      const pairing = sibling ? resolveWorkspaceSurfacePair(surface, sibling) : null;
      const siblingReaderKind = pairing?.relation === 'source-navigation' ? readerKind(sibling) : null;
      const openBacklinkEvidence = (backlink: SourceBacklink) => {
        if (backlink.sourceStatus && !backlink.sourceStatus.can_locate) return;
        const sourceEntry = entries.find((item) => item.id === backlink.sourceEntryId);
        const targetReaderKind = siblingReaderKind ?? (sourceEntry?.pdfFileName ? 'pdf' : 'reflow');
        focusLinkedSegment(backlink.sourceEntryId, backlink.segmentUid, 'segment-notes');
        if (targetReaderKind === 'reflow') {
          setLinkedReflowSegmentByEntryId((current) => ({
            ...current,
            [backlink.sourceEntryId]: { requestKey: nextLinkedRequestKey(), segmentUid: backlink.segmentUid }
          }));
        } else {
          setLinkedPdfJumpByEntryId((current) => ({
            ...current,
            [backlink.sourceEntryId]: {
              kind: 'segment',
              pageIdx: Math.max(0, backlink.page - 1),
              requestKey: nextLinkedRequestKey(),
              segmentUid: backlink.segmentUid
            }
          }));
        }
        if (!siblingReaderKind) {
          onOpenSurface(
            { kind: targetReaderKind, entryId: backlink.sourceEntryId },
            pane === 'left' ? 'right' : 'left'
          );
        }
      };
      return (
        <SourceLinksSurface
          backlinks={backlinks}
          entryTitle={entry?.title ?? '条目'}
          linkedReaderKind={siblingReaderKind}
          onOpenEvidence={openBacklinkEvidence}
          onOpenNote={(backlink) =>
            onOpenSurface(
              backlink.noteTarget ? noteSurface(backlink.noteTarget, backlink.noteTitle) : backlink.noteEntryId ? { kind: 'note', entryId: backlink.noteEntryId, noteId: backlink.noteId } : { kind: 'library' },
              pane === 'left' ? 'right' : 'left'
            )
          }
        />
      );
    }
    const contentId = entryContentId(surface);
    if (contentId && 'entryId' in surface) {
      const siblingContentId = sibling ? entryContentId(sibling) : null;
      const siblingTabId = sibling && siblingContentId && 'entryId' in sibling
        ? `entry-content:${sibling.entryId}|${siblingContentId}`
        : null;
      const reader = renderEntryWorkspaceView(
        `entry-content:${surface.entryId}|${contentId}`,
        siblingTabId,
        true,
        pane,
        'segmentUid' in surface ? surface.segmentUid : undefined,
        surface.kind === 'segment-notes'
            ? surface.mode ?? 'note'
            : 'note',
        surfaceKey(surface),
        surface.kind === 'entry-overview' ? surface.editRequestId : undefined
      );
      const entry = entries.find((entry) => entry.id === surface.entryId);
      if (!entry || !['pdf', 'reflow', 'entry-overview'].includes(surface.kind)) return reader;
      const note = sibling?.kind === 'owned-note' ? noteBindings[noteTargetKey(sibling.target)] ?? undefined : undefined;
      // Keep the provider in place even while the paired note is loading or closing.
      return <ReadingSessionContext.Provider value={note ? { active: surfaceLayout.focusedPane === pane, onReady: () => undefined, note } : null}>{reader}</ReadingSessionContext.Provider>;
    }
    switch (surface.kind) {
      case 'empty':
        return <EmptyWorkspace onOpen={target => onOpenSurface(target, pane)} />;
      case 'new-tab':
        return <NewTabPage onChoose={destination => onReplaceNewTab(surface.id, destination)} />;
      case 'daily-dashboard':
        return <DailyDashboard key={workspaceRoot} root={workspaceRoot} status={status} entries={entries} active={surfaceLayout[pane]?.kind === 'daily-dashboard'}
          onOpenEntry={onOpenEntryExplorer} onRefreshCatalog={onRefreshParseStatus}
          onOpenLibrary={() => onOpenSurface({ kind: 'library' })} />;
      case 'ideation':
        return workspaceRoot ? <IdeationWorkspace key={workspaceRoot} root={workspaceRoot} entries={entries}
          trashedEntries={trashedEntries} onOpenTrash={onOpenTrash} onOpenEntry={onOpenEntryExplorer} onOpenSource={onOpenSourceLink} /> : <p className="p-4 text-sm text-muted-foreground">请先打开资料库。</p>;
      case 'relations':
        return <RelationsPage key={workspaceRoot} entries={entries} tags={tags} trashedEntries={trashedEntries}
          active={surfaceLayout[pane]?.kind === 'relations'}
          catalog={noteCatalog?.catalog ?? { notes: [], errors: [] }} loading={status === 'loading' || Boolean(noteCatalog?.loading)}
          error={status === 'error' ? '资料库读取失败，请在条目库检查工作区。' : noteCatalog?.error ?? null}
          onRefresh={() => noteCatalog?.refresh()} onBack={() => onOpenSurface({ kind: 'library' })}
          onOpen={node => {
            if (!node.available) return;
            if (node.tag) { markRelationOrigin({ kind: 'library' }); onOpenTagLibrary(node.tag.id); return; }
            const target = node.target ? noteSurface(node.target, node.title) : node.entry ? { kind: 'entry-overview' as const, entryId: node.entry.id } : null;
            if (target) { markRelationOrigin(target); onOpenSurface(target); }
          }} onSource={evidence => {
            if (!evidence.canLocate) return;
            markRelationOrigin({ kind: 'pdf', entryId: evidence.source.entry_id });
            onOpenSourceLink({ sourceEntryId: evidence.source.entry_id, page: evidence.source.page, segmentUid: evidence.source.segment_uid, originPane: pane });
          }} />;
      case 'library':
        return renderLibraryView(true);
      case 'settings':
        return <div className="h-full min-h-0 overflow-hidden">
          <Suspense fallback={<div className="px-4 py-3 text-sm text-muted-foreground" role="status">正在载入设置…</div>}>
            {renderSettingsPanel(surface)}
          </Suspense>
        </div>;
      case 'external-import':
        return workspaceRoot ? <OtherSourceImportPage key={workspaceRoot} root={workspaceRoot} scope={surfaceKey(surface)} requestedSource={surface.source} sourceRequestId={surface.navigationId} enabledSources={librarySourceSync?.enabledSources} onImported={onMineruImported} onOpenEntry={onOpenEntryExplorer} /> : <p className="p-4 text-sm text-muted-foreground">请先打开资料库。</p>;
      case 'create-entry':
        return <div className="h-full min-h-0 overflow-hidden">{renderCreateEntryPanel()}</div>;
      case 'mineru-client-guide':
        return <div data-guide="mineru-tutorial" role="region" aria-label="MinerU 客户端导入教程" tabIndex={0}
          className="h-full min-h-0 overflow-y-auto overscroll-contain"><MineruClientImportGuide /></div>;
      case 'field-editor':
        return <FieldEditorSurface key={workspaceRoot} root={workspaceRoot} />;
      case 'tag-editor':
        return <TagEditorPage standalone workspaceRoot={workspaceRoot} onOpenTrash={onOpenTrash} onRestoreTagArchive={onRestoreTagArchive} activeTag={activeTag} entries={entries} tags={tags} onCreateTagPath={onCreateTagPath} onDeleteTag={onDeleteTag} onRenameTag={onRenameTag} onSelectTag={(id) => { if (id) onOpenTagLibrary(id); else onSelectTag(null); }} />;
      default:
        return <EmptyPane />;
    }
  };
  const renderRetainedSurface = (
    surface: WorkspaceSurface,
    sibling: WorkspaceSurface | null,
    pane: WorkspacePaneId,
    activeSurface: boolean
  ) => {
    const key = surfaceKey(surface);
    const shouldMount =
      activeSurface || hasUnsavedSegmentEditors(key) || !isHeavyReaderSurface(surface) || !expiredHeavySurfaceKeys.has(key);
    return (
        <RelationReturnFrame visible={hasRelationsPage && relationOrigins.has(key)} onReturn={() => onOpenSurface({ kind: 'relations' })}>
          <ReadingStateRetention key={workspaceRoot} storageKey={surface.kind === 'pdf' || surface.kind === 'reflow' ? readingViewStorageKey(workspaceRoot, key) : undefined}>
            <ReadingViewSession surface={surface} workspaceRoot={workspaceRoot} active={activeSurface} linkMode={readerPreferences.readingLinkMode}>
            {shouldMount ? renderSurface(surface, sibling, pane) : null}
            </ReadingViewSession>
          </ReadingStateRetention>
        </RelationReturnFrame>
    );
  };
  const activePairing = surfaceLayout.right
    ? resolveWorkspaceSurfacePair(surfaceLayout.left, surfaceLayout.right)
    : null;
  return (
    <section
      className="app-editor"
      data-workspace-pair-relation={activePairing?.relation ?? 'single'}
    >
        <RecoveryCenter root={workspaceRoot} renderEditor={draft => {
          if (workspaceRoot && (draft.kind === 'daily-state' || draft.kind === 'todo')) return <RecoveryDailyEditor root={workspaceRoot} draft={draft} />;
          const surface = recoverySurface(draft);
          return renderSurface(surface.kind === 'entry-overview' ? { ...surface, editRequestId: draft.key } : surface, null, 'left');
        }} />
        <div className="m-0 h-full min-h-0 min-w-0">
          <div
            className={
              surfaceLayout.right
                ? `workspace-split is-split${isWorkspaceSplitResizing ? ' is-resizing' : ''}`
                : 'workspace-split'
            }
          >
            <WorkspaceSurfaceDeck layout={surfaceLayout} onFocus={onFocusSurface} renderSurface={renderRetainedSurface} />
            {surfaceLayout.right ? (
              <>
                <div
                  aria-label="调整分屏宽度"
                  className="workspace-pane-divider is-resizable"
                  style={{ gridColumn: 2, gridRow: 1 }}
                  role="separator"
                  tabIndex={0}
                  aria-orientation="vertical"
                  aria-valuemin={workspaceSplitMinimums?.left}
                  aria-valuenow={workspaceSplitLeftWidth ?? undefined}
                  onKeyDown={resizeWorkspaceSplitWithKeyboard}
                  onPointerDown={startWorkspaceSplitResize}
                />
                {workspaceSplitPreviewLeft !== null ? (
                  <div
                    aria-hidden="true"
                    className="workspace-split-resize-preview"
                    ref={workspaceSplitPreviewRef}
                    style={{ transform: `translate3d(${workspaceSplitPreviewLeft}px, 0, 0)` }}
                  />
                ) : null}
              </>
            ) : null}
          </div>
        </div>
    </section>
  );
}

function EmptyPane() {
  return (
    <div className="grid h-full min-h-0 place-items-center rounded-md border border-dashed bg-muted/25 text-sm text-muted-foreground">
      选择一个标签页
    </div>
  );
}

function parseEntryContentTab(tabId: string) {
  const prefix = 'entry-content:';
  if (!tabId.startsWith(prefix)) {
    return null;
  }

  const raw = tabId.slice(prefix.length);
  const separatorIndex = raw.indexOf('|');
  if (separatorIndex <= 0 || separatorIndex >= raw.length - 1) {
    return null;
  }

  return {
    contentId: raw.slice(separatorIndex + 1),
    entryId: raw.slice(0, separatorIndex)
  };
}

function FieldEditorSurface({ root }: { root: string | null }) {
  const [state, setState] = useState<{ definitions: FieldDefinition[]; error: string; loading: boolean }>({ definitions: [], error: '', loading: true });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!root) return;
    let active = true;
    setState({ definitions: [], error: '', loading: true });
    void readFieldDefinitions(root).then(definitions => { if (active) setState({ definitions, error: '', loading: false }); }).catch(() => { if (active) setState({ definitions: [], error: '无法读取属性定义，请重试。', loading: false }); });
    return () => { active = false; };
  }, [root, attempt]);
  const { definitions, error, loading } = state;
  const retry = () => setAttempt(value => value + 1);
  if (!root) return <p className="p-4 text-sm text-muted-foreground">请先打开资料库。</p>;
  if (loading) return <p className="p-4 text-sm text-muted-foreground">正在读取属性…</p>;
  if (error) return <div className="p-4 text-sm" role="alert">{error} <Button size="sm" variant="outline" onClick={retry}>重试</Button></div>;
  return <FieldDefinitionsPage root={root} definitions={definitions} />;
}

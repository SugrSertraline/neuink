import { useParserSource } from './useParserSource';
import { getLibraryViewTitle } from '@/modules/library/utils/libraryView';
import { useCloudSync } from './useCloudSync';
import { sameWorkspacePath } from '@/shared/lib/workspacePath';
import { SidebarBoundaryControl } from './SidebarBoundaryControl';
import { useLibrarySourceSync } from '@/modules/import/useLibrarySourceSync';
import { LibrarySourceReviewDialog } from '@/modules/import/LibrarySourceReviewDialog';
import { useLibrarySourceCatalog } from '@/modules/library/useLibrarySourceCatalog';
import { useAssistantContextState } from './useAssistantContextState';
import { fetchEntryPdf } from '@/shared/ipc/entryPdfApi';
import { Library, ListFilter, MessageSquare, PanelRight, Search, Settings } from 'lucide-react';
import { OnboardingGuide } from '@/modules/onboarding/OnboardingGuide';
import { ONBOARDING_GUIDE_VISIBLE } from '@/modules/onboarding/availability';
import { importOnboardingPaper } from '@/shared/ipc/onboardingApi';
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react';

import { Button } from '@/components/ui/button';
import { usePdfParseQueue } from '@/shared/hooks/usePdfParseQueue';
import { PdfParseQueuePanel } from '@/modules/library/components/PdfParseQueuePanel';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from '@/components/ui/empty';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from '@/components/ui/tooltip';
import {
  findSurfacePane,
  defaultEntryContentId,
  entryContentSurface,
  entryContentId,
  isEntryReadingView,
  noteSurface,
  sourceLinkSurfaceActions,
  surfaceKey,
  surfaceNoteTarget,
  workspaceSurfaceReducer,
  type WorkspaceSurfaceLayout,
  type WorkspacePaneId,
  type WorkspaceSurface
} from './workspaceSurface';
import { resolveEntrySidebarContext, resolveTagNoteSidebarContext } from './entrySidebarContext';
import { useWorkspaceSession } from './useWorkspaceSession';
import { useWorkspaceNavigation } from './useWorkspaceNavigation';
import { SidebarPanelSlot, WorkspaceSidebar } from './WorkspaceSidebar';
import { resolveSourceLinkSurface } from './workspaceSourceNavigation';
import { assistantEvidenceNavigation } from './assistantReplyNavigation';
import { localizeSciverseImages } from './sciverseRemoteImages';
import { TagNoteDetailsSidebar } from '../modules/notes/components/TagNoteDetailsSidebar';
import { sameTagEntries, startTagReadingActions, tagNoteOpenPane, tagReadingMoveTargets, tagReadingSurface } from './tagReadingNavigation';
import { SameTagSidebar } from '../modules/library/components/SameTagSidebar';
import { useSameTagContext } from './useSameTagContext';
import { WorkspaceNotesProvider } from '../modules/notes/WorkspaceNotesContext';
import { DailyProvider } from '../modules/daily/DailyContext';
import { DailySidebar } from '../modules/daily/DailySidebar';
import { NoteReviewProvider } from '../modules/assistant/review/NoteReviewContext';
import {
  resolveActiveActivityPanel,
  resolveLibrarySidebarMode,
  type SidePanel
} from './activityBarState';
import { WorkspaceTabsBar } from './WorkspaceTabsBar';
import { IdeationProvider } from '@/modules/ideation/IdeationContext';
import { CardDirectoryTrigger, CardWorkspace } from '@/modules/ideation/CardWorkspace';
import { useCardDirectory } from '@/modules/ideation/useCardDirectory';
import { IdeationSidebar } from '@/modules/ideation/IdeationSidebar';
import { assistantSurfaceContext } from './assistantSurfaceContext';
import { useBrowserTabRequests } from './useBrowserTabRequests';
import { planWorkspaceBrowserTab } from './workspaceBrowserTabs';
import type { NewTabDestination } from './NewTabPage';
import {
  getWorkspaceSplitMinimums,
  workspaceSplitLeftWidthFromRatio
} from './workspaceSplit';
import { AssistantPanel } from '../modules/assistant/components/AssistantPanel';
import type { PdfParseAction } from '../modules/library/components/PdfParseButton';
import { useResearchTasks } from '../modules/assistant/research/useResearchTasks';
import { RESEARCH_DOCK_ID, researchDockTask } from '../modules/assistant/research/researchTaskDock';
import type { AssistantComposerDraft } from '../modules/assistant/components/AssistantComposerEditor';
import type { SourceLinkOpenTarget } from '../modules/notes/editor/SourceLinkNode';
import {
  hasUnsavedMarkdownNote,
  saveMarkdownNotesForOwner,
  saveMarkdownNoteBeforeClose
} from '../modules/notes/editor/noteDirtyRegistry';
import { LibrarySidebar, type LibraryEntry, type LibraryView } from '../modules/library/components/LibrarySidebar';
import { isEntrySourceHidden, isSourceEntryVisible } from '../modules/library/utils/sourceVisibility';
import { buildTagPathById, collectDescendantTagIds } from '../modules/library/utils/tagTree';
import { hasUnsavedEntrySegmentEditors, saveSegmentEditorsBeforeClose, saveEntrySegmentEditorsBeforeCopy } from '../modules/reader/components/segmentEditorDirtyRegistry';
import { SourceLocalCopyProvider } from '../modules/import/SourceLocalCopyProvider';
import { ReaderPane } from '../modules/reader/components/ReaderPane';
import { hasUnsavedSurface, saveEditsBeforeWorkspaceChange } from './editSafety';
import { useSurfaceCloseGuard } from './useSurfaceCloseGuard';
import { useSidebarResize } from './useSidebarResize';
import { useUnsavedWindowCloseGuard } from './useUnsavedWindowCloseGuard';
import { UnsavedWindowDialog } from './UnsavedWindowDialog';
import { RecoveryCenter } from './useRecoveryCenter';
import { EditRecoveryRoot } from '@/shared/hooks/useFormRecovery';
import { recoverySurface, unsavedSurface } from './editRecoveryNavigation';
import type { PdfJumpRequest, SidePaneState, SidePaneTarget } from '../modules/reader/types';
import { SearchDialog } from '../modules/search/components/SearchDialog';
import { AssistantReplyActionsContext } from '../modules/assistant/components/AssistantReplyActionsContext';
import { ResearchPaperActionsProvider } from '../modules/assistant/components/ResearchPaperActions';
import { ActivityNavigation } from './ActivityNavigation';
import { AppearanceExit } from '../shared/components/AppearanceExit';
import { SearchPanel } from '../modules/search/components/SearchPanel';
import { useSearchIndexBuildStatus } from '../modules/search/hooks/useSearchIndexBuildStatus';
import { useSearchIndexStatus } from '../modules/search/hooks/useSearchIndexStatus';
import { JobStatusDock } from '../shared/components/JobStatusDock';
import { TitleBar } from '../shared/components/TitleBar';
import { useToast } from '../shared/hooks/useToast';
import { usePdfDropImport } from './usePdfDropImport';
import { usePdfDuplicateReview } from './usePdfDuplicateReview';
import { PdfDuplicateCancelledError, PdfDuplicateReviewContext } from '@/shared/lib/pdfDuplicate';
import { noteCatalogRefreshKey } from './noteCatalogRefreshKey';
import { useWorkspace } from '../shared/hooks/useWorkspace';
import { useWorkspaceJobs } from '../shared/hooks/useWorkspaceJobs';
import { getLocalBackgroundJobs, subscribeLocalBackgroundJobs } from '../shared/lib/localBackgroundJobs';
import { useAssistantTaskDock } from './useAssistantTaskDock';
import { workspaceTaskProjection } from './workspaceTaskProjection';
import { isRunningJob, recentBackgroundJobs } from '../shared/lib/backgroundJobs';
import { assistantErrorDiagnostic, formatAssistantError, readAssistantDebug, ASSISTANT_IMPORT_INCOMPLETE } from '../shared/lib/assistantDebug';
import {
  APP_THEME_STORAGE_KEY,
  APP_THEME_PRESETS,
  readStoredThemePreset,
  type AppThemePresetId
} from '../shared/lib/themePresets';
import {
  adjacentUiScale,
  applyUiScale,
  persistUiScale,
  readStoredUiScale,
  type UiScale
} from '../shared/lib/uiScale';
import {
  persistReaderPreferences,
  readStoredReaderPreferences,
  type ReaderPreferences
} from '../shared/lib/readerPreferences';
import { getEffectiveParserEndpoint } from '../shared/lib/parserSettings';
import {
  applyNoteProposal,
  isSciverseConversationSource,
  type Conversation,
  type ConversationSourceLink,
  type SciverseLibraryImportResult
} from '../shared/ipc/assistantApi';
import {
  prepareSciversePaperImport
} from '../modules/sciverse/api/sciverseApi';
import type {
  AssistantActiveNote,
  AssistantActiveSegment,
  AssistantActiveSurfaceSnapshot,
  AssistantContextAddOptions,
  AssistantContextInput,
  AssistantNoteProposal,
  AssistantEntryMetaProposal,
  AssistantTagProposal
} from '../shared/types/assistant';
import type {
  AnnotationCatalogRecord,
  Job,
  SearchHit
} from '../shared/ipc/workspaceApi';
import type { SourceLink } from '../shared/types/domain';
import { updateNote } from '../shared/ipc/workspaceApi';
import { saveSciverseNoteImage } from '../shared/ipc/sciverseImagesApi';
import { readAllSciversePaperContent } from './sciverseContent';

type PendingMarkdownNoteDelete = {
  entryId: string;
  noteId: string;
  openPaneCount: number;
  hasUnsavedChanges: boolean;
};

import {
  ACTIVE_PARSE_STATUSES,
  EMPTY_SIDE_PANE,
  LIBRARY_VIEW_STORAGE_KEY,
  PARSER_API_KEY_STORAGE_KEY,
  PARSER_ENDPOINT_STORAGE_KEY,
  PARSE_POLL_INTERVAL_MS,
  RECENT_READING_STORAGE_KEY,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_OPEN_STORAGE_KEY,
  SIDEBAR_WIDTH_STORAGE_KEY,
  SIDE_PANEL_STORAGE_KEY,
  WORKSPACE_SPLIT_WIDTH_STORAGE_KEY,
  WORKSPACE_SPLIT_RATIO_STORAGE_KEY,
  conversationToMarkdown,
  formatVectorStatus,
  getWorkspaceSplitContainerWidth,
  noteIdFromContentId,
  readStoredLibraryView,
  readStoredRecentReading,
  readStoredSidePanel,
  readStoredSidebarWidth,
  readStoredWorkspaceSplitLeftWidth,
  readStoredWorkspaceSplitRatio,
  toLibraryEntry
} from './appSupport';

function workspaceEntryPdfPath(root: string | null, entryId: string) {
  return root ? `${root.replace(/[\\/]+$/, '')}/entries/${entryId}/paper.pdf` : undefined;
}

function buildSciverseRemoteContentMarkdown(
  source: Extract<ConversationSourceLink, { provider: 'sciverse' }>,
  content: { text: string; truncated: boolean }
) {
  const metadata = [
    source.doi ? `DOI: ${source.doi}` : null,
    source.publication_year ? `发表年份: ${source.publication_year}` : null,
    source.venue ? `发表载体: ${source.venue}` : null,
    source.authors?.length ? `作者: ${source.authors.join(', ')}` : null,
    `Sciverse 文档 ID: ${source.doc_id}`
  ].filter(Boolean);
  const truncationNotice = content.truncated
    ? '\n\n> 注意：远程全文超过 256 个分页，已保存可获取范围内的内容。\n'
    : '';

  return `# ${source.title}\n\n${metadata.map((item) => `- ${item}`).join('\n')}\n\n---\n\n## 远程全文\n\n${content.text}${truncationNotice}`;
}

async function localizeSciverseRemoteImages({
  entryId, markdown, noteId, root
}: {
  entryId: string;
  markdown: string;
  noteId: string;
  root: string;
}) {
  return localizeSciverseImages(markdown, async (reference) =>
    (await saveSciverseNoteImage({ entryId, noteId, root, reference })).markdown_path);
}

export function App() {
  const duplicateReview = usePdfDuplicateReview();
  const workspace = useWorkspace(duplicateReview.confirm);
  useCloudSync(workspace.root, workspace.status === 'ready', root => openSyncIssues(root));
  const librarySourceSync = useLibrarySourceSync(workspace.root, workspace.status === 'ready', workspace.refreshEntries);
  const librarySourceCatalog = useLibrarySourceCatalog(workspace.root, workspace.entries);
  const [hiddenActionEntryId, setHiddenActionEntryId] = useState<string | null>(null);
  const hiddenActionPending = useRef(false);
  const [sourceReviewOpen, setSourceReviewOpen] = useState(false);
  const autoReviewedRoots = useRef(new Set<string>());
  useEffect(() => {
    if (workspace.status !== 'ready' && workspace.root) autoReviewedRoots.current.delete(workspace.root);
  }, [workspace.root, workspace.status]);
  useEffect(() => {
    if (!workspace.root || librarySourceSync.root !== workspace.root || librarySourceSync.running || librarySourceSync.scanVersion === 0) return;
    if (librarySourceSync.changes.length === 0 && librarySourceSync.issues.length === 0 && !librarySourceSync.error && !librarySourceSync.truncated) return;
    if (autoReviewedRoots.current.has(workspace.root)) return;
    autoReviewedRoots.current.add(workspace.root);
    setSourceReviewOpen(true);
  }, [workspace.root, librarySourceSync.root, librarySourceSync.running, librarySourceSync.scanVersion, librarySourceSync.changes.length, librarySourceSync.issues.length, librarySourceSync.error, librarySourceSync.truncated]);
  const sourceSyncForLibrary = { ...librarySourceSync, review: () => setSourceReviewOpen(true) };
  const sourceAlertCount = librarySourceSync.changes.length + librarySourceSync.issues.length + (librarySourceSync.error ? 1 : 0) + (librarySourceSync.truncated ? 1 : 0);
  const onboardingRootRef = useRef(workspace.root);
  onboardingRootRef.current = workspace.root;
  const { dismiss, notify } = useToast();
  const sciverseImportTasksRef = useRef(
    new Map<string, Promise<SciverseLibraryImportResult>>()
  );
  const [sciverseBackgroundJobs, setSciverseBackgroundJobs] = useState<Job[]>([]);
  const [mineruEndpoint, setMineruEndpoint] = useParserSource();
  const [parserApiKey, setParserApiKey] = useState(() => {
    if (typeof window === 'undefined') {
      return '';
    }
    return window.localStorage.getItem(PARSER_API_KEY_STORAGE_KEY) ?? '';
  });
  const [surfaceLayout, dispatchSurface] = useWorkspaceSession({
    root: workspace.root, status: workspace.status, entries: workspace.entries, tags: workspace.tags,
    onSaveError: () => notify({ tone: 'danger', title: '阅读会话未能保存', description: '当前阅读不受影响，但下次打开时可能无法恢复。' })
  });
  const cardDirectory = useCardDirectory(workspace.root, Boolean(surfaceLayout.right));
  const [workspaceSplitLeftWidth, setWorkspaceSplitLeftWidth] = useState<number | null>(
    readStoredWorkspaceSplitLeftWidth
  );
  useBrowserTabRequests(surfaceLayout, dispatchSurface, reason => notify({
    tone: 'danger', title: reason === 'limit' ? '网页标签已达上限' : '无法打开链接',
    description: reason === 'limit' ? '最多同时打开 8 个网页，请先关闭一个网页标签后重试。' : '只支持有效的外部 HTTP(S) 网页地址。'
  }));
  const appShellRef = useRef<HTMLElement | null>(null);
  const workspaceSplitPreviewWidthRef = useRef<number | null>(workspaceSplitLeftWidth);
  const workspaceSplitInitialWidthRef = useRef(workspaceSplitLeftWidth);
  const workspaceSplitDesiredRatioRef = useRef<number | null>(readStoredWorkspaceSplitRatio());
  const [activeContentByEntryId, setActiveContentByEntryId] = useState<Record<string, string | null>>({});
  const [sidePane, setSidePane] = useState<SidePaneState>(EMPTY_SIDE_PANE);
  const [markdownNoteRefreshById, setMarkdownNoteRefreshById] = useState<Record<string, number>>({});
  const [pdfJumpByEntryId, setPdfJumpByEntryId] = useState<Record<string, PdfJumpRequest | null>>({});
  const [pdfReaderReloadByEntryId, setPdfReaderReloadByEntryId] = useState<Record<string, number>>({});
  const [libraryView, setLibraryView] = useState<LibraryView>(readStoredLibraryView);
  const [libraryFilterResetKey, setLibraryFilterResetKey] = useState(0);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [librarySection, setLibrarySection] = useState<'papers' | 'notes'>('papers');
  const { assistantContext, setAssistantContext, replaceAssistantContext } = useAssistantContextState();
  const [assistantComposerDraft, setAssistantComposerDraft] =
    useState<AssistantComposerDraft | null>(null);
  const [activeAssistantSegment, setActiveAssistantSegment] =
    useState<AssistantActiveSegment | null>(null);
  const [assistantDraftQuestion, setAssistantDraftQuestion] = useState<string | null>(null);
  const [sidePanel, setSidePanel] = useState<SidePanel>(readStoredSidePanel);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [recentReadingEntryIds, setRecentReadingEntryIds] = useState<string[]>(readStoredRecentReading);
  const [sidebarWidth, setSidebarWidth] = useState(() => readStoredSidebarWidth());
  const { previewRef: sidebarResizePreviewRef, effectiveWidth: effectiveSidebarWidth, maxWidth: sidebarMaxWidth,
    onPointerDown: startSidebarResize, onKeyDown: resizeSidebarWithKeyboard, observeContainer: observeSidebarContainer } = useSidebarResize({
    onCollapse: () => setSidebarOpen(false),
    width: sidebarWidth, min: SIDEBAR_MIN_WIDTH, max: SIDEBAR_MAX_WIDTH, enabled: sidebarOpen, containerRef: appShellRef,
    liveResize: surfaceLayout.left.kind === 'browser' || surfaceLayout.right?.kind === 'browser',
    onCommit: next => { setSidebarWidth(next); window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(next)); }
  });
  const [themePreset, setThemePreset] = useState<AppThemePresetId>(readStoredThemePreset);
  const [uiScale, setUiScale] = useState<UiScale>(readStoredUiScale);
  const [readerPreferences, setReaderPreferences] = useState<ReaderPreferences>(
    readStoredReaderPreferences
  );
  const [searchDialogOpen, setSearchDialogOpen] = useState(false);
  const [pendingMarkdownNoteDelete, setPendingMarkdownNoteDelete] =
    useState<PendingMarkdownNoteDelete | null>(null);
  const parseRefreshDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const parserErrorToastRef = useRef<{ message: string; id: string } | null>(null);
  const pendingMarkdownDeleteRef = useRef(new Set<string>());
  const pdfJumpCounter = useRef(0);
  const tagPathById = useMemo(() => buildTagPathById(workspace.tags), [workspace.tags]);
  const entries = useMemo(
    () => workspace.entries.map((entry) => ({ ...toLibraryEntry(entry, tagPathById), sourceInfo: librarySourceCatalog.sources[entry.id] })),
    [tagPathById, workspace.entries, librarySourceCatalog.sources]
  );
  const sidebarEntries = useMemo(() => entries.filter(entry => {
    const source = librarySourceCatalog.sources[entry.id];
    return !isEntrySourceHidden(source) && isSourceEntryVisible(source, librarySourceSync.enabledSources ?? { zotero: true, mineru: true });
  }), [entries, librarySourceCatalog.sources, librarySourceSync.enabledSources]);
  const taskEntryTitles = useMemo(() => Object.fromEntries(workspace.entries.map(entry => [entry.id, entry.title])), [workspace.entries]);
  const parseQueue = usePdfParseQueue(workspace.status === 'ready' ? workspace.root : null,
    mineruEndpoint, parserApiKey,
    workspace.entries.map(entry => `${entry.id}:${entry.pdf?.parse.status}`).join('|'),
    () => workspace.refreshEntries());
  const [mineruDrop, setMineruDrop] = useState<{ path: string; nonce: number } | null>(null);
  const pdfDropImport = usePdfDropImport({
    workspaceRoot: workspace.root,
    workspaceReady: workspace.status === 'ready',
    parserEndpoint: mineruEndpoint,
    parserApiKey,
    createEntry: workspace.createLibraryEntry,
    onMineruSourceDrop: (path) => {
      setMineruDrop({ path, nonce: Date.now() });
      dispatchSurface({ type: 'open', surface: { kind: 'create-entry' } });
    },
    notify,
    dismiss
  });
  const hasActiveParseTasks = useMemo(
    () =>
      workspace.entries.some((entry) => {
        const parse = entry.pdf?.parse;
        return Boolean(parse?.task_id && ACTIVE_PARSE_STATUSES.has(parse.status));
      }),
    [workspace.entries]
  );
  const { searchIndexBuildStatus: vectorBuildStatus } = useSearchIndexBuildStatus({
    enabled: workspace.status === 'ready',
    root: workspace.root
  });
  const vectorStatusRefreshKey = [
    workspace.entries.length,
    workspace.isParsingPdf,
    workspace.isRefreshingParseStatus,
    vectorBuildStatus?.updated_at_ms ?? 0
  ].join(':');
  const { searchIndexError: vectorIndexError, searchIndexStatus: vectorIndexStatus } =
    useSearchIndexStatus({
      enabled: workspace.status === 'ready',
      refreshKey: vectorStatusRefreshKey,
      root: workspace.root
    });
  const vectorStatusText = useMemo(
    () => formatVectorStatus(vectorIndexStatus, vectorIndexError, vectorBuildStatus),
    [vectorBuildStatus, vectorIndexError, vectorIndexStatus]
  );
  const { jobs: recentJobs } = useWorkspaceJobs(workspace.root);
  const localBackgroundJobs = useSyncExternalStore(subscribeLocalBackgroundJobs, getLocalBackgroundJobs);
  const showAssistantTasks = useCallback(() => { setSidePanel('assistant'); setSidebarOpen(true); }, []);
  const assistantTaskDock = useAssistantTaskDock(workspace.root, showAssistantTasks);
  const researchModel = useResearchTasks(workspace.root);
  const [researchOpenRequest, setResearchOpenRequest] = useState(0);
  const dockTasks = useMemo(() => [...assistantTaskDock.tasks, ...researchDockTask(researchModel.status, researchModel.tasks)], [assistantTaskDock.tasks, researchModel.status, researchModel.tasks]);
  const scopedSciverseJobs = useMemo(() => sciverseBackgroundJobs.filter(job => job.scope?.root === workspace.root),
    [sciverseBackgroundJobs, workspace.root]);
  const visibleBackgroundJobs = useMemo(
    () => workspaceTaskProjection(workspace.root, [...scopedSciverseJobs, ...recentJobs, ...localBackgroundJobs],
      parseQueue.queue, parseQueue.configured, vectorBuildStatus, pdfDropImport.progress),
    [workspace.root, recentJobs, scopedSciverseJobs, localBackgroundJobs, parseQueue.queue, parseQueue.configured, vectorBuildStatus, pdfDropImport.progress]
  );
  const activeBackgroundJobCount = visibleBackgroundJobs.filter(isRunningJob).length;
  const prepareWorkspaceChange = useCallback(async () => {
    if (activeBackgroundJobCount > 0) {
      throw new Error('当前仍有论文添加、解析、索引或翻译任务运行。请等待任务完成后再切换工作区。');
    }
    await saveEditsBeforeWorkspaceChange();
  }, [activeBackgroundJobCount]);
  const resetWorkspaceUi = useCallback(() => {
    setActiveContentByEntryId({});
    setSidePane(EMPTY_SIDE_PANE);
    setMarkdownNoteRefreshById({});
    setPdfJumpByEntryId({});
    setPdfReaderReloadByEntryId({});
    setActiveTag(null);
    setLibrarySection('papers');
    setAssistantContext({ items: [] });
    setAssistantComposerDraft(null);
    setActiveAssistantSegment(null);
    setAssistantDraftQuestion(null);
    setSearchDialogOpen(false);
    setRecentReadingEntryIds([]);
    window.localStorage.removeItem(RECENT_READING_STORAGE_KEY);
  }, []);
  const switchWorkspace = useCallback(async (root: string) => {
    await workspace.switchWorkspaceRoot(root);
    resetWorkspaceUi();
  }, [resetWorkspaceUi, workspace.switchWorkspaceRoot]);
  const createWorkspace = useCallback(async (root: string) => {
    await workspace.createWorkspaceRoot(root);
    resetWorkspaceUi();
  }, [resetWorkspaceUi, workspace.createWorkspaceRoot]);
  const openDefaultWorkspace = useCallback(async () => {
    await workspace.resetWorkspaceToDefault();
    resetWorkspaceUi();
  }, [resetWorkspaceUi, workspace.resetWorkspaceToDefault]);
  const shellStyle = useMemo(
    () =>
      ({
        '--app-sidebar-width': effectiveSidebarWidth + 'px',
        ...((workspaceSplitPreviewWidthRef.current ?? workspaceSplitLeftWidth) !== null
          ? { '--app-workspace-left-width': (workspaceSplitPreviewWidthRef.current ?? workspaceSplitLeftWidth) + 'px' }
          : {})
      }) as CSSProperties,
    [effectiveSidebarWidth, workspaceSplitLeftWidth]
  );

  const previewWorkspaceSplitLeft = useCallback((width: number) => {
    workspaceSplitPreviewWidthRef.current = width;
    appShellRef.current?.style.setProperty('--app-workspace-left-width', `${width}px`);
  }, []);

  const prepareWorkspaceSplit = useCallback((rightSurface: WorkspaceSurface) => {
    if (surfaceLayout.right) {
      return;
    }
    const containerWidth = getWorkspaceSplitContainerWidth();
    const minimums = getWorkspaceSplitMinimums(surfaceLayout.left, rightSurface);
    const desiredRatio = workspaceSplitDesiredRatioRef.current ??
      workspaceSplitLeftWidthFromRatio(
        (workspaceSplitLeftWidth ?? containerWidth / 2) / containerWidth,
        containerWidth,
        minimums
      ) / containerWidth;
    const nextWidth = workspaceSplitLeftWidthFromRatio(desiredRatio, containerWidth, minimums);
    if (workspaceSplitDesiredRatioRef.current === null) {
      workspaceSplitDesiredRatioRef.current = desiredRatio;
      window.localStorage.setItem(WORKSPACE_SPLIT_RATIO_STORAGE_KEY, String(desiredRatio));
    }
    workspaceSplitPreviewWidthRef.current = nextWidth;
    setWorkspaceSplitLeftWidth(nextWidth);
  }, [surfaceLayout.left, surfaceLayout.right, workspaceSplitLeftWidth]);

  const selectSidePanel = useCallback((panel: SidePanel) => {
    setSidePanel(panel);
    setSidebarOpen(true);
  }, []);
  const notifyBlockedWorkspaceMove = useCallback(() => notify({
    tone: 'default', title: '请先保存当前修改',
    description: '跨分屏移动会重新打开编辑器，请先保存或放弃当前修改。'
  }), [notify]);
  const openWorkspaceSurface = useWorkspaceNavigation({
    layout: surfaceLayout, dispatch: dispatchSurface, prepareSplit: prepareWorkspaceSplit,
    onSelectPage: selectSidePanel,
    onBlockedMove: notifyBlockedWorkspaceMove
  });

  useEffect(() => {
    const split = document.querySelector('.workspace-split');
    if (!(split instanceof HTMLElement)) {
      return undefined;
    }

    const restorePreferredSplitWidth = () => {
      const containerWidth = split.getBoundingClientRect().width;
      if (containerWidth <= 0 || !surfaceLayout.right) {
        return;
      }
      const minimums = getWorkspaceSplitMinimums(surfaceLayout.left, surfaceLayout.right);
      const desiredRatio = workspaceSplitDesiredRatioRef.current ??
        workspaceSplitLeftWidthFromRatio(
          (workspaceSplitInitialWidthRef.current ?? containerWidth / 2) / containerWidth,
          containerWidth,
          minimums
        ) / containerWidth;
      if (workspaceSplitDesiredRatioRef.current === null) {
        workspaceSplitDesiredRatioRef.current = desiredRatio;
        window.localStorage.setItem(WORKSPACE_SPLIT_RATIO_STORAGE_KEY, String(desiredRatio));
      }
      const nextWidth = workspaceSplitLeftWidthFromRatio(desiredRatio, containerWidth, minimums);
      workspaceSplitPreviewWidthRef.current = nextWidth;
      appShellRef.current?.style.setProperty('--app-workspace-left-width', `${nextWidth}px`);
      setWorkspaceSplitLeftWidth(current => current === nextWidth ? current : nextWidth);
    };

    restorePreferredSplitWidth();
    let resizeTimer: number | null = null;
    const schedulePreferredSplitWidth = () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      // Native window restoration reports intermediate WebView widths. Keep
      // the last paper/chat ratio until the new window geometry settles.
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        restorePreferredSplitWidth();
      }, 180);
    };
    const observer = new ResizeObserver(schedulePreferredSplitWidth);
    observer.observe(split);
    window.addEventListener('focus', schedulePreferredSplitWidth);
    return () => {
      observer.disconnect();
      window.removeEventListener('focus', schedulePreferredSplitWidth);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
    };
  }, [surfaceLayout.left, surfaceLayout.right]);

  const trashedEntries = useMemo(
    () => workspace.trashedEntries.map((entry) => ({ ...toLibraryEntry(entry, tagPathById), sourceInfo: librarySourceCatalog.sources[entry.id] })),
    [tagPathById, workspace.trashedEntries, librarySourceCatalog.sources]
  );
  const selectedEntry = useMemo(
    () => (workspace.selectedEntry ? toLibraryEntry(workspace.selectedEntry, tagPathById) : null),
    [tagPathById, workspace.selectedEntry]
  );
  const focusedSurface = surfaceLayout.focusedPane === 'right' && surfaceLayout.right
    ? surfaceLayout.right
    : surfaceLayout.left;
  const directoryEntry = isEntryReadingView(focusedSurface)
    ? entries.find(entry => entry.id === focusedSurface.entryId)
    : undefined;
  const activeActivityPanel = resolveActiveActivityPanel({
    focusedSurfaceKind: focusedSurface.kind,
    sidebarOpen,
    sidePanel
  });
  const { entry: activeEntry, note: activeAssistantNote, segment: activeAssistantSegmentForPanel, surface: activeAssistantSurface } = useMemo(
    () => assistantSurfaceContext(surfaceLayout, entries, activeAssistantSegment), [surfaceLayout, entries, activeAssistantSegment]);
  const sidebarContext = resolveEntrySidebarContext(surfaceLayout, { entryId: workspace.selectedEntryId, tagId: activeTag });
  const sidebarNote = resolveTagNoteSidebarContext(surfaceLayout);
  const sidebarEntry = sidebarContext ? entries.find((entry) => entry.id === sidebarContext.entryId) ?? null : null;
  const librarySidebarMode = resolveLibrarySidebarMode(sidePanel, Boolean(sidebarEntry), Boolean(sidebarNote));
  const readingContext = useSameTagContext(workspace.root, surfaceLayout, entries, workspace.tags, activeTag, sidebarOpen && sidePanel === 'same-tag' && workspace.status === 'ready');
  const sameTagId = readingContext.tagId;
  const activeContentId = entryContentId(focusedSurface);
  const openContentTabs = [];


  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    document.documentElement.dataset.theme = themePreset;
  }, [themePreset]);

  useEffect(() => {
    persistUiScale(uiScale);
    let layoutRefreshFrame: number | null = null;
    void applyUiScale(uiScale)
      .then(() => {
        layoutRefreshFrame = window.requestAnimationFrame(() => {
          layoutRefreshFrame = null;
          window.dispatchEvent(new Event('neuink:reader-surface-change'));
        });
      })
      .catch((caught) => {
        console.error('Failed to apply UI scale', caught);
      });
    return () => {
      if (layoutRefreshFrame !== null) {
        window.cancelAnimationFrame(layoutRefreshFrame);
      }
    };
  }, [uiScale]);

  useEffect(() => {
    const handleUiScaleShortcut = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      if (event.key === '0') {
        event.preventDefault();
        setUiScale(1);
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        setUiScale((current) => adjacentUiScale(current, -1));
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        setUiScale((current) => adjacentUiScale(current, 1));
      }
    };
    window.addEventListener('keydown', handleUiScaleShortcut);
    return () => window.removeEventListener('keydown', handleUiScaleShortcut);
  }, []);

  useEffect(() => {
    window.localStorage.setItem(SIDEBAR_OPEN_STORAGE_KEY, sidebarOpen ? '1' : '0');
    window.localStorage.setItem(SIDE_PANEL_STORAGE_KEY, sidePanel);
  }, [sidebarOpen, sidePanel]);

  useEffect(() => {
    window.localStorage.setItem(LIBRARY_VIEW_STORAGE_KEY, libraryView);
  }, [libraryView]);

  useEffect(() => {
    if (libraryView === 'hidden' && librarySourceSync.scanVersion > 0 && !librarySourceSync.enabledSources?.zotero && !librarySourceSync.enabledSources?.mineru) setLibraryView('all');
  }, [libraryView, librarySourceSync.scanVersion, librarySourceSync.enabledSources?.zotero, librarySourceSync.enabledSources?.mineru]);

  useEffect(() => {
    const viewedEntryIds = [surfaceLayout.left, surfaceLayout.right]
      .flatMap((surface) => surface && 'entryId' in surface ? [surface.entryId] : []);
    if (viewedEntryIds.length === 0) return;
    setRecentReadingEntryIds((current) => {
      const next = [...viewedEntryIds.reverse(), ...current.filter((id) => !viewedEntryIds.includes(id))].slice(0, 20);
      window.localStorage.setItem(RECENT_READING_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, [surfaceLayout.left, surfaceLayout.right]);

  const updateReaderPreferences = useCallback((nextPreferences: ReaderPreferences) => {
    persistReaderPreferences(nextPreferences);
    setReaderPreferences(nextPreferences);
  }, []);

  useEffect(() => {
    const message = workspace.error?.trim() ?? '';
    const isParserError =
      message.toLowerCase().includes('parser') ||
      message.toLowerCase().includes('parse') ||
      message.toLowerCase().includes('解析');
    const currentToast = parserErrorToastRef.current;

    if (!message || !isParserError) {
      if (currentToast) {
        dismiss(currentToast.id);
        parserErrorToastRef.current = null;
      }
      return;
    }

    if (currentToast?.message === message) {
      return;
    }

    if (currentToast) {
      dismiss(currentToast.id);
    }

    const id = notify({
      durationMs: Infinity,
      tone: 'danger',
      title: '解析请求失败',
      description: message
    });
    parserErrorToastRef.current = { id, message };
  }, [dismiss, notify, workspace.error]);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }

    const handleContextMenu = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        event.preventDefault();
        return;
      }

      if (target.closest('[data-allow-context-menu="true"]')) {
        return;
      }

      event.preventDefault();
    };

    document.addEventListener('contextmenu', handleContextMenu, true);
    return () => document.removeEventListener('contextmenu', handleContextMenu, true);
  }, []);

  const openCreateEntryTab = () => {
    dispatchSurface({ type: 'open', surface: { kind: 'create-entry' } });
  };
  const importNavigationNonce = useRef(0);
  const replaceNewTab = (id: string, destination: NewTabDestination) => {
    let surface: WorkspaceSurface;
    if (destination === 'browser') {
      const result = planWorkspaceBrowserTab(surfaceLayout, { type: 'openBrowser', id: crypto.randomUUID() });
      if (result.status !== 'open') {
        if (result.status === 'limit') notify({ tone: 'danger', title: '网页标签已达上限', description: '最多同时打开 8 个网页，请先关闭一个网页标签后重试。' });
        return;
      }
      surface = result.surface;
    } else if (destination === 'zotero' || destination === 'mineru') {
      surface = { kind: 'external-import', source: destination, navigationId: String(++importNavigationNonce.current) };
    } else {
      surface = { kind: destination };
    }
    dispatchSurface({ type: 'replaceNewTab', key: `new-tab:${id}`, surface });
  };
  const openMineruClientGuideTab = () => {
    dispatchSurface({ type: 'open', surface: { kind: 'mineru-client-guide' } });
  };

  const settingsNavigationNonce = useRef(0);
  const openSetting = (id: string) => {
    dispatchSurface({ type: 'open', surface: { kind: 'settings', target: { id, nonce: ++settingsNavigationNonce.current } } });
  };
  const openSyncIssues = (root: string) => {
    if (!workspace.root || !sameWorkspacePath(root, workspace.root)) {
      notify({ title: '请先切换到对应资料库', description: '这条同步记录属于其他资料库，未自动切换当前资料。' });
      return;
    }
    openSetting('data-cloud-sync');
  };
  const pdfParseAction: PdfParseAction = {
    configured: Boolean(mineruEndpoint.trim()),
    disabled: workspace.status !== 'ready' || !workspace.root,
    onStart: entryId => workspace.startQueuedPdfParseForEntry(entryId, mineruEndpoint, parserApiKey),
    onConfigure: () => openSetting('parser-zip')
  };
  const openSettingsTab = () => {
    dispatchSurface({ type: 'open', surface: { kind: 'settings' } });
  };

  const openActivityPage = (page: 'library' | 'daily-dashboard' | 'settings', pane?: WorkspacePaneId) => {
    openWorkspaceSurface({ kind: page }, pane);
  };

  const openTagEditorTab = () => {
    dispatchSurface({ type: 'open', surface: { kind: 'tag-editor' } });
  };

  const openEntryContentTab = (
    entryId: string,
    contentId: string,
    pane?: WorkspacePaneId,
    origin?: { contextTagId?: string }
  ) => {
    const surface = entryContentSurface(entryId, contentId, origin?.contextTagId);
    if (!openWorkspaceSurface(surface, pane)) {
      return;
    }
    if (workspace.selectedEntryId !== entryId) {
      workspace.setSelectedEntryId(entryId);
    }
    setActiveContentByEntryId((current) =>
      current[entryId] === contentId ? current : { ...current, [entryId]: contentId }
    );
    if (contentId !== 'pdf') {
      setActiveAssistantSegment((current) =>
        current?.entryId === entryId ? null : current
      );
    }
  };

  const openEntryTab = (entryId: string, explicitContentId?: 'overview') => {
    const target = entries.find((entry) => entry.id === entryId) ?? null;
    if (!target) {
      return;
    }

    // Opening content must not replace the user's search, conversation or library navigation.
    const contentId = explicitContentId ?? defaultEntryContentId(target, readerPreferences.openEntryPdfByDefault);
    openEntryContentTab(entryId, contentId, undefined, { contextTagId: activeTag ?? undefined });
  };

  const openEntryTabToRight = (entryId: string) => {
    const target = entries.find((entry) => entry.id === entryId) ?? null;
    const contentId = target
      ? defaultEntryContentId(target, readerPreferences.openEntryPdfByDefault)
      : null;
    if (!contentId) {
      workspace.setSelectedEntryId(entryId);
      return;
    }

    openEntryContentTab(entryId, contentId, 'right', { contextTagId: activeTag ?? undefined });
  };

  const openEntryContentTabToRight = (entryId: string, contentId: string) => {
    openEntryContentTab(entryId, contentId, 'right', sidebarContext?.entryId === entryId ? sidebarContext : undefined);
  };

  const clearEntryUiState = (entryId: string) => {
    setActiveContentByEntryId((current) => {
      const next = { ...current };
      delete next[entryId];
      return next;
    });
    setSidePane((current) =>
      current.target?.kind === 'markdown-note' && current.target.entryId === entryId
        ? { ...current, target: null }
        : current
    );
    setPdfJumpByEntryId((current) => {
      const next = { ...current };
      delete next[entryId];
      return next;
    });
    setMarkdownNoteRefreshById((current) => {
      const next = { ...current };
      for (const key of Object.keys(next)) {
        if (key.startsWith(entryId + ':')) {
          delete next[key];
        }
      }
      return next;
    });
  };

  const resizeWorkspaceSplitLeft = (width: number) => {
    workspaceSplitPreviewWidthRef.current = width;
    setWorkspaceSplitLeftWidth(width);
    if (typeof window !== 'undefined') {
      const containerWidth = getWorkspaceSplitContainerWidth();
      if (containerWidth > 0) {
        const ratio = width / containerWidth;
        workspaceSplitDesiredRatioRef.current = ratio;
        window.localStorage.setItem(WORKSPACE_SPLIT_RATIO_STORAGE_KEY, String(ratio));
      }
      window.localStorage.setItem(WORKSPACE_SPLIT_WIDTH_STORAGE_KEY, String(width));
    }
  };

  const selectEntryContent = (contentId: string) => {
    if (!sidebarContext) {
      return;
    }

    openEntryContentTab(sidebarContext.entryId, contentId, sidebarContext.pane, sidebarContext);
  };

  const openSidePaneMarkdownNote = (target: SidePaneTarget) => {
    setSidePane((current) => ({
      ...current,
      requestKey: current.requestKey + 1,
      target
    }));
  };

  const closeSidePane = () => {
    setSidePane((current) => ({
      ...current,
      target: null
    }));
  };

  const toggleSidePanePinned = () => {
    setSidePane((current) => ({
      ...current,
      pinned: !current.pinned
    }));
  };

  const openMarkdownInPdfPane = (entryId: string, noteId: string, origin?: { contextTagId?: string }) => {
    const target = entries.find((entry) => entry.id === entryId);
    if (!target?.pdfFileName) {
      return;
    }
    openEntryContentTab(entryId, 'pdf', 'left', origin);
    openEntryContentTab(entryId, 'note:' + noteId, 'right', origin);
  };

  const createMarkdownNote = async () => {
    const targetEntryId = sidebarContext?.entryId ?? workspace.selectedEntryId;
    if (!targetEntryId) {
      return;
    }
    const updated = await workspace.createMarkdownNote(targetEntryId, '未命名笔记');
    if (!updated) {
      return;
    }
    const note = updated.contents[updated.contents.length - 1];
    if (note?.kind === 'note') {
      openEntryContentTab(updated.id, 'note:' + note.note_id, sidebarContext?.pane, sidebarContext ?? undefined);
    }
  };

  const deleteMarkdownNoteNow = async (entryId: string, noteId: string) => {
    pendingMarkdownDeleteRef.current.delete(entryId + ':' + noteId);
    const updated = await workspace.deleteMarkdownNote(entryId, noteId);
    if (!updated) {
      return;
    }

    const deletedContentId = 'note:' + noteId;
    dispatchSurface({ type: 'removeNote', entryId, noteId });
    const nextNote = updated.contents.find((content) => content.kind === 'note') ?? null;
    const nextContentId = updated.pdf
      ? 'pdf'
      : nextNote
        ? 'note:' + nextNote.note_id
        : null;

    setActiveContentByEntryId((current) => {
      if (current[entryId] !== deletedContentId) {
        return current;
      }
      return { ...current, [entryId]: nextContentId };
    });
    if (nextContentId) {
      const nextSurface = entryContentSurface(entryId, nextContentId);
      if ('entryId' in surfaceLayout.left && surfaceLayout.left.entryId === entryId && entryContentId(surfaceLayout.left) === deletedContentId) {
        dispatchSurface({ type: 'open', pane: 'left', surface: nextSurface });
      }
      if (surfaceLayout.right && 'entryId' in surfaceLayout.right && surfaceLayout.right.entryId === entryId && entryContentId(surfaceLayout.right) === deletedContentId) {
        dispatchSurface({ type: 'open', pane: 'right', surface: nextSurface });
      }
    }
    setSidePane((current) =>
      current.target?.kind === 'markdown-note' &&
      current.target.entryId === entryId &&
      current.target.noteId === noteId
        ? { ...current, target: null }
        : current
    );
    notify({
      durationMs: 2000,
      tone: 'success',
      title: '笔记已移到回收站',
      description: nextContentId === 'pdf' ? '已切回 PDF，可从条目回收站恢复。' : '可从条目回收站恢复。'
    });
  };

  const deleteMarkdownNote = (entryId: string, noteId: string) => {
    const key = entryId + ':' + noteId;
    if (pendingMarkdownDeleteRef.current.has(key)) {
      return;
    }

    const openPaneCount = [surfaceLayout.left, surfaceLayout.right]
      .filter((surface): surface is Extract<WorkspaceSurface, { kind: 'note' }> =>
        surface !== null && surface.kind === 'note' && surface.entryId === entryId && surface.noteId === noteId
      ).length;
    const hasUnsavedChanges = hasUnsavedMarkdownNote(entryId, noteId);
    if (openPaneCount > 0 || hasUnsavedChanges) {
      setPendingMarkdownNoteDelete({ entryId, noteId, openPaneCount, hasUnsavedChanges });
      return;
    }

    pendingMarkdownDeleteRef.current.add(key);
    void deleteMarkdownNoteNow(entryId, noteId).catch(() => pendingMarkdownDeleteRef.current.delete(key));
  };

  const confirmMarkdownNoteDelete = () => {
    if (!pendingMarkdownNoteDelete) return;
    const { entryId, noteId } = pendingMarkdownNoteDelete;
    setPendingMarkdownNoteDelete(null);
    pendingMarkdownDeleteRef.current.add(entryId + ':' + noteId);
    void deleteMarkdownNoteNow(entryId, noteId).catch(() => {
      pendingMarkdownDeleteRef.current.delete(entryId + ':' + noteId);
    });
  };

  const reloadPdfReaders = useCallback(
    (entryIds: string[]) => {
      if (entryIds.length === 0) {
        return;
      }
      setPdfReaderReloadByEntryId((current) => {
        const next = { ...current };
        for (const entryId of entryIds) {
          next[entryId] = (next[entryId] ?? 0) + 1;
        }
        return next;
      });
    },
    []
  );

  const refreshParseStatus = useCallback(
    async (force = false) => {
      const result = await workspace.refreshParsingEntries(mineruEndpoint, {
        apiKey: parserApiKey,
        force
      });
      if (result) {
        reloadPdfReaders(result.completedEntryIds);
      }
    },
    [mineruEndpoint, parserApiKey, reloadPdfReaders, workspace.refreshParsingEntries]
  );

  const selectLibraryView = (view: LibraryView, preserveTag = false) => changeLibraryContext(() => {
    if (!preserveTag || view === 'trash' || view === 'hidden') setActiveTag(null);
    if (view === 'hidden') { setLibraryFilterResetKey(value => value + 1); setSidePanel('library'); setSidebarOpen(true); }
    setLibrarySection('papers');
    setLibraryView(view);
    dispatchSurface({ type: 'open', surface: { kind: 'library' } });
    if (parseRefreshDebounce.current) {
      clearTimeout(parseRefreshDebounce.current);
    }
    if (view === 'parsing') {
      parseRefreshDebounce.current = setTimeout(() => {
        void refreshParseStatus(false);
      }, 300);
    }
  });

  const deleteEntry = async (entryId: string) => {
    const entry = entries.find((item) => item.id === entryId);
    if (hasUnsavedEntrySegmentEditors(entryId) || entry?.contents.some((content) => content.kind === 'note' && hasUnsavedMarkdownNote(entryId, content.note_id))) {
      throw new Error('该条目仍有未保存的笔记或批注，请先保存或明确放弃修改，再移入回收站。');
    }
    await workspace.deleteWorkspaceEntry(entryId);
    clearEntryUiState(entryId);
    dispatchSurface({ type: 'removeEntry', entryId });
  };

  const clearLibraryFilters = () => changeLibraryContext(() => {
    setActiveTag(null);
    setLibraryView('all');
    setLibrarySection('papers');
    setLibraryFilterResetKey((current) => current + 1);
    dispatchSurface({ type: 'open', surface: { kind: 'library' } });
  });

  const fetchPdfForEntry = async (entryId: string) => {
    const root = workspace.root;
    const entry = workspace.entries.find(item => item.id === entryId);
    if (!root || !entry) throw new Error('当前条目不可用，请重新打开后重试。');
    try {
      await fetchEntryPdf(root, entryId, entry.title, async review => {
        const confirmed = await duplicateReview.confirm(review);
        return confirmed && onboardingRootRef.current === root;
      });
    } catch (caught) {
      if (!(caught instanceof PdfDuplicateCancelledError)) throw caught;
    }
    await workspace.refreshEntries(root);
    notify({ title: 'PDF 已保存', description: '可以打开 PDF 阅读，需要重排内容时再开始解析。', tone: 'success' });
  };

  const attachPdfToEntry = async (entryId: string, pdfPath: string) => {
    try {
      await workspace.importPdfForEntry(entryId, pdfPath, getEffectiveParserEndpoint(mineruEndpoint), parserApiKey);
    } catch (caught) {
      if (!(caught instanceof PdfDuplicateCancelledError)) throw caught;
    }
  };

  const createPdfVersion = async (entryId: string, pdfPath: string) => {
    const original = workspace.entries.find((entry) => entry.id === entryId);
    if (!original) throw new Error('原条目不存在。');
    const created = await workspace.createLibraryEntry(
      {
        fields: { ...original.fields, pdf_version_of: original.id },
        pdfPath,
        tagPaths: original.tags,
        title: `${original.title}（新版 PDF）`
      },
      getEffectiveParserEndpoint(mineruEndpoint),
      parserApiKey
    ).catch(caught => {
      if (caught instanceof PdfDuplicateCancelledError) return undefined;
      throw caught;
    });
    if (!created) return;
    workspace.setSelectedEntryId(created.entryId);
    notify({
      title: '已创建新版 PDF 条目',
      description: '旧条目及其来源链接保持不变；新 PDF 正在解析。',
      tone: 'success'
    });
  };

  const restoreEntry = async (entryId: string) => {
    await workspace.restoreWorkspaceEntry(entryId);
    clearLibraryFilters();
  };

  const purgeEntry = async (entryId: string) => {
    await workspace.purgeWorkspaceEntry(entryId);
  };

  const openSearchResult = (hit: SearchHit) => {
    const entryId = hit.target.entry_id;
    const targetEntry = entries.find((entry) => entry.id === entryId) ?? null;
    if (!targetEntry) {
      return;
    }

    const nextContentId =
      hit.target.kind === 'segment' || hit.target.kind === 'page'
        ? 'pdf'
        : hit.target.kind === 'note'
          ? 'note:' + hit.target.note_id
          : defaultEntryContentId(targetEntry, readerPreferences.openEntryPdfByDefault);
    if (!nextContentId) {
      return;
    }

    const target = hit.target;
    if (target.kind === 'segment') {
      pdfJumpCounter.current += 1;
      setPdfJumpByEntryId((current) => ({
        ...current,
        [entryId]: {
          kind: 'segment',
          segmentUid: target.segment_uid,
          pageIdx: target.page_idx,
          requestKey: pdfJumpCounter.current
        }
      }));
    } else if (target.kind === 'page') {
      pdfJumpCounter.current += 1;
      setPdfJumpByEntryId((current) => ({
        ...current,
        [entryId]: {
          kind: 'page',
          pageIdx: target.page_idx,
          requestKey: pdfJumpCounter.current
        }
      }));
    } else {
      setPdfJumpByEntryId((current) => ({ ...current, [entryId]: null }));
    }

    openEntryContentTab(entryId, nextContentId);
  };

  const openAssistantSource = (source: ConversationSourceLink, options?: { replyId: string }) => {
    if (isSciverseConversationSource(source)) {
      notify({
        tone: 'default',
        title: source.title,
        description: source.page_no != null
          ? `Sciverse · 第 ${source.page_no} 页`
          : `Sciverse · 文档 ${source.doc_id}`
      });
      return;
    }
    if (!entries.some(entry => entry.id === source.entry_id)) {
      notify({ tone: 'default', title: '来源条目不可用', description: '来源条目已不在当前资料库中。' });
      return;
    }
    const destination = assistantEvidenceNavigation(surfaceLayout, source, ++pdfJumpCounter.current, options?.replyId);
    if (!openWorkspaceSurface(destination.surface, destination.pane)) return;
    setPdfJumpByEntryId(current => ({ ...current, [source.entry_id]: destination.jump }));
    workspace.setSelectedEntryId(source.entry_id);
  };

  const openAssistantContext = (item: AssistantContextInput) => {
    if (item.kind === 'segment') {
      openAssistantSource({ entry_id: item.entryId, entry_title: item.entryTitle,
        segment_uid: item.segmentUid, page_idx: item.pageIdx, quote: item.text });
      return;
    }
    const entry = entries.find(entry => entry.id === item.entryId);
    const noteId = item.contentId?.replace(/^note:/, '');
    if (!entry || (item.contentKind === 'note' && !entry.contents.some(content => content.kind === 'note' && content.note_id === noteId))) {
      notify({ title: '引用资料不可用', description: '资料已不在当前资料库中，仍可查看已保存的引用详情。' });
      return;
    }
    openEntryContentTab(item.entryId, item.contentKind === 'note' ? `note:${noteId}`
      : item.contentKind === 'pdf' || item.contentKind === 'reflow' ? item.contentKind : 'overview');
  };

  const addSciversePaperToLibrary = (
    source: Extract<ConversationSourceLink, { provider: 'sciverse' }>
  ): Promise<SciverseLibraryImportResult> => {
    const runningTask = sciverseImportTasksRef.current.get(source.doc_id);
    if (runningTask) {
      notify({
        durationMs: 2000,
        title: '该论文正在保存',
        description: '保存任务仍在后台执行，可关闭论文详情页。'
      });
      return runningTask;
    }

    const task = (async () => {
      // Let the task register before synchronous validation can finish it.
      await Promise.resolve();
      const startedAt = new Date().toISOString();
      const jobId = `sciverse-import:${source.doc_id}`;
      const updateSciverseJob = (
        status: Job['status'],
        message: string,
        error: string | null = null
      ) => {
        const updatedAt = new Date().toISOString();
        setSciverseBackgroundJobs((current) => {
          const nextJob: Job = {
            created_at: startedAt,
            error,
            id: jobId,
            kind: 'pdf_import',
            message,
            progress: { current: status === 'succeeded' ? 1 : 0, percent: status === 'succeeded' ? 100 : 0, total: 1 },
            scope: workspace.root ? { kind: 'workspace', root: workspace.root } : null,
            status,
            updated_at: updatedAt
          };
          return recentBackgroundJobs([nextJob, ...current.filter((job) => job.id !== jobId)], 24);
        });
      };
      updateSciverseJob('processing', `正在添加：${source.title}，可关闭论文详情页或切换标签。`);
      try {
        if (!workspace.root) {
          throw new Error('当前未打开本地工作区，无法保存 Sciverse 论文。');
        }
        const existing = workspace.entries.find(
          (entry) =>
            entry.fields['Sciverse 文档 ID'] === source.doc_id ||
            entry.fields.sciverse_doc_id === source.doc_id
        );
        if (existing) {
          const importResult = {
            entryId: existing.id,
            message: existing.pdf ? '这篇论文已经在文库中，且已保存 PDF。' : '这篇论文已经在文库中。',
            pdfPath: existing.pdf ? workspaceEntryPdfPath(workspace.root, existing.id) : undefined,
            status: 'already_exists' as const
          };
          updateSciverseJob('succeeded', `${source.title}：${importResult.message}`);
          notify({
            durationMs: 3000,
            title: 'Sciverse 论文已在本地文库',
            description: importResult.message,
            tone: 'success'
          });
          return importResult;
        }

        const preparation = await prepareSciversePaperImport({
          access_oa_url: source.access_oa_url,
          doc_id: source.doc_id,
          doi: source.doi,
          resource_file_name: source.resource_file_name,
          title: source.title
        });
        const parserEndpoint = getEffectiveParserEndpoint(mineruEndpoint);
        const fields = Object.fromEntries(
          Object.entries({
            ...preparation.additional_fields,
            description: preparation.abstract ?? source.abstract ?? source.quote,
            来源平台: 'Sciverse',
            'PDF 来源': preparation.pdf_source_url,
            'PDF 获取方式': preparation.pdf_source_url ? '开放获取版本（可能与期刊排版不同）' : undefined,
            'Sciverse 文档 ID': source.doc_id,
            DOI: preparation.doi ?? source.doi,
            作者: preparation.authors.length
              ? preparation.authors.join('; ')
              : source.authors?.join('; '),
            发表年份:
              preparation.publication_year?.toString() ?? source.publication_year?.toString(),
            '期刊／会议名称': preparation.venue ?? source.venue,
            开放获取链接: preparation.access_oa_url ?? source.access_oa_url,
            开放获取许可: preparation.access_license ?? source.access_license
          }).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim().length > 0)
        );
        const result = await workspace.createLibraryEntry(
          {
            fields,
            pdfPath: preparation.pdf_path ?? undefined,
            title: preparation.title || source.title
          },
          parserEndpoint,
          parserApiKey
        );
        if (!result) {
          throw new Error('创建 Sciverse 文献条目失败。');
        }
        const importedWithPdf = Boolean(preparation.pdf_path);
        let remoteContentNoteTitle: string | undefined;
        let remoteContentError: string | undefined;
        if (!importedWithPdf) {
          try {
            const remoteContent = await readAllSciversePaperContent(source.doc_id);
            if (!remoteContent.text.trim()) {
              remoteContentError = 'Sciverse 未返回可保存的远程全文。';
            } else {
              const noteTitle = 'Sciverse 远程全文';
              const updatedEntry = await workspace.createMarkdownNote(result.entryId, noteTitle);
              const note = [...(updatedEntry?.contents ?? [])]
                .reverse()
                .find((item) => item.kind === 'note' && item.title === noteTitle);
              if (!note) {
                throw new Error('已创建条目，但未找到远程全文笔记。');
              }
              const markdown = await localizeSciverseRemoteImages({
                entryId: result.entryId,
                markdown: buildSciverseRemoteContentMarkdown(source, remoteContent),
                noteId: note.note_id,
                root: workspace.root
              });
              await updateNote(
                workspace.root,
                result.entryId,
                note.note_id,
                noteTitle,
                markdown
              );
              remoteContentNoteTitle = noteTitle;
            }
          } catch (error) {
            remoteContentError = assistantErrorDiagnostic(error);
          }
        }

        const message = importedWithPdf
          ? '已加入文库并保存 PDF；解析状态请在条目详情中查看。'
          : remoteContentNoteTitle
            ? '未获取到 PDF，已创建条目并保存远程全文笔记。'
            : formatAssistantError(remoteContentError, { debug: readAssistantDebug(),
              fallback: '已加入文库，但仅保存了论文信息，未能获取 PDF 或远程全文。可以打开来源网页核对。' });
        notify({
          description: message,
          title: importedWithPdf
            ? 'Sciverse 论文和 PDF 已保存'
            : remoteContentNoteTitle
              ? 'Sciverse 远程全文已保存'
              : 'Sciverse 论文已降级加入',
          tone: importedWithPdf || remoteContentNoteTitle ? 'success' : 'default'
        });
        updateSciverseJob('succeeded', `${source.title}：${message}`);
        return {
          entryId: result.entryId,
          message,
          pdfPath: importedWithPdf ? workspaceEntryPdfPath(workspace.root, result.entryId) : undefined,
          remoteContentNoteTitle,
          resourceAttempts: preparation.resource_attempts,
          status: importedWithPdf
            ? 'created_with_pdf' as const
            : remoteContentNoteTitle
              ? 'created_with_remote_content' as const
              : 'created_metadata_only' as const
        };
      } catch (error) {
        if (error instanceof PdfDuplicateCancelledError) {
          const message = `已取消添加。相同内容的 PDF 已在“${error.duplicate.title}”。`;
          updateSciverseJob('succeeded', `${source.title}：${message}`);
          return { entryId: error.duplicate.entryId, message, status: 'already_exists' as const };
        }
        const message = formatAssistantError(error, { debug: readAssistantDebug(), fallback: ASSISTANT_IMPORT_INCOMPLETE });
        notify({
          durationMs: 6000,
          title: 'Sciverse 论文保存失败',
          description: message,
          tone: 'danger'
        });
        updateSciverseJob('failed', `${source.title}：${message}`, `${source.title}：${message}`);
        throw error;
      } finally {
        sciverseImportTasksRef.current.delete(source.doc_id);
      }
    })();
    sciverseImportTasksRef.current.set(source.doc_id, task);
    return task;
  };

  const openMarkdownSourceLink = (target: SourceLinkOpenTarget) => {
    if (!target.sourceEntryId || !entries.some((entry) => entry.id === target.sourceEntryId)) {
      notify({ tone: 'default', title: '来源条目不可用', description: '请确认来源条目仍在资料库中；已保存的摘录仍可在引用预览中查看。' });
      return;
    }

    const pageIdx =
      typeof target.page === 'number' && Number.isFinite(target.page)
        ? Math.max(0, target.page - 1)
        : 0;
    const entryId = target.sourceEntryId;
    const destination = resolveSourceLinkSurface(surfaceLayout, entryId, target.originPane);
    const targetSurfaceKey = surfaceKey(destination.surface);
    const requestKey = ++pdfJumpCounter.current;
    setPdfJumpByEntryId((current) => ({ ...current, [entryId]: target.segmentUid
      ? { kind: 'segment', segmentUid: target.segmentUid, pageIdx, requestKey, targetSurfaceKey }
      : { kind: 'page', pageIdx, requestKey, targetSurfaceKey } }));
    if (!surfaceLayout.right && destination.pane === 'right') prepareWorkspaceSplit(destination.surface);
    sourceLinkSurfaceActions(surfaceLayout, entryId, target.originPane).forEach(dispatchSurface);
  };

  const openPdfSegment = (entryId: string, segmentUid: string, pageIdx: number, pane?: WorkspacePaneId) => {
    const targetEntry = entries.find((entry) => entry.id === entryId) ?? null;
    if (!targetEntry) {
      return;
    }

    pdfJumpCounter.current += 1;
    setPdfJumpByEntryId((current) => ({
      ...current,
      [entryId]: {
        kind: 'segment',
        segmentUid,
        pageIdx,
        requestKey: pdfJumpCounter.current
      }
    }));
    openEntryContentTab(entryId, 'pdf', pane);
  };

  const openAnnotationRecord = (record: AnnotationCatalogRecord) => {
    const targetEntry = entries.find((entry) => entry.id === record.entry_id) ?? null;
    if (!targetEntry) {
      return;
    }
    const segment = record.segment;

    if (segment) {
      pdfJumpCounter.current += 1;
      setPdfJumpByEntryId((current) => ({
        ...current,
        [record.entry_id]: {
          kind: 'annotation',
          annotationId: record.annotation.annotation_id,
          segmentUid: record.annotation.segment_uid,
          pageIdx: segment.page_idx,
          requestKey: pdfJumpCounter.current
        }
      }));
    }
    openEntryContentTab(record.entry_id, 'pdf');
  };

  const reloadPdfReader = (entryId: string) => {
    reloadPdfReaders([entryId]);
  };

  const refreshMarkdownNote = (entryId: string, noteId: string) => {
    setMarkdownNoteRefreshById((current) => ({
      ...current,
      [entryId + ':' + noteId]: (current[entryId + ':' + noteId] ?? 0) + 1
    }));
  };

  const saveMarkdownNote = async (
    entryId: string,
    noteId: string,
    title: string,
    markdown: string,
    links?: SourceLink[] | null,
    expectedRevision?: string | null
  ) => {
    const saved = await workspace.saveMarkdownNote(
      entryId,
      noteId,
      title,
      markdown,
      links,
      expectedRevision
    );
    refreshMarkdownNote(entryId, noteId);
    return saved;
  };

  const renameMarkdownNote = async (
    entryId: string,
    noteId: string,
    title: string
  ) => {
    if (hasUnsavedMarkdownNote(entryId, noteId)) {
      const saved = await saveMarkdownNoteBeforeClose(entryId, noteId);
      if (!saved) {
        notify({
          tone: 'danger',
          title: '重命名失败',
          description: '请先回到正在编辑的笔记，确认内容已保存后再重试。'
        });
        throw new Error('笔记仍有未保存内容，已取消重命名。');
      }
    }
    const note = await workspace.readMarkdownNote(entryId, noteId);
    return saveMarkdownNote(
      entryId,
      noteId,
      title,
      note.markdown,
      note.links,
      note.revision
    );
  };

  const addAssistantContext = (
    item: AssistantContextInput,
    options: AssistantContextAddOptions = {}
  ) => {
    const itemId =
      item.id ??
      (item.kind === 'segment'
        ? item.kind + ':' + item.entryId + ':' + item.segmentUid
        : item.kind + ':' + item.entryId + (item.contentKind && item.contentKind !== 'entry' ? ':' + item.contentKind + ':' + (item.contentId ?? item.contentKind) : ''));
    setAssistantContext((current) => {
      const exists = current.items.some((contextItem) => contextItem.id === itemId);
      if (exists) {
        if (options.selectionText !== undefined) {
          return { items: current.items.map(contextItem => contextItem.id === itemId
            ? { ...item, id: itemId, addedAt: new Date().toISOString() } : contextItem) };
        }
        return current;
      }

      return {
        items: [
          ...current.items.filter(
            (contextItem) =>
              !(
                item.kind === 'entry' &&
                item.contentKind &&
                item.contentKind !== 'entry' &&
                contextItem.kind === 'entry' &&
                contextItem.entryId === item.entryId &&
                !contextItem.contentKind
              )
          ),
          {
            ...item,
            id: itemId,
            addedAt: new Date().toISOString()
          }
        ]
      };
    });
    if (options.draftQuestion) {
      setAssistantDraftQuestion(options.draftQuestion);
    }
    setSidePanel('assistant');
    setSidebarOpen(true);
  };

  const addWorkspaceSurfaceToAssistantContext = (surface: WorkspaceSurface) => {
    if (
      surface.kind !== 'entry-overview' &&
      surface.kind !== 'pdf' &&
      surface.kind !== 'reflow' &&
      surface.kind !== 'note'
    ) {
      return;
    }

    const entry = entries.find((candidate) => candidate.id === surface.entryId);
    if (!entry) {
      return;
    }

    if (surface.kind === 'note') {
      const note = entry.contents.find(
        (content) => content.kind === 'note' && content.note_id === surface.noteId
      );
      addAssistantContext({
        contentId: surface.noteId,
        contentKind: 'note',
        contentTitle: note?.title ?? 'Untitled note',
        entryId: entry.id,
        entryTitle: entry.title,
        kind: 'entry'
      });
      return;
    }

    const contentKind = surface.kind === 'entry-overview' ? 'overview' : surface.kind;
    const contentTitle = contentKind === 'overview'
      ? 'Overview'
      : contentKind === 'reflow'
        ? 'Reflow'
        : 'PDF';
    addAssistantContext({
      contentId: contentKind,
      contentKind,
      contentTitle,
      entryId: entry.id,
      entryTitle: entry.title,
      kind: 'entry'
    });
  };


  const applyAssistantNoteProposal = async (proposal: AssistantNoteProposal) => {
    if (!workspace.root || !proposal.taskId || !proposal.verifiedAt || !proposal.proposalDigest) {
      throw new Error('This note proposal is not a persisted Verified Proposal.');
    }
    if (proposal.targetKind !== 'segment_note' && proposal.noteId && hasUnsavedMarkdownNote(proposal.entryId, proposal.noteId)) {
      throw new Error('笔记仍有未保存的修改，请先保存或放弃草稿，再重新审阅并应用 AI 修改。');
    }
    const result = await applyNoteProposal(workspace.root, proposal.taskId, proposal.id);
    if (result.kind === 'conflict') {
      throw new Error(
        'The target note changed after this proposal was generated. Generate a new Diff before applying.'
      );
    }
    await workspace.refreshEntries(workspace.root);
    if (result.receipt.segmentUid) {
      reloadPdfReader(result.receipt.entryId);
      openPdfSegment(
        result.receipt.entryId,
        result.receipt.segmentUid,
        proposal.pageIdx ?? 0
      );
      return proposal;
    }
    if (!result.receipt.noteId) {
      throw new Error('Apply completed without an exact noteId.');
    }
    refreshMarkdownNote(result.receipt.entryId, result.receipt.noteId);
    openEntryNote(result.receipt.entryId, result.receipt.noteId);
    return {
      ...proposal,
      noteId: result.receipt.noteId,
      noteTitle: proposal.title
    };
  };

  const applyAssistantTagProposal = async (proposal: AssistantTagProposal, confirmation: import('@/shared/ipc/assistantProposalApi').AssistantProposalConfirmation) => {
    await workspace.applyWorkspaceTagProposal(proposal, confirmation);
  };

  const applyAssistantEntryMetaProposal = async (
    proposal: AssistantEntryMetaProposal,
    confirmation: import('@/shared/ipc/assistantProposalApi').AssistantProposalConfirmation
  ) => {
    await workspace.applyWorkspaceEntryMetaProposal(proposal, confirmation);
  };

  const exportAssistantConversation = async (conversation: Conversation) => {
    const targetEntryId =
      activeEntry?.id ??
      selectedEntry?.id ??
      conversation.scope_snapshot.entry_ids[0] ??
      workspace.selectedEntryId;
    if (!targetEntryId) {
      throw new Error('Open an Entry before exporting this conversation.');
    }

    const targetEntry = entries.find((entry) => entry.id === targetEntryId) ?? null;
    if (!targetEntry) {
      throw new Error('The export target Entry is not available.');
    }

    const existingNoteIds = new Set(
      targetEntry.contents
        .filter((content) => content.kind === 'note')
        .map((content) => content.note_id)
    );
    const title = 'AI Conversation - ' + conversation.title;
    const updated = await workspace.createMarkdownNote(targetEntryId, title);
    if (!updated) {
      throw new Error('Unable to create export note.');
    }

    const createdNote = updated.contents.find(
      (content) => content.kind === 'note' && !existingNoteIds.has(content.note_id)
    );
    if (!createdNote) {
      throw new Error('Created export note could not be located.');
    }

    await saveMarkdownNote(
      targetEntryId,
      createdNote.note_id,
      title,
      conversationToMarkdown(conversation)
    );
    openEntryNote(targetEntryId, createdNote.note_id);
  };

  const exportEntryTranslation = async (entryId: string, title: string, markdown: string) => {
    const targetEntry = entries.find((entry) => entry.id === entryId) ?? null;
    if (!targetEntry) {
      throw new Error('The export target Entry is not available.');
    }

    const existingNoteIds = new Set(
      targetEntry.contents
        .filter((content) => content.kind === 'note')
        .map((content) => content.note_id)
    );
    const updated = await workspace.createMarkdownNote(entryId, title);
    if (!updated) {
      throw new Error('Unable to create export note.');
    }

    const createdNote = updated.contents.find(
      (content) => content.kind === 'note' && !existingNoteIds.has(content.note_id)
    );
    if (!createdNote) {
      throw new Error('Created export note could not be located.');
    }

    await saveMarkdownNote(entryId, createdNote.note_id, title, markdown);
    openEntryNote(entryId, createdNote.note_id);
  };

  const openEntryNote = (entryId: string, noteId: string) => {
    openEntryContentTab(entryId, 'note:' + noteId);
  };

  const removeAssistantContextItem = (itemId: string) => {
    setAssistantContext((current) => ({
      items: current.items.filter((item) => item.id !== itemId)
    }));
  };

  useEffect(() => {
    return () => {
      if (parseRefreshDebounce.current) {
        clearTimeout(parseRefreshDebounce.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!hasActiveParseTasks) {
      return undefined;
    }

    void refreshParseStatus(false);
    const interval = window.setInterval(() => {
      void refreshParseStatus(false);
    }, PARSE_POLL_INTERVAL_MS);

    return () => window.clearInterval(interval);
  }, [hasActiveParseTasks, refreshParseStatus]);

  const windowCloseGuard = useUnsavedWindowCloseGuard({ onReveal: target => {
    const surface = unsavedSurface(target, surfaceLayout);
    if (surface) openWorkspaceSurface(surface);
    requestAnimationFrame(() => target.handler?.reveal?.());
  } });
  const closeGuard = useSurfaceCloseGuard({
    root: workspace.root,
    onClose: (targets) => targets.forEach(({ pane, surface }) => dispatchSurface({ type: 'close', pane, key: surfaceKey(surface) }))
  });
  const changeLibraryContext = (transition: () => void) => closeGuard.requestClose([
    { pane: findSurfacePane(surfaceLayout, 'library') ?? surfaceLayout.focusedPane, surface: { kind: 'library' } }
  ], transition);
  const openTagReading = (tagId: string, layout: WorkspaceSurfaceLayout = surfaceLayout) => {
    if (workspace.status !== 'ready' || !workspace.tags.some(tag => tag.id === tagId)) return;
    const actions = startTagReadingActions(layout, sameTagEntries(entries, workspace.tags, tagId, true), tagId);
    const moved = tagReadingMoveTargets(layout, actions);
    // Preserve the existing transition/save guard even though pane moves now retain editors.
    const transition = () => {
      readingContext.startReading(tagId);
      setSidePanel('same-tag'); setSidebarOpen(true);
      actions.forEach(dispatchSurface);
    };
    if (moved.length) closeGuard.requestClose(moved, transition); else transition();
  };
  const selectLibraryTag = (tagId: string | null, section: 'papers' | 'notes' = 'papers', resetView = false) => {
    const transition = () => {
      setActiveTag(tagId); setLibrarySection(section);
      if (resetView || libraryView === 'trash') setLibraryView('all');
      openWorkspaceSurface({ kind: 'library' });
    };
    if (tagId === activeTag && libraryView !== 'trash') transition(); else changeLibraryContext(transition);
  };
  // Existing detail tabs from a running session move into the shared library through its edit guard.
  const migratedTagDetails = useRef<string | null>(null);
  useEffect(() => {
    const legacy = [...surfaceLayout.leftTabs, ...surfaceLayout.rightTabs].filter(surface => surface.kind === 'tag-details');
    if (!legacy.length) return;
    const signature = `${workspace.root}:${legacy.map(surfaceKey).join('|')}`;
    if (migratedTagDetails.current === signature) return;
    migratedTagDetails.current = signature;
    const selected = focusedSurface.kind === 'tag-details' ? focusedSurface : legacy[0];
    closeGuard.requestClose([
      ...legacy.map(surface => ({ pane: findSurfacePane(surfaceLayout, surfaceKey(surface)) ?? 'left' as const, surface })),
      { pane: findSurfacePane(surfaceLayout, 'library') ?? 'left', surface: { kind: 'library' } }
    ], () => {
      for (const surface of legacy) dispatchSurface({ type: 'close', pane: findSurfacePane(surfaceLayout, surfaceKey(surface)) ?? 'left', key: surfaceKey(surface) });
      if (selected.kind === 'tag-details') { setActiveTag(selected.tagId); setLibrarySection(selected.view === 'notes' ? 'notes' : 'papers'); setLibraryView('all'); }
      dispatchSurface({ type: 'open', surface: { kind: 'library' } });
    });
  }, [surfaceLayout, workspace.root]);
  const requestCloseSurfaceTab = (pane: WorkspacePaneId, surface: WorkspaceSurface) => closeGuard.requestClose([{ pane, surface }]);

  // Keep the legacy renderer alive until its nested editor has passed the save guard.
  const migratedTagReading = useRef<string | null>(null);
  useEffect(() => {
    if (workspace.status !== 'ready') return;
    const legacy = [...surfaceLayout.leftTabs, ...surfaceLayout.rightTabs].filter(surface => surface.kind === 'tag-reading');
    if (!legacy.length) return;
    const signature = `${workspace.root}:${legacy.map(surfaceKey).join('|')}`;
    if (migratedTagReading.current === signature) return;
    migratedTagReading.current = signature;
    const selected = focusedSurface.kind === 'tag-reading' ? focusedSurface : legacy[0];
    let layout = surfaceLayout;
    const closing = legacy.map(surface => {
      const action = { type: 'close' as const, pane: findSurfacePane(layout, surfaceKey(surface)) ?? 'left', key: surfaceKey(surface) };
      layout = workspaceSurfaceReducer(layout, action);
      return action;
    });
    if (selected.kind !== 'tag-reading') return;
    const actions = startTagReadingActions(layout, sameTagEntries(entries, workspace.tags, selected.tagId, true), selected.tagId);
    closeGuard.requestClose([
      ...legacy.map(surface => ({ pane: findSurfacePane(surfaceLayout, surfaceKey(surface)) ?? 'left' as const, surface })),
      ...tagReadingMoveTargets(layout, actions)
    ], () => {
      readingContext.startReading(selected.tagId);
      setSidePanel('same-tag'); setSidebarOpen(true);
      [...closing, ...actions].forEach(dispatchSurface);
    });
  }, [surfaceLayout, workspace.root, workspace.status]);

  useEffect(() => {
    const handleCloseTabShortcut = (event: KeyboardEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.key.toLowerCase() !== 'w') return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, [contenteditable="true"]'))) {
        return;
      }
      const surface = surfaceLayout.focusedPane === 'right' ? surfaceLayout.right : surfaceLayout.left;
      if (!surface) return;
      event.preventDefault();
      requestCloseSurfaceTab(surfaceLayout.focusedPane, surface);
    };
    window.addEventListener('keydown', handleCloseTabShortcut);
    return () => window.removeEventListener('keydown', handleCloseTabShortcut);
  }, [requestCloseSurfaceTab, surfaceLayout]);

  return (
    <PdfDuplicateReviewContext.Provider value={duplicateReview.confirm}>
    <EditRecoveryRoot.Provider value={workspace.root}>
    <SourceLocalCopyProvider key={workspace.root ?? 'no-workspace'} root={workspace.root} entries={entries} refreshEntries={workspace.refreshEntries}
      setHidden={librarySourceCatalog.setHidden} onOpenEntry={openEntryTab} beforeCopy={async entryId => {
        if (!await saveMarkdownNotesForOwner(entryId) || !await saveEntrySegmentEditorsBeforeCopy(entryId)) throw new Error('来源条目仍有未保存内容。请保存笔记或条目信息后再导入本地副本。');
      }}>
    <div className="app gap-0">
      <TitleBar onOpenSearch={() => setSearchDialogOpen(true)} recoveryAction={<RecoveryCenter root={workspace.root} onOpen={draft => {
        const surface = recoverySurface(draft);
        openWorkspaceSurface(['note', 'owned-note', 'segment-notes', 'entry-overview'].includes(surface.kind) ? { ...surface, viewId: `recovery:${crypto.randomUUID()}` } : surface);
      }} />} />
      {duplicateReview.dialog}
      {pdfDropImport.dragActive ? (
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-0 grid place-items-center bg-foreground/40 p-3 backdrop-blur-[2px]"
          role="status"
          style={{ zIndex: 'var(--z-reader-preview)' }}
        >
          <div className="grid size-full place-items-center rounded-lg border-2 border-dashed border-primary bg-background/10">
            <div className="mx-4 max-w-md rounded-lg border border-border bg-popover px-6 py-5 text-center text-popover-foreground shadow-lg">
              <p className="text-base font-semibold">
                {workspace.status === 'ready' ? '松开鼠标，开始导入' : '请先打开资料库'}
              </p>
              <p className="mt-2 text-sm text-muted-foreground">
                {workspace.status === 'ready'
                  ? '支持 PDF 文件、MinerU 结果目录，以及 ZIP / RAR 压缩包'
                  : '打开资料库后，再拖入 PDF、MinerU 结果目录或 ZIP / RAR。'}
              </p>
            </div>
          </div>
        </div>
      ) : null}
      {pdfDropImport.progress ? (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-10 right-4 border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-sm"
          role="status"
          style={{ zIndex: 'var(--z-reader-preview)' }}
        >
          正在导入 PDF · {pdfDropImport.progress.completed}/{pdfDropImport.progress.total}
        </div>
      ) : null}
      <SearchDialog
        open={searchDialogOpen}
        root={workspace.root}
        status={workspace.status}
        onOpenChange={setSearchDialogOpen}
        onOpenResult={openSearchResult}
        onOpenSetting={openSetting}
        onOpenIdeation={() => {
          if (!workspace.root || workspace.status !== 'ready') return false;
          if (!openWorkspaceSurface({ kind: 'ideation' })) return false;
          setSidePanel('ideation'); setSidebarOpen(true); return true;
        }}
      />
      <LibrarySourceReviewDialog open={sourceReviewOpen} onOpenChange={setSourceReviewOpen} sync={librarySourceSync} entries={entries}
        onOpenEntry={openEntryTab}
        onApplyTitle={async (entryId, title) => {
          const entry = entries.find(item => item.id === entryId);
          if (!entry) throw new Error('本地条目已不可用，请重新检查来源。');
          await workspace.updateWorkspaceEntry(entryId, { title, fields: entry.fields, tagPaths: entry.tags });
        }}
        onApplyField={async (entryId, key, value) => {
          const entry = entries.find(item => item.id === entryId);
          if (!entry) throw new Error('本地条目已不可用，请重新检查来源。');
          await workspace.updateWorkspaceEntry(entryId, { title: entry.title, fields: { ...entry.fields, [key]: value }, tagPaths: entry.tags });
        }}
        onApplyPdfName={async (entryId, name) => { await workspace.renameWorkspacePdfDisplayName(entryId, name); }} />
      {closeGuard.dialog}
      <UnsavedWindowDialog {...windowCloseGuard} />
      <Dialog
        open={Boolean(pendingMarkdownNoteDelete)}
        onOpenChange={(open) => {
          if (!open) setPendingMarkdownNoteDelete(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>将笔记移到回收站？</DialogTitle>
            <DialogDescription>
              {pendingMarkdownNoteDelete?.hasUnsavedChanges
                ? '这篇笔记有未保存修改，继续后这些修改将被丢弃。'
                : '笔记会移到回收站，可以稍后恢复。'}
              {pendingMarkdownNoteDelete?.openPaneCount
                ? ` 同时会关闭 ${pendingMarkdownNoteDelete.openPaneCount} 个已打开的笔记页签。`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPendingMarkdownNoteDelete(null)}>
              取消
            </Button>
            <Button type="button" variant="destructive" onClick={confirmMarkdownNoteDelete}>
              丢弃修改并移入回收站
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ResearchPaperActionsProvider key={workspace.root ?? 'no-workspace'} root={workspace.root} entries={workspace.entries} libraryStatus={workspace.status} onOpenEntry={openEntryTab}>
      <AssistantReplyActionsContext.Provider value={{ root: workspace.root, openReply: message => {
        openWorkspaceSurface({ kind: 'assistant-reply', message });
      }, openSource: openAssistantSource, openContext: openAssistantContext, addSciverseSource: addSciversePaperToLibrary }}>
      <NoteReviewProvider key={workspace.root ?? 'no-workspace'}
        onOpen={({ proposal }) => openWorkspaceSurface({ kind: 'note-review', proposalId: proposal.id, label: proposal.title, entryId: proposal.entryId, noteId: proposal.noteId })}
        onShowAssistant={() => { setSidePanel('assistant'); setSidebarOpen(true); }}>
      <WorkspaceNotesProvider root={workspace.root} refreshKey={noteCatalogRefreshKey(
        workspace.tags, entries, trashedEntries, markdownNoteRefreshById
      )}>
      <DailyProvider key={workspace.root} root={workspace.root} openNote={(target, title) => openWorkspaceSurface(noteSurface(target, title))} openSource={openMarkdownSourceLink}>
      <IdeationProvider onOpenWorkspace={() => openWorkspaceSurface({ kind: 'ideation' })} root={workspace.root} entries={entries} libraryReady={workspace.status === 'ready'} onShowSidebar={() => { setSidePanel('ideation'); setSidebarOpen(true); }}>
      <main
        data-guide="reader-workspace"
        ref={observeSidebarContainer}
        className={'app-shell ' + (sidebarOpen ? '' : 'is-sidebar-collapsed')}
        style={shellStyle}
      >
        <WorkspaceTabsBar
          trailingAction={<CardDirectoryTrigger directory={cardDirectory} />}
          libraryNavigation={{ view: libraryView, title: activeTag ? (workspace.tags.find(tag => tag.id === activeTag)?.name ?? getLibraryViewTitle(libraryView)) : getLibraryViewTitle(libraryView), onSwitch: selectLibraryView }}
          readingLinkMode={readerPreferences.readingLinkMode}
          onReadingLinkModeChange={(readingLinkMode) => updateReaderPreferences({ ...readerPreferences, readingLinkMode })}
          onNewTab={() => dispatchSurface({ type: 'open', surface: { kind: 'new-tab', id: crypto.randomUUID() } })}
          entries={entries}
          layout={surfaceLayout}
          onAddToAssistantContext={addWorkspaceSurfaceToAssistantContext}
          onClose={requestCloseSurfaceTab}
          onDuplicate={(surface, pane) => dispatchSurface({ type: 'duplicate', key: surfaceKey(surface), pane, viewId: crypto.randomUUID() })}
          onCloseOthers={(pane, surface) => closeGuard.requestClose((pane === 'left' ? surfaceLayout.leftTabs : surfaceLayout.rightTabs)
            .filter((tab) => surfaceKey(tab) !== surfaceKey(surface) && !surfaceLayout.pinnedTabKeys?.includes(surfaceKey(tab)))
            .map((tab) => ({ pane, surface: tab })))}
          onCloseToRight={(pane, surface) => {
            const tabs = pane === 'left' ? surfaceLayout.leftTabs : surfaceLayout.rightTabs;
            const index = tabs.findIndex((tab) => surfaceKey(tab) === surfaceKey(surface));
            if (index < 0) return;
            closeGuard.requestClose(tabs.slice(index + 1)
              .filter((tab) => !surfaceLayout.pinnedTabKeys?.includes(surfaceKey(tab)))
              .map((tab) => ({ pane, surface: tab })));
          }}
          onClosePane={(pane) => closeGuard.requestClose((pane === 'left' ? surfaceLayout.leftTabs : surfaceLayout.rightTabs).map((surface) => ({ pane, surface })))}
          onSetPinned={(surface, pinned) => dispatchSurface({ type: 'setPinned', key: surfaceKey(surface), pinned })}
          onSwitchEntryView={(pane, surface, view) => dispatchSurface({ type: 'switchEntryView', pane, key: surfaceKey(surface), view })}
          onMove={(surface, pane, targetIndex) => {
            const sourcePane = surfaceLayout.leftTabs.some((tab) => surfaceKey(tab) === surfaceKey(surface)) ? 'left' : 'right';
            if (sourcePane !== pane && hasUnsavedSurface(surface)) {
              notify({ tone: 'default', title: '请先保存当前修改', description: '跨分屏移动会重新打开编辑器，请先保存或放弃片段笔记、批注和文档笔记的修改。' });
              return;
            }
            if (pane === 'right' && !surfaceLayout.right) {
              prepareWorkspaceSplit(surface);
            }
            dispatchSurface({ type: 'move', key: surfaceKey(surface), pane, targetIndex });
          }}
          onSwap={() => {
            if ([...surfaceLayout.leftTabs, ...surfaceLayout.rightTabs].some(hasUnsavedSurface)) {
              notify({ tone: 'default', title: '请先保存当前修改', description: '保存或放弃未保存内容后再交换左右分屏。' });
              return;
            }
            dispatchSurface({ type: 'swap' });
          }}
          onSelect={(pane, surface) => openWorkspaceSurface(surface, pane)}
        />
        <ActivityNavigation focusedKind={focusedSurface.kind} activePanel={activeActivityPanel} noteDetails={Boolean(sidebarNote)}
          onOpenPage={openActivityPage}
          onOpenRight={page => openActivityPage(page, 'right')}
          onSelectTool={selectSidePanel}
          onCloseSidebar={() => setSidebarOpen(false)} />
        <WorkspaceSidebar open={sidebarOpen}>
        <SidebarPanelSlot active={sidebarOpen && sidePanel === 'ideation'}>
          {workspace.root && <IdeationSidebar key={workspace.root} root={workspace.root} entries={entries} onOpenEntry={openEntryTab} onOpenCards={id => openEntryContentTab(id, 'paper-cards')} onOpenSource={openMarkdownSourceLink} />}
        </SidebarPanelSlot>
        <SidebarPanelSlot active={sidebarOpen && sidePanel === 'daily-dashboard'}><DailySidebar
          active={sidebarOpen && sidePanel === 'daily-dashboard'} entries={entries} status={workspace.status}
          onOpenEntry={openEntryTab}
          onOpenRecommendations={() => {
            openWorkspaceSurface({ kind: 'daily-dashboard' });
            requestAnimationFrame(() => { const section = document.getElementById('daily-recommendations'); if (section?.getClientRects().length) { section.scrollIntoView({ block: 'start' }); section.focus({ preventScroll: true }); } });
          }}
          onReflect={entry => addAssistantContext({ kind: 'entry', entryId: entry.id, entryTitle: entry.title }, { draftQuestion: `帮我复盘今天阅读的《${entry.title}》：先提出三个帮助我检验理解的问题，再根据我的回答讨论关键假设和待验证之处。` })}
          onSettings={() => openSetting('appearance-zodiac')} /></SidebarPanelSlot>
        {sidebarOpen && librarySidebarMode === 'note-details' && sidebarNote ? (
          <TagNoteDetailsSidebar key={workspace.root} target={sidebarNote.target} title={sidebarNote.label}
            entries={entries} tags={workspace.tags} status={workspace.status} error={workspace.error} layout={surfaceLayout}
            onLocateTag={id => { readingContext.locateTag(id); setSidePanel('same-tag'); }}
            onRead={(entry, split) => openWorkspaceSurface(tagReadingSurface(entry), split ? surfaceLayout.focusedPane === 'right' ? 'left' : 'right' : undefined)}
            onOpenNote={(target, title, split) => openWorkspaceSurface(noteSurface(target, title), tagNoteOpenPane(surfaceLayout, target, split))} />
        ) : sidebarOpen && librarySidebarMode === 'empty-details' ? (
          <aside className="app-sidebar">
            <div className="side-head">条目详情</div>
            <Empty data-material="sidebar-empty" className="min-h-0 justify-start overflow-y-auto rounded-none px-5 py-6">
              <EmptyHeader className="my-auto max-w-52 shrink-0 gap-3">
                <EmptyMedia variant="icon" className="mb-0 size-12 bg-muted/60 text-muted-foreground/50" aria-hidden="true">
                  <PanelRight className="size-6" strokeWidth={1.5} />
                </EmptyMedia>
                <EmptyDescription className="text-xs leading-6">
                  打开条目或笔记后<br />可在这里查看详情
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </aside>
        ) : sidebarOpen && (librarySidebarMode === 'library' || librarySidebarMode === 'entry-details') ? (
          <LibrarySidebar
            key={workspace.root}
            activeTag={activeTag}
            activeView={libraryView}
            activeContentId={sidebarContext?.contentId ?? null}
            entries={sidebarEntries}
            trashItemCount={workspace.trashItems.length + workspace.tagArchiveCount}
            hiddenSourceCount={entries.filter(entry => isEntrySourceHidden(librarySourceCatalog.sources[entry.id]) && isSourceEntryVisible(librarySourceCatalog.sources[entry.id], librarySourceSync.enabledSources ?? { zotero: true, mineru: true })).length}
            zoteroEnabled={librarySourceSync.enabledSources?.zotero ?? false}
            mineruEnabled={librarySourceSync.enabledSources?.mineru ?? false}
            hiddenActionEntryId={hiddenActionEntryId}
            onToggleSourceHidden={entryId => {
              if (hiddenActionPending.current) return;
              const hidden = !isEntrySourceHidden(librarySourceCatalog.sources[entryId]);
              hiddenActionPending.current = true; setHiddenActionEntryId(entryId);
              void librarySourceCatalog.setHidden(entryId, hidden).then(() => {
                notify({ tone: 'success', title: hidden ? '已隐藏来源论文' : '已恢复显示', description: hidden ? '本地文件和来源原文保留，可在已隐藏列表恢复。' : '论文已返回条目库。',
                  action: hidden ? <Button size="xs" variant="outline" onClick={() => selectLibraryView('hidden')}>查看已隐藏</Button> : undefined });
              }).catch(error => notify({ tone: 'danger', title: '保存显示状态失败', description: String(error) }))
                .finally(() => { hiddenActionPending.current = false; setHiddenActionEntryId(null); });
            }}
            sourceUpdateCount={sourceAlertCount}
            onReviewSourceChanges={() => setSourceReviewOpen(true)}
            parseQueue={<PdfParseQueuePanel controller={parseQueue}
              onOpen={id => openWorkspaceSurface(entryContentSurface(id, 'pdf'))}
              onRetry={id => workspace.retryPdfParseForEntry(id, mineruEndpoint, parserApiKey)} />}
            error={workspace.error}
            entryExplorerOpen={librarySidebarMode === 'entry-details'}
            recentReadingEntryIds={recentReadingEntryIds}
            selectedEntry={sidebarEntry}
            onApplyEntryTagPaths={workspace.applyEntryTagPaths}
            zoteroNoteIds={sidebarEntry ? librarySourceCatalog.sources[sidebarEntry.id]?.zotero_note_ids : undefined}
            status={workspace.status}
            tags={workspace.tags}
            tagNotes={sidebarContext ? {
              contextTagId: sidebarContext.contextTagId,
              scope: surfaceKey(sidebarContext.surface),
              activeTarget: surfaceNoteTarget(focusedSurface),
              onOpen: (target, title, split) => openWorkspaceSurface(noteSurface(target, title), tagNoteOpenPane(surfaceLayout, target, split))
            } : undefined}
            onCreateMarkdownNote={createMarkdownNote}
            onDeleteMarkdownNote={deleteMarkdownNote}
            onAttachPdf={attachPdfToEntry}
            onUpdateEntry={workspace.updateWorkspaceEntry}
            onOpenMarkdownInPdfPane={(noteId) => {
              if (sidebarContext) {
                openMarkdownInPdfPane(sidebarContext.entryId, noteId, sidebarContext);
              }
            }}
            onOpenContentInRight={(contentId) => {
              if (sidebarContext) openEntryContentTab(sidebarContext.entryId, contentId, 'right', sidebarContext);
            }}
            onRenameMarkdownNote={renameMarkdownNote}
            onRenamePdfDisplayName={workspace.renameWorkspacePdfDisplayName}
            onOpenCreateEntryTab={openCreateEntryTab}
            onOpenTagEditorTab={openTagEditorTab}
            onEditEntry={entryId => openWorkspaceSurface({ kind: 'entry-overview', entryId,
              contextTagId: sidebarContext?.contextTagId, editRequestId: crypto.randomUUID() }, sidebarContext?.pane)}
            onSelectContent={selectEntryContent}
            onOpenTagDetails={(tagId) => selectLibraryTag(tagId, 'papers', true)}
            onSelectView={selectLibraryView}
            onClearFilters={clearLibraryFilters}
          />
        ) : sidebarOpen && sidePanel === 'search' ? (
          <SearchPanel
            buildStatus={vectorBuildStatus}
            root={workspace.root}
            status={workspace.status}
            onOpenResult={openSearchResult}
        onOpenSetting={openSetting}
        onOpenIdeation={() => {
          if (!workspace.root || workspace.status !== 'ready') return false;
          if (!openWorkspaceSurface({ kind: 'ideation' })) return false;
          setSidePanel('ideation'); setSidebarOpen(true); return true;
        }}
          />
        ) : null}
        <SidebarPanelSlot active={sidebarOpen && sidePanel === 'same-tag'}>
          <SameTagSidebar key={workspace.root} entries={entries} tags={workspace.tags} tagId={sameTagId} descendants={readingContext.descendants}
            onEditTags={openTagEditorTab}
            workspaceRoot={workspace.root} contextKey={readingContext.contextKey} contextReason={readingContext.reason} currentEntryId={readingContext.entryId}
            status={workspace.status} error={workspace.error} layout={surfaceLayout}
            onTagChange={readingContext.selectTag} onDescendantsChange={readingContext.setDescendants}
            onLocateEntry={readingContext.locateEntry}
            onOpenTagNote={(target, title, split) => openWorkspaceSurface(noteSurface(target, title), tagNoteOpenPane(surfaceLayout, target, split))}
            onRead={(entry, pane) => openWorkspaceSurface(tagReadingSurface(entry, sameTagId ?? undefined), pane)}
            onOpenContent={(entry, contentId, pane) => openWorkspaceSurface(entryContentSurface(entry.id, contentId, sameTagId ?? undefined), pane)}
            onDetails={entry => openWorkspaceSurface({ kind: 'entry-overview', entryId: entry.id, contextTagId: sameTagId ?? undefined })} />
        </SidebarPanelSlot>
        <SidebarPanelSlot active={sidebarOpen && sidePanel === 'assistant'}>
          <AssistantPanel
            pdfParseAction={pdfParseAction}
            researchModel={researchModel}
            researchOpenRequest={researchOpenRequest}
            activeEntry={activeEntry}
            activeNote={activeAssistantNote}
            activeSegment={activeAssistantSegmentForPanel}
            activeSurface={activeAssistantSurface}
            activeTag={activeTag}
            assistantContext={assistantContext}
            composerDraft={assistantComposerDraft}
            draftQuestion={assistantDraftQuestion}
            entries={entries}
            root={workspace.root}
            status={workspace.status}
            tags={workspace.tags}
            onApplyNoteProposal={applyAssistantNoteProposal}
            onApplyEntryMetaProposal={applyAssistantEntryMetaProposal}
            onApplyTagProposal={applyAssistantTagProposal}
            onAddAssistantContext={addAssistantContext}
            onClearAssistantContext={() => setAssistantContext({ items: [] })}
            onComposerDraftChange={setAssistantComposerDraft}
            onCreateAssistantEntry={async (title) => {
              const created = await workspace.createWorkspaceEntry(title);
              if (!created) {
                throw new Error('新建条目失败，请检查工作区状态后重试。');
              }
              return toLibraryEntry(created, tagPathById);
            }}
            onDraftQuestionConsumed={() => setAssistantDraftQuestion(null)}
            onExportConversation={exportAssistantConversation}
            onOpenSettings={openSettingsTab}
            onOpenResearchSettings={() => openSetting('tools-deep-research')}
            onOpenSource={openAssistantSource}
            onAddSciverseSource={addSciversePaperToLibrary}
            onReplaceAssistantContext={replaceAssistantContext}
            onRemoveAssistantContextItem={removeAssistantContextItem}
          />
        </SidebarPanelSlot>
        </WorkspaceSidebar>
        <SidebarBoundaryControl open={sidebarOpen} width={effectiveSidebarWidth} minWidth={SIDEBAR_MIN_WIDTH} maxWidth={sidebarMaxWidth}
          onExpand={() => setSidebarOpen(true)} onPointerDown={startSidebarResize} onKeyDown={resizeSidebarWithKeyboard} />
        {sidebarOpen ? (
          <div
            aria-hidden="true"
            className="app-sidebar-resize-preview"
            ref={sidebarResizePreviewRef}
            hidden
          />
        ) : null}
        <CardWorkspace directory={cardDirectory} entry={directoryEntry} entries={entries}
          onOpenEntry={openEntryTab} onOpenSource={openMarkdownSourceLink}
          onOpenIdeation={() => openWorkspaceSurface({ kind: 'ideation' })}>
        <ReaderPane
          pdfParseAction={pdfParseAction}
          onUpdateBrowser={(id, url, title, metadata) => dispatchSurface({ type: 'updateBrowser', id, url, title, metadata })}
          onUpdateTagDescription={workspace.updateWorkspaceTagDescription}
          onOpenTrash={() => selectLibraryView('trash')}
          key={workspace.root ?? 'no-workspace'}
          surfaceLayout={surfaceLayout}
          onOpenSurface={openWorkspaceSurface}
          onReplaceNewTab={replaceNewTab}
          onOpenTagReading={openTagReading}
          onFocusSurface={(pane) => dispatchSurface({ type: 'focus', pane })}
          activeTag={activeTag}
          annotationRecords={workspace.annotationRecords}
          markdownNoteRefreshById={markdownNoteRefreshById}
          pdfJumpByEntryId={pdfJumpByEntryId}
          pdfReaderReloadByEntryId={pdfReaderReloadByEntryId}
          sidePane={sidePane}
          entries={entries}
          trashedEntries={trashedEntries}
          trashItems={workspace.trashItems}
          isRefreshingParseStatus={workspace.isRefreshingParseStatus}
          libraryView={libraryView}
          librarySection={librarySection} onLibrarySectionChange={setLibrarySection}
          onLibraryViewChange={view => selectLibraryView(view, true)}
          onClearLibraryFilters={clearLibraryFilters}
          onOpenTagLibrary={(tagId, section) => selectLibraryTag(tagId, section, true)}
          libraryFilterResetKey={libraryFilterResetKey}
          recentReadingEntryIds={recentReadingEntryIds}
          tags={workspace.tags}
          themePreset={themePreset}
          themePresets={APP_THEME_PRESETS}
          uiScale={uiScale}
          workspaceRoot={workspace.root}
          onCreateEntry={(request) =>
            workspace.createLibraryEntry(request, mineruEndpoint, parserApiKey)
          }
          onMineruImported={() => workspace.refreshEntries()}
          librarySourceSync={sourceSyncForLibrary}
          librarySourceCatalog={librarySourceCatalog}
          mineruDrop={mineruDrop}
          onMineruDropConsumed={() => setMineruDrop(null)}
          onCreateEntryFinished={(result) => {
            if (result.parseSubmissionFailed) {
              dispatchSurface({ type: 'open', surface: { kind: 'create-entry' } });
              return;
            }

            changeLibraryContext(() => {
            // A successful creation is complete in the library. Close the creation tab
            // regardless of which pane it occupies, then return to the entry list.
            dispatchSurface({ type: 'close', pane: 'left', key: 'create-entry' });
            dispatchSurface({ type: 'close', pane: 'right', key: 'create-entry' });
            dispatchSurface({ type: 'open', pane: 'left', surface: { kind: 'library' } });
            setLibraryView(result.importedMineruClientResult ? 'parsed' : result.createdWithPdf ? 'parsing' : 'all');
            setActiveTag(null);
              setLibrarySection('papers');
            });
          }}
          onOpenMineruClientGuide={openMineruClientGuideTab}
          onCreateMarkdownSourceLink={workspace.createMarkdownSourceLink}
          onImportMarkdownNoteSegmentAsset={workspace.importMarkdownNoteSegmentAsset}
          onCreateTagPath={workspace.createTagPath}
          onDeleteEntry={deleteEntry}
          onDeleteMarkdownNote={deleteMarkdownNote}
          onDeleteTag={async (tagId) => {
            const affected = collectDescendantTagIds(workspace.tags, tagId);
            for (const affectedId of affected) {
              if (!await saveSegmentEditorsBeforeClose(`tag-reading:${affectedId}`) ||
                  !await saveSegmentEditorsBeforeClose(`tag-details:${affectedId}`) ||
                  !await saveSegmentEditorsBeforeClose(`library/tag:${affectedId}`) ||
                  !await saveMarkdownNotesForOwner(`tag-reading:${affectedId}`)) throw new Error('标签描述或笔记仍有未保存内容，请先保存后再移入回收站。');
            }
            await workspace.deleteWorkspaceTag(tagId);
            if (activeTag && affected.has(activeTag)) { setActiveTag(null); setLibrarySection('papers'); }
          }}
          onOpenCreateEntryTab={openCreateEntryTab}
          onOpenEntryExplorer={openEntryTab}
          onOpenEntryInSidePane={openEntryTabToRight}
          onOpenEntryNote={openEntryNote}
          onOpenAnnotation={openAnnotationRecord}
          onOpenSourceLink={openMarkdownSourceLink}
          onCloseSidePane={closeSidePane}
          onPurgeEntry={purgeEntry}
          onEmptyEntryTrash={workspace.emptyWorkspaceEntryTrash}
          onPurgeTrashItem={workspace.purgeWorkspaceTrashItem}
          onRenameTag={workspace.renameWorkspaceTag}
          onRestoreTagArchive={workspace.restoreWorkspaceTagArchive}
          onRefreshParseStatus={() => refreshParseStatus(true)}
          onRetryPdfParse={(entryId) =>
            workspace.retryPdfParseForEntry(entryId, mineruEndpoint, parserApiKey)
          }
          onStartPdfParse={(entryId) =>
            workspace.startQueuedPdfParseForEntry(entryId, mineruEndpoint, parserApiKey)
          }
          onRefreshAnnotations={workspace.refreshAnnotationCatalog}
          onBeforeWorkspaceChange={prepareWorkspaceChange}
          onCreateWorkspaceRoot={createWorkspace}
          onResetWorkspaceRoot={openDefaultWorkspace}
          parserEndpoint={mineruEndpoint}
          parserApiKey={parserApiKey}
          readerPreferences={readerPreferences}
          onParserEndpointChange={value => {
            window.localStorage.setItem(PARSER_ENDPOINT_STORAGE_KEY, getEffectiveParserEndpoint(value));
            setMineruEndpoint(value);
          }}
          onParserApiKeyChange={value => {
            if (value.trim()) window.localStorage.setItem(PARSER_API_KEY_STORAGE_KEY, value);
            else window.localStorage.removeItem(PARSER_API_KEY_STORAGE_KEY);
            setParserApiKey(value);
          }}
          onReaderPreferencesChange={updateReaderPreferences}
          onThemePresetChange={value => {
            window.localStorage.setItem(APP_THEME_STORAGE_KEY, value);
            setThemePreset(value);
          }}
          onUiScaleChange={value => { persistUiScale(value); setUiScale(value); }}
          onReadPdfReader={workspace.readEntryPdfReader}
          onReadMarkdownNote={workspace.readMarkdownNote}
          onToggleSidePanePinned={toggleSidePanePinned}
          onRestoreEntry={restoreEntry}
          onRestoreTrashItem={workspace.restoreWorkspaceTrashItem}
          onAddAssistantContext={addAssistantContext}
          onActiveSegmentChange={setActiveAssistantSegment}
          onApplyEntryTagPaths={workspace.applyEntryTagPaths}
          onUpdateEntry={workspace.updateWorkspaceEntry}
          onRefreshEntries={() => workspace.refreshEntries()}
          onFetchPdf={fetchPdfForEntry}
          onAttachPdf={attachPdfToEntry}
          onCreatePdfVersion={createPdfVersion}
          onImportMineruClientResult={workspace.importMineruClientResultForEntry}
          onReplaceReadingPdf={workspace.replaceReadingPdfForEntry}
          onExportTranslationNote={exportEntryTranslation}
          onSaveAnnotation={workspace.saveAnnotation}
          onDeleteAnnotation={workspace.removeAnnotation}
          onSaveSegmentNote={async (entryId, segmentUid, text) => {
            return workspace.saveSegmentNote(entryId, segmentUid, text);
          }}
          onDeleteSegmentNote={(entryId, segmentUid) =>
            workspace.removeSegmentNote(entryId, segmentUid)
          }
          onSaveMarkdownNote={saveMarkdownNote}
          onSelectEntry={id => { workspace.setSelectedEntryId(id); setSidePanel('details'); setSidebarOpen(true); }}
          onSelectTag={selectLibraryTag}
          onSwitchWorkspaceRoot={switchWorkspace}
          onWorkspaceSplitLeftWidthChange={resizeWorkspaceSplitLeft}
          onWorkspaceSplitLeftWidthPreview={previewWorkspaceSplitLeft}
          workspaceSplitLeftWidth={workspaceSplitLeftWidth}
          selectedEntryId={workspace.selectedEntryId}
          status={workspace.status}
        />
        </CardWorkspace>
      </main>
      </IdeationProvider>
      </DailyProvider>
      </WorkspaceNotesProvider>
      </NoteReviewProvider>
      </AssistantReplyActionsContext.Provider>
      </ResearchPaperActionsProvider>
      {ONBOARDING_GUIDE_VISIBLE && <OnboardingGuide root={workspace.root} ready={workspace.status === 'ready'} entries={workspace.entries}
        selectedEntryId={workspace.selectedEntryId} layout={surfaceLayout}
        onImportSample={async () => {
          const root = workspace.root;
          if (!root) throw new Error('请先打开资料库。');
          const entry = await importOnboardingPaper(root);
          await workspace.refreshEntries(root);
          if (onboardingRootRef.current !== root) throw new Error('资料库已切换，演示资料保留在原资料库。请在当前资料库重新打开引导。');
          return entry.id;
        }}
        onRoute={(route, entryId) => {
          if (route === 'library') { setSidePanel('library'); setSidebarOpen(true); openWorkspaceSurface({ kind:'library' }); }
          else if (route === 'library-sidebar') { setSidePanel('library'); setSidebarOpen(true); }
          else if (route === 'search') { setSidePanel('search'); setSidebarOpen(true); }
          else if (route === 'tag-reading') { setSidePanel('same-tag'); setSidebarOpen(true); }
          else if (route === 'settings') openSettingsTab();
          else if (route === 'create') openWorkspaceSurface({ kind:'create-entry' });
          else if (route === 'mineru-guide') openWorkspaceSurface({ kind:'mineru-client-guide' });
          else if (route === 'parser') openSetting('parser-service');
          else if (route === 'parser-zip') openSetting('parser-zip');
          else if (route === 'models') openSetting('models-connections');
          else if (route === 'translation') openSetting('translation-model');
          else if (route === 'onboarding-settings') openSetting('data-onboarding');
          else if (route === 'note' && entryId) {
            const notes = entries.find(entry => entry.id === entryId)?.contents ?? [];
            const note = notes.slice().reverse().find(item => item.kind === 'note');
            if (note?.kind === 'note') openEntryContentTab(entryId, `note:${note.note_id}`);
            else { openEntryContentTab(entryId, 'overview'); setSidePanel('details'); setSidebarOpen(true); }
          }
          else if (route === 'pdf-note' && entryId) {
            const notes = entries.find(entry => entry.id === entryId)?.contents ?? [];
            const note = notes.slice().reverse().find(item => item.kind === 'note');
            if (note?.kind === 'note') openMarkdownInPdfPane(entryId, note.note_id);
            else { openEntryContentTab(entryId, 'overview'); setSidePanel('details'); setSidebarOpen(true); }
          }
          else if (route === 'split-pdf' && entryId) {
            const leftPdf = surfaceLayout.left.kind === 'pdf' && surfaceLayout.left.entryId === entryId;
            const rightPdf = surfaceLayout.right?.kind === 'pdf' && surfaceLayout.right.entryId === entryId;
            if (!leftPdf && !rightPdf) {
              const source = entryContentSurface(entryId, 'pdf');
              openEntryContentTab(entryId, 'pdf', 'left');
              dispatchSurface({ type:'duplicate', key:surfaceKey(source), pane:'right', viewId:crypto.randomUUID() });
            } else if (!rightPdf && leftPdf) {
              dispatchSurface({ type:'duplicate', key:surfaceKey(surfaceLayout.left), pane:'right', viewId:crypto.randomUUID() });
            } else if (!leftPdf && rightPdf && surfaceLayout.right) {
              dispatchSurface({ type:'duplicate', key:surfaceKey(surfaceLayout.right), pane:'left', viewId:crypto.randomUUID() });
            }
          }
          else if ((route === 'pdf' || route === 'reflow') && entryId) openEntryContentTab(entryId, route);
          else if (route === 'details' && entryId) { workspace.setSelectedEntryId(entryId); openEntryContentTab(entryId, 'overview'); setSidePanel('details'); setSidebarOpen(true); }
          else if (route === 'assistant') { if (entryId) openEntryContentTab(entryId, 'pdf'); setSidePanel('assistant'); setSidebarOpen(true); }
        }} />}
      <footer className="statusbar">
        <AppearanceExit />
        <button type="button">侧栏</button>
        <span>严格来源：已开启</span>
        <span>解析器：{workspace.isParsingPdf ? '运行中' : '就绪'}</span>
        <span title={mineruEndpoint}>Parser: {mineruEndpoint}</span>
        <span>{vectorStatusText}</span>
        <span>{entries.length} 个条目</span>
        <span>{selectedEntry?.title ?? '未选择条目'}</span>
        <JobStatusDock jobs={visibleBackgroundJobs} assistantTasks={dockTasks} entryTitles={taskEntryTitles}
          onOpenAssistantTask={id => {
            if (id !== RESEARCH_DOCK_ID) { assistantTaskDock.openTask(id); return; }
            const taskId = researchModel.status?.active?.installation ? null : researchModel.status?.active?.id ?? researchModel.status?.pending_task_id;
            if (taskId) researchModel.select(taskId);
            setResearchOpenRequest(value => value + 1); showAssistantTasks();
          }} onStopAssistantTask={id => { if (id === RESEARCH_DOCK_ID) void researchModel.command({ kind: 'cancel' }); else assistantTaskDock.stopTask(id); }}
          onOpenNotification={item => { if (item.navigation?.kind === 'cloud-sync') openSyncIssues(item.navigation.root); }}
          onOpenJob={job => {
            if (job.id.startsWith('cloud-task:') && job.scope) { openSyncIssues(job.scope.root); return; }
            const scope = job.scope;
            if (scope?.root !== workspace.root || scope.kind !== 'entry') return;
            const entry = workspace.entries.find(item => item.id === scope.entry_id);
            if (!entry) { notify({ title: '原条目已不可用', description: '请在条目库或回收站核对。' }); return; }
            openEntryContentTab(entry.id, job.kind === 'folding' ? 'reflow' : entry.pdf ? 'pdf' : 'overview');
            if (job.kind === 'parser') { setSidePanel('library'); setSidebarOpen(true); }
          }} />
        <button type="button">辅助栏</button>
      </footer>
    </div>
    </SourceLocalCopyProvider>
    </EditRecoveryRoot.Provider>
    </PdfDuplicateReviewContext.Provider>
  );
}

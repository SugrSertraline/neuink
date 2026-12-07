import { EntryPaperCards } from '@/modules/ideation/EntryPaperCards';
import { SelectionCardExtractDialog } from '@/modules/ideation/SelectionCardExtractDialog';
import { useSelectionCardExtraction } from '@/modules/ideation/useSelectionCardExtraction';
import { withListItemSegments } from '@/shared/lib/listItemSegments';
import { SegmentBookmarksProvider, usePublishSegmentNotes, type SetSegmentBookmark } from './SegmentBookmarks';
import {
  FileText,
  ListTodo,
  MessageSquareText
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { SegmentRecordsHeader } from './SegmentRecordsHeader';
import { SegmentRecordsLoadStatus } from './SegmentRecordsLoadStatus';
import { useSegmentRecordsData } from './useSegmentRecordsData';
import { TabsContent } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { useToast } from '@/shared/hooks/useToast';
import type { PdfReaderResponse } from '@/shared/ipc/workspaceApi';
import type { ReaderPreferences } from '@/shared/lib/readerPreferences';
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
  SourceLink,
  TagMeta,
  TrashItem
} from '@/shared/types/domain';
import { MarkdownNoteEditor } from '../../notes/components/MarkdownNoteEditor';
import type { SourceLinkOpenTarget } from '../../notes/editor/SourceLinkNode';
import type { WorkspaceReaderSurfaceKind } from '@/app/workspaceSurfacePairing';
import { SegmentAnnotationEditor } from '../../annotations/components/SegmentAnnotationEditor';

import type { LibraryEntry } from '../../library/components/LibrarySidebar';
import type {
  MarkdownNoteTarget,
  PdfJumpRequest,
  SidePaneState,
  SourceBacklink,
  SourceBacklinksBySegmentUid
} from '../types';
import { MineruPdfReader } from './MineruPdfReader';
import { EntryContentHeader } from './EntryContentHeader';
import { EntryOverview } from './EntryOverview';
import type { EntryPdfHandlers } from '@/modules/library/components/EntryPdfActions';
import { TrashItemsView } from './TrashItemsView';
import {
  ReaderEmptyState,
  ReaderSurfaceBody,
  readerSelectableItemClass
} from './ReaderSurfacePrimitives';
import { SegmentNoteEditor } from './pdf-reader/SegmentNoteEditor';
import { checkpointEditRecovery, forgetEditRecovery, recoveryAvailable, recoveryDraftKey } from '@/shared/lib/editRecovery';
import { mergePdfAnnotationAnchorSegments } from './pdf-reader/pdfPageAnnotations';
import { hasNoteText, logicalSegmentUid } from './pdf-reader/readerUtils';
import { buildSegmentNoteLookup } from './pdf-reader/segmentNoteLookup';
import { segmentNoteErrorMessage } from './pdf-reader/segmentNoteError';
import {
  getSegmentNoteValidation,
  getSegmentNoteVisibleText
} from './pdf-reader/segmentNoteLimits';
import { usePdfBytes } from './pdf-reader/usePdfBytes';
import { usePdfDocument } from './pdf-reader/usePdfDocument';
import { ReflowEntryReader } from './reflow/ReflowEntryReader';
import {
  hasUnsavedSegmentEditors,
  registerSegmentEditorCloseHandler,
  setSegmentEditorDirty
} from './segmentEditorDirtyRegistry';

type EntryWorkspaceViewProps = EntryPdfHandlers & {
  editRequestId?: string;
  activeContentId: string | null;
  entry: LibraryEntry;
  standalone?: boolean;
  tabValue: string;
  editorScopeKey: string;
  workspaceRoot: string | null;
  markdownNoteRefreshById: Record<string, number>;
  pdfJumpRequest: PdfJumpRequest | null;
  pdfReaderReloadKey: number;
  segmentRecordReloadKey: number;
  pairedMarkdownNoteTarget: MarkdownNoteTarget | null;
  focusedSegmentUid?: string;
  initialRecordMode: 'note' | 'annotation';
  linkedSegment: {
    mode: 'note' | 'annotation';
    requestKey: number;
    segmentUid: string;
    source: 'pdf' | 'segment-notes' | 'reflow';
  } | null;
  reflowSyncSegment: { requestKey: number; segmentUid: string; sentenceIndex?: number } | null;
  splitReaderLinked: boolean;
  segmentRecordsLinkedReader: WorkspaceReaderSurfaceKind | null;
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
  tags: TagMeta[];
  trashItems: TrashItem[];
  onReaderPreferencesChange: (preferences: ReaderPreferences) => void;
  onOpenContent: (contentId: 'pdf' | 'reflow' | 'segment-notes' | 'source-links') => void;
  onApplyEntryTagPaths: (entryId: string, tagPaths: string[]) => Promise<unknown> | unknown;
  onUpdateEntry: (
    entryId: string,
    request: { fields: Record<string, string>; tagPaths: string[]; title: string }
  ) => Promise<unknown> | unknown;
  onRefreshEntries: () => Promise<void>;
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
  onReadMarkdownNote: (entryId: string, noteId: string) => Promise<NoteDocument>;
  onReadPdfReader: (entryId: string) => Promise<PdfReaderResponse>;
  onRetryPdfParse: (entryId: string) => Promise<void> | void;
  onStartPdfParse: (entryId: string) => Promise<void> | void;
  onCloseSidePane: () => void;
  onOpenSourceLink: (target: SourceLinkOpenTarget) => void;
  onOpenSourceBacklink: (backlink: SourceBacklink) => void;
  onOpenSegmentNotesSurface: (segmentUid: string, mode?: 'note' | 'annotation') => void;
  onOpenAnnotationsSurface: (segmentUid: string) => void;
  onShowAllSegmentNotes: () => void;
  onAddAssistantContext?: (
    context: AssistantContextInput,
    options?: AssistantContextAddOptions
  ) => void;
  onActiveSegmentChange?: (segment: AssistantActiveSegment | null) => void;
  onReflowSegmentClick?: (segmentUid: string, pageIdx: number) => void;
  onFocusLinkedSegment: (segmentUid: string, mode?: 'note' | 'annotation') => void;
  onSharedSegmentNoteDraftChange: (segmentUid: string, text: string | null) => void;
  onLocateSegmentInPdf: (segmentUid: string, pageIdx: number) => void;
  onLocateAnnotationInPdf: (
    annotationId: AnnotationId,
    segmentUid: string,
    pageIdx: number,
  ) => void;
  onConsumePendingSourceLinkInsertion: (entryId: string, noteId: string, linkId: string) => void;
  onConsumePendingNoteImageInsertion: (entryId: string, noteId: string, imageId: string) => void;
  onExportTranslationNote: (entryId: string, title: string, markdown: string) => Promise<void>;
  onQueuePendingSourceLinkInsertion: (entryId: string, noteId: string, link: SourceLink) => void;
  onQueuePendingNoteImageInsertion: (
    entryId: string,
    noteId: string,
    image: { alt?: string | null; id: string; markdownPath: string }
  ) => void;
  onToggleSidePanePinned: () => void;
  onSaveMarkdownNote: (
    entryId: string,
    noteId: string,
    title: string,
    markdown: string,
    links?: SourceLink[] | null,
    expectedRevision?: string | null
  ) => Promise<NoteDocument>;
  onSaveSegmentNote: (entryId: string, segmentUid: string, text: string) => Promise<SegmentBlockNote[]>;
  onSetSegmentBookmark?: SetSegmentBookmark;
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
  onEmptyEntryTrash: (entryId: string) => Promise<void> | void;
  onPurgeEntry: (entryId: string) => Promise<void> | void;
  onPurgeTrashItem: (entryId: string, trashId: string) => Promise<void> | void;
  onRestoreEntry: (entryId: string) => Promise<void> | void;
  onRestoreTrashItem: (entryId: string, trashId: string) => Promise<void> | void;
};

export function EntryWorkspaceView({
  editRequestId,
  activeContentId,
  entry,
  standalone = false,
  tabValue,
  editorScopeKey,
  workspaceRoot,
  markdownNoteRefreshById,
  pdfJumpRequest,
  pdfReaderReloadKey,
  segmentRecordReloadKey,
  pairedMarkdownNoteTarget,
  focusedSegmentUid,
  initialRecordMode,
  linkedSegment,
  reflowSyncSegment,
  splitReaderLinked,
  segmentRecordsLinkedReader,
  sharedSegmentNoteDrafts,
  pendingSourceLinkInsertion,
  pendingNoteImageInsertion,
  sourceBacklinksBySegmentUid,
  sidePane,
  sidePaneEntry,
  readerPreferences,
  tags,
  trashItems,
  onReaderPreferencesChange,
  onOpenContent,
  onApplyEntryTagPaths,
  onUpdateEntry,
  onRefreshEntries,
  onFetchPdf,
  onAttachPdf,
  onCreatePdfVersion,
  onImportMineruClientResult,
  onReplaceReadingPdf,
  onCreateMarkdownSourceLink,
  onImportMarkdownNoteSegmentAsset,
  onReadMarkdownNote,
  onReadPdfReader,
  onRetryPdfParse,
  onStartPdfParse,
  onCloseSidePane,
  onOpenSourceLink,
  onOpenSourceBacklink,
  onOpenSegmentNotesSurface,
  onOpenAnnotationsSurface,
  onShowAllSegmentNotes,
  onAddAssistantContext,
  onActiveSegmentChange,
  onReflowSegmentClick,
  onFocusLinkedSegment,
  onSharedSegmentNoteDraftChange,
  onLocateSegmentInPdf,
  onLocateAnnotationInPdf,
  onConsumePendingSourceLinkInsertion,
  onConsumePendingNoteImageInsertion,
  onExportTranslationNote,
  onQueuePendingSourceLinkInsertion,
  onQueuePendingNoteImageInsertion,
  onToggleSidePanePinned,
  onSaveMarkdownNote,
  onSaveSegmentNote,
  onSetSegmentBookmark,
  onDeleteSegmentNote,
  onSaveAnnotation,
  onDeleteAnnotation,
  onEmptyEntryTrash,
  onPurgeEntry,
  onPurgeTrashItem,
  onRestoreEntry,
  onRestoreTrashItem
}: EntryWorkspaceViewProps) {
  const selectionCard = useSelectionCardExtraction(workspaceRoot, entry.id,
    activeContentId === 'pdf' || activeContentId === 'reflow' ? editorScopeKey : null);
  const note = activeContentId?.startsWith('note:')
    ? entry.contents.find((content) => content.kind === 'note' && `note:${content.note_id}` === activeContentId)
    : null;
  const noteRefreshKey = note ? (markdownNoteRefreshById[`${entry.id}:${note.note_id}`] ?? 0) : 0;
  const pendingSourceLinkForCurrentNote =
    note &&
    pendingSourceLinkInsertion?.entryId === entry.id &&
    pendingSourceLinkInsertion.noteId === note.note_id
      ? pendingSourceLinkInsertion.link
      : null;
  const pendingNoteImageForCurrentNote =
    note &&
    pendingNoteImageInsertion?.entryId === entry.id &&
    pendingNoteImageInsertion.noteId === note.note_id
      ? pendingNoteImageInsertion
      : null;
  const recordsData = useSegmentRecordsData({ entryId: entry.id, workspaceRoot,
    enabled: activeContentId === 'segment-notes' && Boolean(entry.pdfFileName),
    refreshKey: `${pdfReaderReloadKey}:${segmentRecordReloadKey}`, load: onReadPdfReader });
  const readerData = recordsData.data;
  const recordPdfBytes = usePdfBytes(
    activeContentId === 'segment-notes' ? readerData?.pdf_path ?? null : null,
    entry.pdfContentHash
  );
  const recordPdfState = usePdfDocument(
    recordPdfBytes.status === 'ready' ? recordPdfBytes.bytes : null
  );

  const content = (
    <SegmentBookmarksProvider key={`${workspaceRoot}:${entry.id}`} save={onSetSegmentBookmark}>
      <div className="grid h-full min-h-0 min-w-0 gap-3">
        <Card className={cn('grid h-full min-h-0 min-w-0 grid-rows-[minmax(0,1fr)] rounded-none py-0', activeContentId === 'overview' && 'border-0 shadow-none ring-0')}>
          <CardContent className="min-h-0 min-w-0 overflow-hidden p-0">
            {activeContentId === 'pdf' ? (
              <div className={cn('size-full min-h-0 min-w-0')}>
                <MineruPdfReader
                  onExtractCard={selectionCard.start}
                  entry={entry}
                  editorScopeKey={editorScopeKey}
                  workspaceRoot={workspaceRoot}
                  markdownNoteRefreshById={markdownNoteRefreshById}
                  jumpRequest={pdfJumpRequest}
                  recordReloadKey={segmentRecordReloadKey}
                  reloadKey={pdfReaderReloadKey}
                  pairedMarkdownNoteTarget={pairedMarkdownNoteTarget}
                  sharedSegmentNoteDrafts={sharedSegmentNoteDrafts}
	                  pendingSourceLinkInsertion={pendingSourceLinkInsertion}
	                  pendingNoteImageInsertion={pendingNoteImageInsertion}
	                  sourceBacklinksBySegmentUid={sourceBacklinksBySegmentUid}
	                  sidePane={sidePane}
                  sidePaneEntry={sidePaneEntry}
                  readerPreferences={readerPreferences}
                  onReaderPreferencesChange={onReaderPreferencesChange}
                  onApplyEntryTagPaths={onApplyEntryTagPaths}
                  onCreateMarkdownSourceLink={onCreateMarkdownSourceLink}
                  onImportMarkdownNoteSegmentAsset={onImportMarkdownNoteSegmentAsset}
                  onReadMarkdownNote={onReadMarkdownNote}
                  onReadPdfReader={onReadPdfReader}
                  onRefreshEntries={onRefreshEntries}
                  onRetryPdfParse={onRetryPdfParse}
                  onStartPdfParse={onStartPdfParse}
	                  onCloseSidePane={onCloseSidePane}
	                  onOpenSourceLink={onOpenSourceLink}
                  onOpenSourceBacklink={onOpenSourceBacklink}
                  onOpenSegmentNotesSurface={onOpenSegmentNotesSurface}
                  onOpenAnnotationsSurface={onOpenAnnotationsSurface}
	                  onAddAssistantContext={onAddAssistantContext}
                  onActiveSegmentChange={onActiveSegmentChange}
                  onConsumePendingSourceLinkInsertion={onConsumePendingSourceLinkInsertion}
                  onConsumePendingNoteImageInsertion={onConsumePendingNoteImageInsertion}
                  onDeleteAnnotation={onDeleteAnnotation}
                  onExportTranslationNote={onExportTranslationNote}
                  onQueuePendingSourceLinkInsertion={onQueuePendingSourceLinkInsertion}
                  onQueuePendingNoteImageInsertion={onQueuePendingNoteImageInsertion}
                  onToggleSidePanePinned={onToggleSidePanePinned}
                  onSaveMarkdownNote={onSaveMarkdownNote}
                  onSaveAnnotation={onSaveAnnotation}
                  onSaveSegmentNote={onSaveSegmentNote}
                  onSharedSegmentNoteDraftChange={onSharedSegmentNoteDraftChange}
                  syncOnlyOnSegmentClick={splitReaderLinked}
                  sentenceLinkEnabled={splitReaderLinked}
                />
              </div>
            ) : null}
            {activeContentId === 'reflow' ? (
              <div className="size-full min-h-0 min-w-0">
                <ReflowEntryReader
                  onExtractCard={selectionCard.start}
                  jumpRequest={!reflowSyncSegment && pdfJumpRequest?.targetSurfaceKey ? pdfJumpRequest : null}
                  recordReloadKey={segmentRecordReloadKey}
                  entry={entry}
                  editorScopeKey={editorScopeKey}
                  pairedMarkdownNoteTarget={pairedMarkdownNoteTarget}
                  readerPreferences={readerPreferences}
                  sourceBacklinksBySegmentUid={sourceBacklinksBySegmentUid}
                  onDeleteAnnotation={onDeleteAnnotation}
                  onCreateMarkdownSourceLink={onCreateMarkdownSourceLink}
                  onQueuePendingSourceLinkInsertion={onQueuePendingSourceLinkInsertion}
                  onOpenSourceBacklink={onOpenSourceBacklink}
                  onAddAssistantContext={onAddAssistantContext}
                  onSaveAnnotation={onSaveAnnotation}
                  onExportTranslationNote={onExportTranslationNote}
                  onReaderPreferencesChange={onReaderPreferencesChange}
                  workspaceRoot={workspaceRoot}
                  onReadPdfReader={onReadPdfReader}
                  onOpenSegmentNotesSurface={onOpenSegmentNotesSurface}
                  onOpenAnnotationsSurface={onOpenAnnotationsSurface}
                  onSaveSegmentNote={onSaveSegmentNote}
                  suppressClickOverlay={splitReaderLinked}
                  syncSegmentUid={reflowSyncSegment?.segmentUid}
                  syncRequestKey={reflowSyncSegment?.requestKey}
                  syncSentenceIndex={reflowSyncSegment?.sentenceIndex}
                  onSegmentClick={(segment) => onReflowSegmentClick?.(segment.uid, segment.page_idx)}
                />
              </div>
            ) : null}
            {note ? (
              <div className="size-full min-h-0 min-w-0 overflow-hidden">
                <MarkdownNoteEditor
                  entryId={entry.id}
                  entryTitle={entry.title}
                  fallbackTitle={note.title}
                  noteId={note.note_id}
                  refreshKey={noteRefreshKey}
                  sourceLinkToInsert={pendingSourceLinkForCurrentNote}
                  noteImageToInsert={pendingNoteImageForCurrentNote}
                  workspaceRoot={workspaceRoot}
                  onCreateSourceLinkFromPaste={(sourceEntryId, segmentUid) =>
                    onCreateMarkdownSourceLink(entry.id, note.note_id, sourceEntryId, segmentUid)
                  }
                  onLoadNote={() => onReadMarkdownNote(entry.id, note.note_id)}
                  onOpenSourceLink={onOpenSourceLink}
                  onNoteImageInserted={(imageId) =>
                    onConsumePendingNoteImageInsertion(entry.id, note.note_id, imageId)
                  }
                  onSaveNote={(title, markdown, links, expectedRevision) =>
                    onSaveMarkdownNote(
                      entry.id,
                      note.note_id,
                      title,
                      markdown,
                      links,
                      expectedRevision
                    )
                  }
                  onSourceLinkInserted={(link) =>
                    onConsumePendingSourceLinkInsertion(entry.id, note.note_id, link.link_id)
                  }
                />
              </div>
            ) : null}
            {activeContentId === 'paper-cards' ? <div className="flex h-full min-h-0 flex-col overflow-hidden">
              <EntryContentHeader contentTitle="论文卡片" entryTitle={entry.title} />
              <div className="min-h-0 flex-1 overflow-y-auto p-4"><div className="mx-auto max-w-4xl"><EntryPaperCards entryId={entry.id} parsed={entry.status === 'Parsed'} onOpenSource={onOpenSourceLink} /></div></div>
            </div> : null}
            {activeContentId === 'overview' ? (
              <EntryOverview
                editRequestId={editRequestId}
                key={`${workspaceRoot}:${entry.id}`}
                editorScopeKey={editorScopeKey}
                entry={entry}
                sourceBacklinksBySegmentUid={sourceBacklinksBySegmentUid}
                tags={tags}
                workspaceRoot={workspaceRoot}
                onReparsePdf={onRetryPdfParse}
                onFetchPdf={onFetchPdf} onAttachPdf={onAttachPdf}
                onCreatePdfVersion={onCreatePdfVersion}
                onImportMineruClientResult={onImportMineruClientResult}
                onReplaceReadingPdf={onReplaceReadingPdf}
                onApplyEntryTagPaths={onApplyEntryTagPaths}
                onOpenContent={onOpenContent}
                onUpdateEntry={onUpdateEntry}
                onRefreshEntries={onRefreshEntries}
                titleCheckReloadKey={pdfReaderReloadKey}
              />
            ) : null}
            {activeContentId === 'segment-notes' ? (
              <SegmentNotesOverview
                entry={entry}
                editorScopeKey={editorScopeKey}
                focusedSegmentUid={focusedSegmentUid}
                initialMode={initialRecordMode}
                linkedSegment={linkedSegment}
                linkedReaderKind={segmentRecordsLinkedReader}
                pdfDocument={recordPdfState.status === 'ready' ? recordPdfState.document : null}
                readerData={readerData}
                loadError={recordsData.error}
                loading={recordsData.loading}
                onRetry={recordsData.retry}
                sharedDrafts={sharedSegmentNoteDrafts}
                workspaceRoot={workspaceRoot}
                onFocusSegment={onFocusLinkedSegment}
                onLocateSegment={onLocateSegmentInPdf}
                onLocateAnnotation={onLocateAnnotationInPdf}
                onDeleteAnnotation={onDeleteAnnotation}
                  onSaveSegmentNote={onSaveSegmentNote}
                onDeleteSegmentNote={onDeleteSegmentNote}
                onSaveAnnotation={onSaveAnnotation}
                onSharedDraftChange={onSharedSegmentNoteDraftChange}
              />
            ) : null}
            {activeContentId === 'entry-trash' ? (
              <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden">
                <EntryContentHeader contentTitle="回收站" entryTitle={entry.title} />
                <div className="min-h-0 overflow-auto p-3">
                  <TrashItemsView
                    items={trashItems}
                    showEntry={false}
                    onEmpty={() => onEmptyEntryTrash(entry.id)}
                    onPurgeEntry={onPurgeEntry}
                    onPurgeItem={onPurgeTrashItem}
                    onRestoreEntry={onRestoreEntry}
                    onRestoreItem={onRestoreTrashItem}
                  />
                </div>
              </div>
            ) : null}
            {!activeContentId || (!note && !['pdf', 'reflow', 'overview', 'paper-cards', 'segment-notes', 'entry-trash'].includes(activeContentId)) ? (
              <div className="p-4">
                <EmptyWorkspace entry={entry} />
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
      <SelectionCardExtractDialog {...selectionCard} />
    </SegmentBookmarksProvider>
  );

  if (standalone) {
    return content;
  }

  return (
    <TabsContent className="m-0 h-full min-h-0 min-w-0" forceMount value={tabValue}>
      {content}
    </TabsContent>
  );
}

function SegmentNotesOverview({
  entry,
  editorScopeKey,
  focusedSegmentUid,
  initialMode,
  linkedSegment,
  linkedReaderKind,
  pdfDocument,
  readerData,
  loadError,
  loading,
  onRetry,
  sharedDrafts,
  workspaceRoot,
  onFocusSegment,
  onLocateSegment,
  onLocateAnnotation,
  onDeleteAnnotation,
  onSaveAnnotation,
  onSaveSegmentNote,
  onDeleteSegmentNote,
  onSharedDraftChange
}: {
  entry: LibraryEntry;
  editorScopeKey: string;
  focusedSegmentUid?: string;
  initialMode: 'note' | 'annotation';
  linkedSegment: EntryWorkspaceViewProps['linkedSegment'];
  linkedReaderKind: WorkspaceReaderSurfaceKind | null;
  pdfDocument: import('pdfjs-dist').PDFDocumentProxy | null;
  readerData: PdfReaderResponse | null;
  loadError: string | null;
  loading: boolean;
  onRetry: () => void;
  sharedDrafts: Record<string, string>;
  workspaceRoot: string | null;
  onFocusSegment: (segmentUid: string, mode?: 'note' | 'annotation') => void;
  onLocateSegment: (segmentUid: string, pageIdx: number) => void;
  onLocateAnnotation: (
    annotationId: AnnotationId,
    segmentUid: string,
    pageIdx: number,
  ) => void;
  onDeleteAnnotation: (entryId: string, annotationId: AnnotationId) => Promise<Annotation[]>;
  onSaveAnnotation: (entryId: string, annotation: {
    annotationId?: AnnotationId | null;
    content: string;
    importance: AnnotationImportance;
    kind: string;
    segmentUid: string;
    textSelection?: AnnotationTextSelection | null;
  }) => Promise<Annotation[]>;
  onSaveSegmentNote: (
    entryId: string,
    segmentUid: string,
    text: string
  ) => Promise<SegmentBlockNote[]>;
  onDeleteSegmentNote: (entryId: string, segmentUid: string) => Promise<SegmentBlockNote[]>;
  onSharedDraftChange: (segmentUid: string, text: string | null) => void;
}) {
  const { notify } = useToast();
  const noteDraftOwnerId = `segment-record-note:${useId()}`;
  const [notes, setNotes] = useState<SegmentBlockNote[]>(() => readerData?.segment_notes ?? []);
  usePublishSegmentNotes(notes);
  useEffect(() => {
    setNotes(readerData?.segment_notes ?? []);
  }, [readerData?.segment_notes]);
  const parsedSourceSegments = useMemo(() => readerData?.segments ?? [], [readerData?.segments]);
  const sourceAnnotations = useMemo(() => readerData?.annotations ?? [], [readerData?.annotations]);
  const [followPdf, setFollowPdf] = useState(true);
  const [recordListCollapsed, setRecordListCollapsed] = useState(false);
  const [recordFilter, setRecordFilter] = useState<'all' | 'note' | 'annotation' | 'highlight' | 'bookmark'>(
    initialMode === 'annotation' ? 'annotation' : 'all'
  );
  const [detailMode, setDetailMode] = useState<'note' | 'annotation'>(
    linkedSegment?.mode ?? initialMode
  );
  const [annotations, setAnnotations] = useState(sourceAnnotations);
  const sourceSegments = useMemo(
    () => mergePdfAnnotationAnchorSegments(withListItemSegments(parsedSourceSegments), annotations),
    [annotations, parsedSourceSegments]
  );
  const [annotationBusy, setAnnotationBusy] = useState(false);
  const [selectedSegmentUid, setSelectedSegmentUid] = useState<string | null>(
    linkedSegment?.segmentUid ?? focusedSegmentUid ?? null
  );
  const [pendingSegmentUid, setPendingSegmentUid] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [baseline, setBaseline] = useState('');
  const [busy, setBusy] = useState(false);
  const [clearNoteConfirmOpen, setClearNoteConfirmOpen] = useState(false);
  const lastSharedDraftRef = useRef<{ segmentUid: string; text: string | undefined } | null>(null);

  const segmentByUid = useMemo(() => {
    const next = new Map<string, (typeof sourceSegments)[number]>();
    for (const segment of sourceSegments) {
      next.set(segment.uid, segment);
      if (!next.has(logicalSegmentUid(segment))) {
        next.set(logicalSegmentUid(segment), segment);
      }
    }
    return next;
  }, [sourceSegments]);
  const visibleNotes = useMemo(
    () => notes.filter((note) => hasNoteText(note.text) || note.bookmarked),
    [notes]
  );
  const noteBySegmentUid = useMemo(
    () => buildSegmentNoteLookup(visibleNotes, sourceSegments),
    [visibleNotes, sourceSegments]
  );
  const recordItems = useMemo(() => {
    const records = new Map<string, {
      annotations: Annotation[];
      logicalUid: string;
      note: SegmentBlockNote | null;
      segment: (typeof sourceSegments)[number] | null;
    }>();
    const ensureRecord = (segmentUid: string) => {
      const segment = segmentByUid.get(segmentUid) ?? null;
      const logicalUid = segment ? logicalSegmentUid(segment) : segmentUid;
      const current = records.get(logicalUid) ?? {
        annotations: [],
        logicalUid,
        note: null,
        segment
      };
      if (!current.segment && segment) current.segment = segment;
      records.set(logicalUid, current);
      return current;
    };
    for (const note of visibleNotes) ensureRecord(note.segment_uid).note = note;
    for (const annotation of annotations) ensureRecord(annotation.segment_uid).annotations.push(annotation);
    return Array.from(records.values())
      .filter((record) => {
        if (recordFilter === 'note') return Boolean(record.note);
        if (recordFilter === 'bookmark') return Boolean(record.note?.bookmarked);
        if (recordFilter === 'annotation') return record.annotations.length > 0;
        if (recordFilter === 'highlight') {
          return record.annotations.some((annotation) => annotation.kind === 'highlight');
        }
        return true;
      })
      .sort((left, right) =>
        (left.segment?.page_idx ?? Number.MAX_SAFE_INTEGER) -
        (right.segment?.page_idx ?? Number.MAX_SAFE_INTEGER)
      );
  }, [annotations, recordFilter, segmentByUid, sourceSegments, visibleNotes]);
  const selectedSegment = selectedSegmentUid ? segmentByUid.get(selectedSegmentUid) ?? null : null;
  const selectedLogicalUid = selectedSegment
    ? logicalSegmentUid(selectedSegment)
    : selectedSegmentUid;
  const dirty = draft !== baseline;
  const savingNoteRef = useRef(false);
  const liveNote = useRef({ uid: selectedLogicalUid, draft, baseline });
  liveNote.current = { uid: selectedLogicalUid, draft, baseline };
  const isNoteDirty = () => savingNoteRef.current || liveNote.current.draft !== liveNote.current.baseline;
  const selectedRelatedSegmentUids = useMemo(
    () => selectedLogicalUid
      ? sourceSegments
          .filter((segment) => logicalSegmentUid(segment) === selectedLogicalUid)
          .map((segment) => segment.uid)
      : [],
    [selectedLogicalUid, sourceSegments]
  );
  const selectedAnnotations = selectedSegment
    ? annotations.filter((annotation) => selectedRelatedSegmentUids.includes(annotation.segment_uid))
    : [];

  useEffect(() => setAnnotations(sourceAnnotations), [sourceAnnotations]);
  useEffect(() => {
    const nextMode = linkedSegment?.mode ?? initialMode;
    if (hasUnsavedSegmentEditors(editorScopeKey)) return;
    setDetailMode(nextMode);
    if (nextMode === 'annotation' && initialMode === 'annotation') {
      setRecordFilter('annotation');
    }
  }, [initialMode, linkedSegment?.mode, linkedSegment?.requestKey]);

  const applySelection = (segmentUid: string) => {
    const segment = segmentByUid.get(segmentUid) ?? null;
    const logicalUid = segment ? logicalSegmentUid(segment) : segmentUid;
    const savedText = noteBySegmentUid.get(logicalUid)?.text ?? '';
    const nextDraft = sharedDrafts[logicalUid] ?? savedText;
    lastSharedDraftRef.current = { segmentUid: logicalUid, text: sharedDrafts[logicalUid] };
    setSelectedSegmentUid(segment?.uid ?? segmentUid);
    setDraft(nextDraft);
    setBaseline(savedText);
    setPendingSegmentUid(null);
  };

  const requestSelection = (segmentUid: string, locate = false) => {
    const segment = segmentByUid.get(segmentUid) ?? null;
    const nextUid = segment?.uid ?? segmentUid;
    if (
      selectedSegmentUid !== nextUid &&
      hasUnsavedSegmentEditors(editorScopeKey)
    ) {
      notify({
        tone: 'default',
        title: '当前修改尚未保存',
        description: '请先保存或取消当前编辑，再切换片段。'
      });
      return;
    }
    if (dirty && selectedSegmentUid !== nextUid) {
      setPendingSegmentUid(nextUid);
      return;
    }
    if (selectedSegmentUid !== nextUid) applySelection(nextUid);
    onFocusSegment(nextUid, detailMode);
    if (locate && segment) {
      onLocateSegment(segment.uid, segment.page_idx);
    }
  };

  const externalSegmentUid = linkedSegment?.segmentUid ?? focusedSegmentUid ?? null;
  const explicitRecordRequest = useRef('');
  useEffect(() => {
    if (!focusedSegmentUid || loading || hasUnsavedSegmentEditors(editorScopeKey)) return;
    const request = JSON.stringify([focusedSegmentUid, initialMode]);
    if (explicitRecordRequest.current === request) return;
    explicitRecordRequest.current = request;
    // Recovery/source navigation must update the shared cursor before linked
    // readers can override it with their previously selected segment and mode.
    onFocusSegment(focusedSegmentUid, initialMode);
  }, [focusedSegmentUid, initialMode, loading, dirty]);
  useEffect(() => {
    if (!externalSegmentUid || !followPdf) {
      return;
    }
    const segment = segmentByUid.get(externalSegmentUid) ?? null;
    const nextUid = segment?.uid ?? externalSegmentUid;
    if (selectedSegmentUid === nextUid) {
      return;
    }
    if (hasUnsavedSegmentEditors(editorScopeKey)) {
      return;
    }
    if (dirty) {
      setPendingSegmentUid(nextUid);
      return;
    }
    applySelection(nextUid);
  }, [externalSegmentUid, followPdf, linkedSegment?.requestKey, segmentByUid]);

  useEffect(() => {
    if (selectedSegmentUid || recordItems.length === 0) {
      return;
    }
    const firstSegmentUid = recordItems[0].segment?.uid ?? recordItems[0].logicalUid;
    applySelection(firstSegmentUid);
  }, [recordItems, selectedSegmentUid]);

  useEffect(() => {
    if (!selectedLogicalUid || busy) {
      return;
    }
    const savedText = noteBySegmentUid.get(selectedLogicalUid)?.text ?? '';
    if (savedText === draft) {
      setBaseline(savedText);
      return;
    }
    if (!dirty) {
      setDraft(sharedDrafts[selectedLogicalUid] ?? savedText);
      setBaseline(savedText);
    }
  }, [busy, draft, dirty, noteBySegmentUid, selectedLogicalUid, sharedDrafts]);

  useEffect(() => {
    if (!selectedLogicalUid) {
      return;
    }
    const sharedDraft = sharedDrafts[selectedLogicalUid];
    if (
      lastSharedDraftRef.current?.segmentUid === selectedLogicalUid &&
      lastSharedDraftRef.current.text === sharedDraft
    ) {
      return;
    }
    lastSharedDraftRef.current = { segmentUid: selectedLogicalUid, text: sharedDraft };
    if (sharedDraft !== undefined && sharedDraft !== draft) {
      setDraft(sharedDraft);
    }
  }, [busy, draft, selectedLogicalUid, sharedDrafts]);

  const save = async () => {
    if (!selectedLogicalUid || busy || savingNoteRef.current) return false;
    if (!dirty) return true;
    if (!hasNoteText(draft) && !noteBySegmentUid.get(selectedLogicalUid)?.bookmarked) {
      setClearNoteConfirmOpen(true);
      return false;
    }
    if (
      getSegmentNoteValidation(getSegmentNoteVisibleText(draft)).overLimit
    ) {
      return false;
    }
    savingNoteRef.current = true;
    setBusy(true);
    try {
      const nextNotes = await onSaveSegmentNote(entry.id, selectedLogicalUid, draft);
      if (liveNote.current.uid !== selectedLogicalUid) return false;
      liveNote.current.baseline = draft;
      setNotes(nextNotes);
      setBaseline(draft);
      const unchanged = liveNote.current.draft === draft;
      if (unchanged) onSharedDraftChange(selectedLogicalUid, null);
      notify({ tone: 'success', title: '已保存', description: '片段笔记已更新' });
      return unchanged;
    } catch (caught) {
      notify({
        tone: 'danger',
        title: '保存失败',
        description: segmentNoteErrorMessage(caught)
      });
      return false;
    } finally {
      savingNoteRef.current = false;
      setBusy(false);
    }
  };

  const discardDraft = () => {
    if (selectedLogicalUid) {
      onSharedDraftChange(selectedLogicalUid, baseline);
      if (workspaceRoot && recoveryAvailable()) forgetEditRecovery(workspaceRoot, recoveryDraftKey('segment-note', entry.id, selectedLogicalUid));
    }
    setDraft(baseline);
  };

  const deleteNote = async () => {
    if (!selectedLogicalUid || busy) {
      return false;
    }
    setBusy(true);
    try {
      const nextNotes = await onDeleteSegmentNote(entry.id, selectedLogicalUid);
      setNotes(nextNotes);
      setDraft('');
      setBaseline('');
      onSharedDraftChange(selectedLogicalUid, null);
      setSelectedSegmentUid(null);
      setPendingSegmentUid(null);
      notify({ tone: 'success', title: '已删除', description: '片段笔记已删除' });
      return true;
    } catch (caught) {
      notify({
        tone: 'danger',
        title: '删除失败',
        description: caught instanceof Error ? caught.message : undefined
      });
      return false;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    setSegmentEditorDirty(editorScopeKey, noteDraftOwnerId, dirty || busy);
    return () => setSegmentEditorDirty(editorScopeKey, noteDraftOwnerId, false);
  }, [dirty, busy, editorScopeKey, noteDraftOwnerId]);

  useEffect(() => registerSegmentEditorCloseHandler(
    editorScopeKey,
    noteDraftOwnerId,
    { discard: discardDraft, save, isDirty: isNoteDirty, isBusy: () => savingNoteRef.current,
      label: () => `片段笔记${selectedSegment ? ` · 第 ${selectedSegment.page_idx + 1} 页` : ''}`,
      reveal: () => setDetailMode('note'),
      checkpoint: () => {
        if (workspaceRoot && selectedLogicalUid && recoveryAvailable() && isNoteDirty()) checkpointEditRecovery(workspaceRoot, {
          key: recoveryDraftKey('segment-note', entry.id, selectedLogicalUid), kind: 'segment-note', label: `片段笔记 · 第 ${(selectedSegment?.page_idx ?? 0) + 1} 页`,
          ownerId: entry.id, targetId: selectedLogicalUid, scopeKey: `segment-records:${entry.id}`, payload: { text: liveNote.current.draft } });
      },
      recovery: () => workspaceRoot && selectedLogicalUid && recoveryAvailable() ? { root: workspaceRoot, key: recoveryDraftKey('segment-note', entry.id, selectedLogicalUid) } : undefined }
  ), [discardDraft, editorScopeKey, noteDraftOwnerId, save]);

  const locateSelectedSegment = () => {
    if (!selectedSegment) return;
    onFocusSegment(selectedSegment.uid, detailMode);
    onLocateSegment(selectedSegment.uid, selectedSegment.page_idx);
  };

  const locateSelectedAnnotation = (annotation: Annotation) => {
    if (!linkedReaderKind) return;
    const segment = segmentByUid.get(annotation.segment_uid) ?? selectedSegment;
    if (!segment) return;

    onFocusSegment(segment.uid, 'annotation');
    if (linkedReaderKind === 'pdf') {
      onLocateAnnotation(
        annotation.annotation_id,
        segment.uid,
        annotation.text_selection?.page_idx ??
          annotation.segment_snapshot?.page_idx ??
          segment.page_idx,
      );
      return;
    }
    onLocateSegment(segment.uid, segment.page_idx);
  };

  const changeDetailMode = (mode: 'note' | 'annotation') => {
    if (mode !== detailMode && hasUnsavedSegmentEditors(editorScopeKey)) {
      notify({ tone: 'default', title: '当前修改尚未保存', description: '请先保存或取消编辑，再切换记录类型。' });
      return;
    }
    setDetailMode(mode);
    if (selectedSegment) {
      onFocusSegment(selectedSegment.uid, mode);
    }
  };

  const saveAnnotation = async (annotation: {
    annotationId?: AnnotationId | null;
    content: string;
    importance: AnnotationImportance;
    kind: string;
    segmentUid: string;
  }) => {
    setAnnotationBusy(true);
    try {
      setAnnotations(await onSaveAnnotation(entry.id, annotation));
      return true;
    } catch (caught) {
      notify({
        tone: 'danger',
        title: '保存批注失败',
        description: caught instanceof Error ? caught.message : String(caught)
      });
      return false;
    } finally {
      setAnnotationBusy(false);
    }
  };

  const deleteAnnotation = async (annotationId: AnnotationId) => {
    setAnnotationBusy(true);
    try {
      const nextAnnotations = await onDeleteAnnotation(entry.id, annotationId);
      setAnnotations(nextAnnotations);
      if (selectedLogicalUid && !noteBySegmentUid.has(selectedLogicalUid) &&
          !nextAnnotations.some((annotation) => selectedRelatedSegmentUids.includes(annotation.segment_uid))) {
        setSelectedSegmentUid(null);
      }
      notify({ tone: 'success', title: '已删除', description: '批注已删除' });
    } catch (caught) {
      notify({
        tone: 'danger',
        title: '删除批注失败',
        description: caught instanceof Error ? caught.message : String(caught)
      });
    } finally {
      setAnnotationBusy(false);
    }
  };

  const saveAndFollowPending = async () => {
    if (!pendingSegmentUid) return;
    const nextSegmentUid = pendingSegmentUid;
    if (await save()) {
      applySelection(nextSegmentUid);
    }
  };

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_auto_minmax(0,1fr)] overflow-hidden">
      <SegmentRecordsHeader entryId={entry.id} entryTitle={entry.title} workspaceRoot={workspaceRoot}
        noteCount={visibleNotes.length} annotationCount={annotations.length} linkedReaderKind={linkedReaderKind}
        follow={followPdf} collapsed={recordListCollapsed} filter={recordFilter} pageIndex={selectedSegment?.page_idx ?? null}
        loading={!readerData} busy={busy || annotationBusy} onFollowChange={setFollowPdf}
        onToggleList={() => setRecordListCollapsed((current) => !current)} onFilterChange={setRecordFilter} onLocate={locateSelectedSegment}
        exportScope={recordFilter === 'highlight' ? { kinds: ['annotation'], item_ids: annotations.filter((item) => item.kind === 'highlight').map((item) => `annotation:${item.annotation_id}`) }
          : recordFilter === 'bookmark' ? { kinds: ['segment_note'], segment_uids: visibleNotes.filter(note => note.bookmarked).map(note => note.segment_uid) }
          : { kinds: recordFilter === 'note' ? ['segment_note'] : recordFilter === 'annotation' ? ['annotation'] : ['segment_note', 'annotation'] }} />

      <Dialog open={clearNoteConfirmOpen} onOpenChange={setClearNoteConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>确认移除片段笔记？</DialogTitle>
            <DialogDescription>
              本次修改会直接移除当前片段的笔记，该片段将从记录列表中消失。确认后右侧编辑面板也会关闭。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setClearNoteConfirmOpen(false)}>
              继续编辑
            </Button>
            <Button
              disabled={busy}
              type="button"
              variant="destructive"
              onClick={() => {
                setClearNoteConfirmOpen(false);
                void deleteNote();
              }}
            >
              确认移除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="flex min-h-0 flex-col overflow-hidden">
        <SegmentRecordsLoadStatus error={loadError} hasData={Boolean(readerData)} loading={loading} onRetry={onRetry} />
        <div className="min-h-0 flex-1 overflow-hidden">
      {!readerData ? (
        <ReaderSurfaceBody>
          {!loadError ? <div role="status" className="text-sm text-muted-foreground">{loading ? '正在读取片段记录…' : '当前条目没有可读取的 PDF 片段记录。'}</div> : null}
        </ReaderSurfaceBody>
      ) : visibleNotes.length === 0 && annotations.length === 0 && !selectedSegment ? (
        <ReaderSurfaceBody>
          <ReaderEmptyState
            description="请在 PDF 或重排视图中选择原文片段后创建笔记、批注或高亮。"
            icon={ListTodo}
            title="暂无片段记录"
          />
        </ReaderSurfaceBody>
      ) : (
        <div
          className={cn(
            'grid h-full min-h-0 min-w-0 overflow-hidden border-t',
            recordListCollapsed
              ? 'grid-cols-1 grid-rows-1'
              : 'grid-cols-1 grid-rows-[minmax(180px,0.75fr)_minmax(320px,1.25fr)] md:grid-cols-[minmax(220px,0.72fr)_minmax(340px,1.28fr)] md:grid-rows-1'
          )}
        >
          {!recordListCollapsed ? (
            <aside className="min-h-0 min-w-0 overflow-y-auto border-b bg-muted/15 p-2 md:border-b-0 md:border-r">
              <div className="grid gap-2">
                {recordItems.map(({ annotations: itemAnnotations, logicalUid, note, segment }) => {
                  const itemUid = segment?.uid ?? logicalUid;
                  const active = selectedSegment
                    ? logicalSegmentUid(selectedSegment) === logicalUid
                    : selectedSegmentUid === itemUid;
                  const sourceText = segment?.markdown ?? segment?.text ?? '';
                  return (
                    <button
                      className={cn(
                        readerSelectableItemClass,
                        'px-3 py-2.5',
                        active && 'border-primary/40 bg-primary/5 ring-1 ring-primary/15'
                      )}
                      key={logicalUid}
                      type="button"
                      onClick={() => requestSelection(itemUid, Boolean(linkedReaderKind))}
                    >
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <span className="text-sm font-medium text-foreground">
                          {segment ? `第 ${segment.page_idx + 1} 页 · 原文片段` : '原文片段'}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          {note ? <FileText className="text-primary" size={14} /> : null}
                          {itemAnnotations.length > 0 ? (
                            <MessageSquareText className="text-amber-600" size={14} />
                          ) : null}
                        </div>
                      </div>
                      {sourceText ? (
                        <div className="mt-1.5 line-clamp-2 text-xs leading-5 text-muted-foreground">
                          {sourceText}
                        </div>
                      ) : null}
                      {note?.text ? <div className="mt-1 line-clamp-2 text-xs text-foreground">{getSegmentNoteVisibleText(note.text)}</div> : null}
                      <div className="mt-2 flex flex-wrap gap-1 border-t pt-2">
                        {note?.bookmarked ? <Badge variant="secondary">收藏</Badge> : null}
                        {note ? <Badge variant="secondary">笔记</Badge> : null}
                        {itemAnnotations.length > 0 ? (
                          <Badge variant="outline">批注 {itemAnnotations.length}</Badge>
                        ) : null}
                        {itemAnnotations.some((annotation) => annotation.kind === 'highlight') ? (
                          <Badge variant="outline">高亮</Badge>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>
          ) : null}

          <div className="relative h-full min-h-0 min-w-0 overflow-hidden">
            {pendingSegmentUid ? (
              <div className="absolute inset-x-3 top-3 z-20 flex flex-wrap items-center gap-2 rounded-md border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-950 shadow-sm">
                <span className="min-w-0 flex-1">PDF 已定位到另一个片段，当前笔记还有未保存内容。</span>
                <Button size="xs" type="button" variant="outline" onClick={() => setPendingSegmentUid(null)}>
                  保持当前
                </Button>
                <Button disabled={busy} size="xs" type="button" onClick={() => void saveAndFollowPending()}>
                  保存并跟随
                </Button>
              </div>
            ) : null}
            {detailMode === 'annotation' ? (
              <SegmentAnnotationEditor
                annotations={annotations}
                busy={annotationBusy}
                className="h-full border-l-0"
                draftScopeKey={editorScopeKey}
                pdfDocument={pdfDocument}
                relatedSegmentUids={selectedRelatedSegmentUids}
                segment={selectedSegment}
                segments={sourceSegments}
                selectedAnnotationId={null}
                showCloseButton={false}
                sourceInitiallyExpanded
                sourceEntryId={entry.id}
                workspaceRoot={workspaceRoot}
                onClose={() => undefined}
                onDelete={(annotationId) => void deleteAnnotation(annotationId)}
                onModeChange={(mode) => changeDetailMode(mode === 'segment' ? 'note' : 'annotation')}
                onSave={(annotation) => saveAnnotation(annotation)}
                onSelectAnnotation={locateSelectedAnnotation}
              />
            ) : (
              <SegmentNoteEditor
                annotationCount={selectedAnnotations.length}
                busy={busy}
                className="h-full border-l-0"
                dirty={dirty}
                noteText={draft}
                pdfDocument={pdfDocument}
                segment={selectedSegment}
                showCloseButton={false}
                sourceInitiallyExpanded
                highlightSelections={selectedAnnotations.flatMap((annotation) =>
                  annotation.text_selection ? [annotation.text_selection] : []
                )}
                sourceEntryId={entry.id}
                workspaceRoot={workspaceRoot}
                onClose={() => undefined}
                onModeChange={(mode) => changeDetailMode(mode === 'segment' ? 'note' : 'annotation')}
                onNoteTextChange={(value) => {
                  liveNote.current.draft = value;
                  setDraft(value);
                  if (selectedLogicalUid) {
                    onSharedDraftChange(selectedLogicalUid, value);
                  }
                }}
                onSave={() => void save()}
                onDelete={noteBySegmentUid.has(selectedLogicalUid ?? '') ? deleteNote : undefined}
              />
            )}
          </div>
        </div>
      )}
        </div>
      </div>
    </div>
  );
}

function EmptyWorkspace({ entry }: { entry: LibraryEntry }) {
  return (
    <div className="grid min-h-[520px] place-items-center rounded-md border bg-muted/20 text-center text-sm text-muted-foreground">
      <div className="grid gap-2">
        <Badge variant="outline">{entry.contents.length} 篇笔记</Badge>
        从资源管理器中选择 PDF 或笔记文件。
      </div>
    </div>
  );
}

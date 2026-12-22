import { ChevronDown, Download, FileText, Pencil, Plus } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EntryRatings } from './EntryRatings';
import { dateLabel, groupMetadata } from '@/modules/library/components/entryMetadata';
import { EntryReadingAction } from './EntryReadingAction';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { subscribeEditRecovery, editRecoveryVersion, recoveryState } from '@/shared/lib/editRecovery';

import { Button } from '@/components/ui/button';
import { StatusBadge } from './EntryDisplay';
import { BookCover } from './book/BookCover';
import { useAppearance } from '@/shared/components/AppearanceProvider';
import { EntryEditPage } from '@/modules/library/components/EntryEditPage';
import { EntryPdfActions, type EntryPdfHandlers } from '@/modules/library/components/EntryPdfActions';
import { EntryTagRecommendations } from './EntryTagRecommendations';
import { buildTagPathById } from '@/modules/library/utils/tagTree';
import { CompactEntryTags } from '@/modules/library/components/EntryMetadataPreviews';
import { TagDisplaySettingsMenu } from '@/modules/library/components/TagDisplaySettingsMenu';
import { useTagPreferences } from '@/shared/components/TagPreferencesProvider';
import { getVisibleEntryTags } from '@/shared/lib/tagPreferences';
import type { TagMeta } from '@/shared/types/domain';

import type { LibraryEntry } from '../../library/components/LibrarySidebar';
import { EntryContentHeader } from './EntryContentHeader';
import { ReaderSurfaceBody } from './ReaderSurfacePrimitives';
import { ReadingExportDialog } from '../export/ReadingExportDialog';
import { ReaderSurfaceFrame } from './ReaderSurfaceFrame';
import { EntryTitleConsistency } from './EntryTitleConsistency';
import { ZoteroOrganizationInfo } from '@/modules/library/components/ZoteroOrganizationInfo';
import { SourceLocalCopyControl } from '@/modules/import/SourceLocalCopyProvider';

export function EntryOverview({
  entry,
  onUpdateEntry,
  onRefreshEntries,
  titleCheckReloadKey = 0,
  editRequestId,
  tags,
  workspaceRoot,
  editorScopeKey = `entry-overview:${entry.id}`,
  onFetchPdf,
  onAttachPdf,
  onCreatePdfVersion,
  onImportMineruClientResult,
  onReplaceReadingPdf,
  onReparsePdf,
  onStartPdfParse,
  onApplyEntryTagPaths,
  onOpenContent
}: {
  entry: LibraryEntry;
  onUpdateEntry: (
    entryId: string,
    request: { fields: Record<string, string>; tagPaths: string[]; title: string }
  ) => Promise<unknown> | unknown;
  onStartPdfParse?: (entryId: string) => Promise<void> | void;
  onRefreshEntries?: () => Promise<void>;
  titleCheckReloadKey?: number;
  editRequestId?: string;
  tags: TagMeta[];
  workspaceRoot?: string | null;
  editorScopeKey?: string;
  onApplyEntryTagPaths?: (entryId: string, tagPaths: string[]) => Promise<unknown> | unknown;
  onOpenContent: (contentId: 'pdf' | 'reflow' | 'segment-notes' | 'source-links') => void;
} & EntryPdfHandlers) {
  const [editOpen, setEditOpen] = useState(Boolean(editRequestId));
  useEffect(() => { if (editRequestId) setEditOpen(true); }, [editRequestId]);
  useSyncExternalStore(subscribeEditRecovery, editRecoveryVersion, editRecoveryVersion);
  const recoveryStore = workspaceRoot ? recoveryState(workspaceRoot) : null;
  const requestedDraft = recoveryStore?.requested ? recoveryStore.drafts.get(recoveryStore.requested) : undefined;
  useEffect(() => { if (requestedDraft?.kind === 'entry' && requestedDraft.ownerId === entry.id) setEditOpen(true); }, [requestedDraft?.key, entry.id]);
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editOpen) editButton.current?.focus();
    wasEditing.current = editOpen;
  }, [editOpen]);
  const [editTags, setEditTags] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const { appearance } = useAppearance();
  const tagPaths = useMemo(() => {
    const pathById = buildTagPathById(tags);
    const resolved = entry.tagIds
      .map((tagId) => pathById.get(tagId))
      .filter((value): value is string => Boolean(value));
    // Keep newly applied paths visible while the shared tag catalog refreshes.
    return [...new Set([...entry.tags, ...resolved])].sort((left, right) =>
      left.localeCompare(right, 'zh-CN')
    );
  }, [entry.tagIds, entry.tags, tags]);
  const { preferences } = useTagPreferences();
  const visibleTagPaths = getVisibleEntryTags(tagPaths, preferences.onlyMostSpecificTags);
  const hiddenAncestorCount = tagPaths.length - visibleTagPaths.length;
  if (editOpen) return <EntryEditPage key={`${workspaceRoot}:${entry.id}`} entry={entry} tags={tags} workspaceRoot={workspaceRoot ?? null}
    scopeKey={editorScopeKey} onUpdateEntry={onUpdateEntry} focusTags={editTags}
    onBack={() => { setEditOpen(false); setEditTags(false); }} />;

  const { byline, ratings, details, description } = groupMetadata(entry.fields);
  const dates = [dateLabel(entry.createdAt, '添加'), dateLabel(entry.updatedAt, '更新')].filter(Boolean);
  const fileActions = <EntryPdfActions key={`${workspaceRoot}:${entry.id}`} entry={entry} onFetchPdf={onFetchPdf} onAttachPdf={onAttachPdf}
    onCreatePdfVersion={onCreatePdfVersion} onImportMineruClientResult={onImportMineruClientResult}
    onReplaceReadingPdf={onReplaceReadingPdf} onReparsePdf={onReparsePdf} />;

  return (
    <ReaderSurfaceFrame className="entry-overview bg-card" toolbar={
      <EntryContentHeader className="bg-card" contentTitle="条目概览" entryTitle={entry.title} showEntryTitle={false}>
        <Button ref={editButton} size="xs" variant="outline" onClick={() => setEditOpen(true)}>
          <Pencil size={14} />编辑条目
        </Button>
        {workspaceRoot && <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild><Button size="xs" variant="outline">更多<ChevronDown size={13} /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" viewportAligned>
            <DropdownMenuItem onSelect={() => setExportOpen(true)}><Download />导出阅读成果</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </EntryContentHeader>
    }>
      <ReaderSurfaceBody width="wide" className="entry-overview-body overflow-x-hidden bg-card">
        <section className="entry-overview-summary">
          {appearance === 'atelier' && <div className="entry-overview-cover"><BookCover id={entry.id} title={entry.title} topic={visibleTagPaths[0]?.split('/').pop() || '研究札记'} mode="overview"/></div>}
          <div className="min-w-0 flex-1">
            <h1 className="flex min-w-0 items-start gap-1 text-xl font-semibold leading-8">
              <span className="entry-overview-breakable min-w-0 flex-1">{entry.title}</span>
              {onRefreshEntries && <EntryTitleConsistency entryId={entry.id} entryTitle={entry.title}
                pdfFileName={entry.pdfFileName} parsed={entry.status === 'Parsed'} root={workspaceRoot ?? null}
                reloadKey={titleCheckReloadKey} onRefreshEntries={onRefreshEntries} />}
            </h1>
            <EntryRatings key={JSON.stringify([workspaceRoot, entry.id, entry.pdfContentHash])} root={workspaceRoot} entry={entry} saved={ratings} byline={byline} />
            <div className="mt-4">
              {entry.pdfFileName ? <EntryReadingAction key={JSON.stringify([workspaceRoot, entry.id, entry.pdfContentHash])}
                root={workspaceRoot ?? null} entry={entry} onOpen={onOpenContent} onStart={onStartPdfParse} onRetry={onReparsePdf} /> : fileActions}
            </div>
          </div>
        </section>

        <section className="entry-overview-section" aria-label="标签与属性" data-guide="entry-tags">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-sm font-semibold">标签与属性</h2>
            {workspaceRoot && onRefreshEntries && entry.status === 'Parsed' && !entry.sourceInfo?.kinds.length &&
              <EntryTagRecommendations workspaceRoot={workspaceRoot} entry={entry} refresh={onRefreshEntries} onApplyEntryTagPaths={onApplyEntryTagPaths} />}
            {tagPaths.length > 0 && <TagDisplaySettingsMenu />}
          </div>
          <CompactEntryTags tags={visibleTagPaths}>
            <Button size="xs" variant="ghost" className="text-primary" onClick={() => { setEditTags(true); setEditOpen(true); }}><Plus />添加标签</Button>
            {hiddenAncestorCount > 0 && <span className="text-xs text-muted-foreground">已隐藏 {hiddenAncestorCount} 个上级标签</span>}
          </CompactEntryTags>
          {details.length > 0 && <dl className="entry-overview-fields mt-4 grid gap-x-8 gap-y-3">
            {details.map(([key, value]) => <div className="grid min-w-0 grid-cols-[minmax(4rem,28%)_1fr] items-baseline gap-3" key={key}>
              <dt className="entry-overview-breakable text-xs text-muted-foreground">{key}</dt>
              <dd className="entry-overview-breakable min-w-0 whitespace-pre-wrap text-sm leading-5">{value}</dd>
            </div>)}
          </dl>}
        </section>

        {description && <section className="entry-overview-section">
          <h2 className="text-sm font-semibold">描述</h2>
          <p className="entry-overview-breakable mt-2 whitespace-pre-wrap text-sm leading-6">{description}</p>
        </section>}
        {entry.sourceInfo && <section className="entry-overview-section space-y-3 empty:hidden">
          <SourceLocalCopyControl entry={entry} />
          {!!entry.sourceInfo.zotero_organization?.length && <ZoteroOrganizationInfo key={entry.id}
            organization={entry.sourceInfo.zotero_organization} tags={tags} tagPaths={tagPaths}
            onAddTagPath={path => onApplyEntryTagPaths ? onApplyEntryTagPaths(entry.id, [path]) : onUpdateEntry(entry.id, { title: entry.title, fields: entry.fields, tagPaths: [...new Set([...tagPaths, path])] })} />}
        </section>}
        {entry.pdfFileName && <section className="entry-overview-section">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">文件与解析</h2>
            {fileActions}
          </div>
          <div className="mt-2 flex items-start gap-2">
            <FileText size={15} className="mt-0.5 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="entry-overview-breakable">{entry.pdfFileName}</span><StatusBadge status={entry.status} />
              </div>
              {dates.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{dates.join(' · ')}</p>}
            </div>
          </div>
        </section>}
      </ReaderSurfaceBody>
      <ReadingExportDialog entryId={entry.id} entryTitle={entry.title} workspaceRoot={workspaceRoot ?? null} open={exportOpen} onOpenChange={setExportOpen} />
    </ReaderSurfaceFrame>
  );
}

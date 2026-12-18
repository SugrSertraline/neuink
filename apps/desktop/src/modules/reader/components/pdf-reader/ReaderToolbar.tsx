import { CompactReaderSearch, PageNavigationControls, ReaderControlsRow, ReaderSearchControls } from '../ReaderControlsRow';
import { ReaderTaskActions, ToolbarTooltip } from '../ReaderTaskActions';
import { EntryFieldRecommendations } from '../EntryFieldRecommendations';
import type { SourceSegment } from '@/shared/types/domain';
import { ReadingModeControls } from '../ReadingModeControls';
import {
  Columns2,
  Download,
  ExternalLink,
  FolderOpen,
  ListChecks,
  Loader2,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { EntryTranslation } from '@/shared/ipc/workspaceApi';
import type { ReaderPreferences } from '@/shared/lib/readerPreferences';
import type { TagRecommendation } from '@/shared/ipc/assistantApi';

import type { LibraryEntry } from '../../../library/components/LibrarySidebar';
import { StatusBadge } from '../EntryDisplay';
import { EntryContentHeader, ReaderDocumentHeading } from '../EntryContentHeader';
import { useReadingSession } from '../../parallel-reading/ReadingSessionContext';
import { PdfReadingModeControl } from './PdfReadingModeControl';
import { PdfViewControls } from '../navigation/ReadingViewSession';
import { PdfZoomControls } from './PdfZoomControls';
import { RecommendedTagControls } from './RecommendedTagControls';
import { EntryTitleConsistency } from '../EntryTitleConsistency';

export function ReaderToolbar({
  navigation,
  entry,
  workspaceRoot,
  paperSegments,
  titleCheckReloadKey = 0,
  onRefreshEntries,
  pageCount,
  segmentCount,
  recommendedTags,
  selectedRecommendedTagPaths,
  tagSuggestionBusy,
  tagSuggestionError,
  tagSuggestionsOpen,
  tagSuggestionDisabledReason,
  tagSuggestionGeneratedAt,
  tagSuggestionPhase,
  showTagSuggestionsInReader = true,
  onGenerateRecommendedTags,
  translation,
  translationBusy,
  translationMessage,
  zoom,
  readerPreferences,
  currentPage = 1,
  effectivePageDisplayMode,
  searchActiveMatchNumber = 0,
  searchMatchCount = 0,
  searchQuery = '',
  searchStatus = 'idle',
  onApplyRecommendedTags,
  onDismissRecommendedTags,
  onRecommendedTagToggle,
  onTagSuggestionsOpenChange,
  onExportTranslation,
  onExportPaper,
  onPauseTranslation,
  onCancelTranslation,
  onResumeTranslation,
  translationStopPending,
  onOpenTranslationTask,
  onReaderPreferencesChange,
  onCurrentPageChange,
  onOpenPdf,
  onRetryPdfParse,
  onRevealPdf,
  onSearchNext,
  onSearchPrevious,
  onSearchQueryChange,
  onStartPdfParse,
  reparseBusy = false,
  onZoomIn,
  onZoomOut,
  onResetCards,
  onZoomReset,
  onCenterPage
}: {
  navigation?: import('react').ReactNode;
  paperSegments?: SourceSegment[];
  workspaceRoot?: string | null;
  titleCheckReloadKey?: number;
  onRefreshEntries?: () => Promise<void>;
  entry: LibraryEntry;
  pageCount: number;
  segmentCount: number;
  recommendedTags: TagRecommendation[];
  selectedRecommendedTagPaths: string[];
  tagSuggestionBusy: boolean;
  tagSuggestionError?: string | null;
  tagSuggestionsOpen: boolean;
  tagSuggestionDisabledReason?: string | null;
  tagSuggestionGeneratedAt?: string | null;
  tagSuggestionPhase?: 'idle' | 'generating' | 'applying';
  showTagSuggestionsInReader?: boolean;
  onGenerateRecommendedTags?: () => void;
  translation: EntryTranslation | null;
  translationBusy: boolean;
  translationMessage?: string | null;
  zoom: number;
  readerPreferences: ReaderPreferences;
  currentPage?: number;
  effectivePageDisplayMode?: 'single' | 'dual';
  searchActiveMatchNumber?: number;
  searchMatchCount?: number;
  searchQuery?: string;
  searchStatus?: 'idle' | 'searching' | 'ready' | 'error';
  onApplyRecommendedTags: () => void | Promise<boolean | void>;
  onDismissRecommendedTags: () => void;
  onRecommendedTagToggle: (tag: TagRecommendation) => void;
  onTagSuggestionsOpenChange: (open: boolean) => void;
  onExportTranslation: () => void;
  onExportPaper?: () => void;
  onPauseTranslation: () => void;
  onCancelTranslation?: () => void;
  onResumeTranslation?: () => void;
  translationStopPending?: 'pause' | 'cancel' | 'resume' | null;
  onOpenTranslationTask: () => void;
  onReaderPreferencesChange: (preferences: ReaderPreferences) => void;
  onCurrentPageChange?: (pageNumber: number) => void;
  onOpenPdf?: () => void;
  onRetryPdfParse?: () => void;
  onRevealPdf?: () => void;
  onSearchNext?: () => void;
  onSearchPrevious?: () => void;
  onSearchQueryChange?: (query: string) => void;
  onStartPdfParse?: () => void;
  reparseBusy?: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetCards?: () => void;
  onZoomReset: () => void;
  onCenterPage?: () => void;
}) {
  const readingSession = useReadingSession();
  const translationPaused = !translationBusy && translation?.status === 'paused' && Boolean(translation.task);
  const hasTranslation = Boolean(
    translation?.segments.some((segment) => segment.status === 'translated')
  );
  const dual = pageCount > 1 && (effectivePageDisplayMode ?? readerPreferences.pageDisplayMode) === 'dual';
  const displayLabel = pageCount === 1 ? '当前 PDF 只有一页' : dual ? '切换为单页' : '切换为双页';
  const toggleDisplay = () => onReaderPreferencesChange({ ...readerPreferences, pageDisplayMode: dual ? 'single' : 'dual' });
  const pageNavigation = <>{navigation}<PageNavigationControls currentPage={currentPage} pageCount={pageCount}
    pageStep={dual ? 2 : 1} onCurrentPageChange={onCurrentPageChange} /></>;
  const searchControls = <ReaderSearchControls activeMatchNumber={searchActiveMatchNumber} matchCount={searchMatchCount}
    query={searchQuery} status={searchStatus} onNext={onSearchNext} onPrevious={onSearchPrevious} onQueryChange={onSearchQueryChange} />;
  const overflowMenu = (compact = false) => <ReaderToolbarOverflowMenu compact={compact} hasTranslation={hasTranslation}
    parseStatus={entry.status} parsed={entry.status === 'Parsed'} reparseBusy={reparseBusy} translationBusy={translationBusy}
    onExportTranslation={onExportTranslation} onExportPaper={segmentCount > 0 ? onExportPaper : undefined}
    onOpenPdf={onOpenPdf} onOpenTranslationTask={onOpenTranslationTask} onPauseTranslation={onPauseTranslation}
    onCancelTranslation={onCancelTranslation} translationStopPending={translationStopPending}
    onResumeTranslation={onResumeTranslation} translationPaused={translationPaused}
    onRetryPdfParse={onRetryPdfParse} onRevealPdf={onRevealPdf} onStartPdfParse={onStartPdfParse} />;

  const tagProps = {
    busy: tagSuggestionBusy, open: tagSuggestionsOpen, error: tagSuggestionError, appliedPaths: entry.tags,
    recommendedTags, selectedRecommendedTagPaths, onApply: onApplyRecommendedTags,
    onDismiss: onDismissRecommendedTags, onOpenChange: onTagSuggestionsOpenChange, onToggleTag: onRecommendedTagToggle,
    onGenerate: onGenerateRecommendedTags, disabledReason: tagSuggestionDisabledReason,
    generatedAt: tagSuggestionGeneratedAt, phase: tagSuggestionPhase,
  };
  const recommendations = entry.status !== 'Parsed' ? null
    : workspaceRoot && onRefreshEntries && !entry.sourceInfo?.kinds.length
      ? <EntryFieldRecommendations root={workspaceRoot} entry={entry} segments={paperSegments}
          refresh={onRefreshEntries} tags={showTagSuggestionsInReader ? tagProps : undefined} />
      : showTagSuggestionsInReader && (onGenerateRecommendedTags || recommendedTags.length > 0 || tagSuggestionBusy || tagSuggestionError)
        ? <RecommendedTagControls {...tagProps} /> : null;

  const resetCards = onResetCards && (
    <Button size="icon-sm" variant="ghost" aria-label="重置侧卡布局" title="重置全部侧卡位置和 PDF 缩放" onClick={onResetCards}>
      <RotateCcw size={14} aria-hidden="true" />
    </Button>
  );

  // The parallel-reading frame already owns the title and PDF/reflow switch.
  if (readingSession) return <div data-guide="pdf-tools" aria-label="PDF 阅读工具" data-reader-compact-toolbar className="flex min-h-9 min-w-0 shrink-0 flex-wrap items-center gap-1 border-b bg-background px-2 py-1 text-xs">
    {pageNavigation}
    <div className="min-w-0 flex-1" />
    <PdfViewControls />
    <PdfReadingModeControl preferences={readerPreferences} onChange={onReaderPreferencesChange} />
    {resetCards}
    <PdfZoomControls zoom={zoom} onZoomIn={onZoomIn} onZoomOut={onZoomOut} onZoomReset={onZoomReset} onCenterPage={onCenterPage} />
    {recommendations}
    <Popover>
      <PopoverTrigger asChild><Button size="sm" variant="outline" className="px-2 text-xs" aria-label="阅读显示" title="调整单页、双页与阅读方式">显示</Button></PopoverTrigger>
      <PopoverContent viewportAligned align="end" className="w-72 max-w-[calc(100vw-2rem)] space-y-3 text-xs">
        <p className="text-muted-foreground">按住空格并用鼠标左键拖动 PDF；Ctrl＋滚轮可按 1% 缩放。</p>
        <Button size="sm" variant="outline" disabled={pageCount < 2} aria-pressed={dual} onClick={toggleDisplay}>
          {displayLabel}
        </Button>
        <ReadingModeControls preferences={readerPreferences} onChange={onReaderPreferencesChange} />
        <p className="break-words text-muted-foreground">{entry.pdfFileName} · {segmentCount} 个区域</p>
        <StatusBadge status={entry.status} />
      </PopoverContent>
    </Popover>
    <CompactReaderSearch surface="PDF" active={Boolean(searchQuery)}>{searchControls}</CompactReaderSearch>
    {overflowMenu(true)}
    {translationBusy ? <span className="sr-only" role="status">{translationMessage || '正在翻译'}</span> : null}
  </div>;
  return (
    <div data-guide="pdf-tools" className="pdf-reader-toolbar border-b bg-background">
      <EntryContentHeader
        className="border-b-0"
        contentTitle={<ReaderDocumentHeading title={entry.title} action={onRefreshEntries ?
          <EntryTitleConsistency entryId={entry.id} entryTitle={entry.title}
            pdfFileName={entry.pdfFileName} parsed={entry.status === 'Parsed'} root={workspaceRoot ?? null}
            reloadKey={titleCheckReloadKey} onRefreshEntries={onRefreshEntries} /> : null}>
            <span className="shrink-0" title={entry.pdfFileName ?? undefined}>PDF 内容</span><span className="shrink-0">{segmentCount} 个区域</span><StatusBadge status={entry.status} />
            {translationBusy ? (
              <span
                aria-live="polite"
                title={translationMessage || '正在翻译'}
                className="pdf-reader-translation-status min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
              >
                <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
                <span className="truncate">{translationMessage || '正在翻译'}</span>
              </span>
            ) : null}
        </ReaderDocumentHeading>}
        entryTitle={entry.title}
        showEntryTitle={false}
      >
        <ReaderTaskActions translationBusy={translationBusy} translationPaused={translationPaused}
          translationStopPending={Boolean(translationStopPending)} onPauseTranslation={onPauseTranslation}
          onResumeTranslation={onResumeTranslation} onCancelTranslation={onCancelTranslation}
          onExportPaper={segmentCount > 0 ? onExportPaper : undefined}
          onExportTranslation={hasTranslation && !onExportPaper ? onExportTranslation : undefined}
          onOpenTranslationTask={entry.status === 'Parsed' ? onOpenTranslationTask : undefined} />
        {(entry.status === 'Not started' || entry.status === 'Canceled') && onStartPdfParse ? (
          <ToolbarTooltip content="原 PDF 已可阅读；开始解析后将增加片段、重排和证据能力">
            <Button
              aria-label="开始解析 PDF"
              className="pdf-reader-toolbar-overflow-action shrink-0"
              disabled={reparseBusy}
              size="sm"
              type="button"
              variant="outline"
              onClick={onStartPdfParse}
            >
              {reparseBusy ? <Loader2 className="animate-spin" size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              <span className="pdf-reader-toolbar-label">开始解析</span>
            </Button>
          </ToolbarTooltip>
        ) : null}

        {entry.status === 'Failed' && onRetryPdfParse ? (
          <ToolbarTooltip content="原 PDF 仍可阅读；重新提交解析以恢复结构化内容">
            <Button
              aria-label="重试解析 PDF"
              className="pdf-reader-toolbar-overflow-action shrink-0"
              disabled={reparseBusy}
              size="sm"
              type="button"
              variant="outline"
              onClick={onRetryPdfParse}
            >
              {reparseBusy ? <Loader2 className="animate-spin" size={14} aria-hidden="true" /> : <RotateCcw size={14} aria-hidden="true" />}
              <span className="pdf-reader-toolbar-label">重试解析</span>
            </Button>
          </ToolbarTooltip>
        ) : null}

        {recommendations}

        {overflowMenu()}
      </EntryContentHeader>

      <ReaderControlsRow label="PDF" navigation={pageNavigation} search={searchControls} display={<>
        <div className="reader-display-options">
          <PdfViewControls />
          <ReadingModeControls
            preferences={readerPreferences}
            onChange={onReaderPreferencesChange}
          />
          <PdfReadingModeControl preferences={readerPreferences} onChange={onReaderPreferencesChange} />
          <Button
            className="shrink-0"
            aria-label={displayLabel}
            aria-pressed={dual}
            disabled={pageCount < 2}
            size="icon-sm"
            title={displayLabel}
            type="button"
            variant={dual ? 'secondary' : 'outline'}
            onClick={toggleDisplay}
          >
            <Columns2 size={14} aria-hidden="true" />
          </Button>
        </div>
          {resetCards}
          <PdfZoomControls zoom={zoom} onZoomIn={onZoomIn} onZoomOut={onZoomOut} onZoomReset={onZoomReset} onCenterPage={onCenterPage} />
        </>} />
    </div>
  );
}

function ReaderToolbarOverflowMenu({
  compact = false,
  hasTranslation,
  parseStatus,
  parsed,
  reparseBusy,
  translationBusy,
  onExportTranslation,
  onExportPaper,
  onOpenPdf,
  onOpenTranslationTask,
  onPauseTranslation,
  onCancelTranslation,
  onResumeTranslation,
  translationPaused,
  translationStopPending,
  onRetryPdfParse,
  onRevealPdf,
  onStartPdfParse
}: {
  compact?: boolean;
  hasTranslation: boolean;
  parseStatus: LibraryEntry['status'];
  parsed: boolean;
  reparseBusy: boolean;
  translationBusy: boolean;
  onExportTranslation: () => void;
  onExportPaper?: () => void;
  onOpenPdf?: () => void;
  onOpenTranslationTask: () => void;
  onPauseTranslation: () => void;
  onCancelTranslation?: () => void;
  onResumeTranslation?: () => void;
  translationPaused: boolean;
  translationStopPending?: 'pause' | 'cancel' | 'resume' | null;
  onRetryPdfParse?: () => void;
  onRevealPdf?: () => void;
  onStartPdfParse?: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label="更多 PDF 操作"
          className={compact ? 'shrink-0 px-2 text-xs' : 'pdf-reader-toolbar-overflow shrink-0'}
          size={compact ? 'sm' : 'icon-sm'}
          title="更多 PDF 操作"
          type="button"
          variant={compact && translationBusy ? 'secondary' : 'outline'}
        >
          {compact ? translationBusy ? '翻译中' : translationPaused ? '翻译已暂停' : '工具' : <MoreHorizontal size={14} aria-hidden="true" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent viewportAligned align="end">
        {translationBusy ? (
          <DropdownMenuItem disabled={Boolean(translationStopPending)} onSelect={onPauseTranslation}>
            <Pause size={14} aria-hidden="true" />
            暂停翻译
          </DropdownMenuItem>
        ) : null}
        {translationPaused && onResumeTranslation ? <DropdownMenuItem disabled={Boolean(translationStopPending)} onSelect={onResumeTranslation}><Play size={14} aria-hidden="true" />继续翻译</DropdownMenuItem> : null}
        {(translationBusy || translationPaused) && onCancelTranslation ? <DropdownMenuItem disabled={Boolean(translationStopPending)} onSelect={onCancelTranslation}>取消翻译</DropdownMenuItem> : null}
        {onExportPaper ? <DropdownMenuItem onSelect={onExportPaper}>
          <Download size={14} aria-hidden="true" />导出论文内容
        </DropdownMenuItem> : null}
        {!translationBusy && hasTranslation ? (
          <DropdownMenuItem onSelect={onExportTranslation}>
            <Download size={14} aria-hidden="true" />
            {onExportPaper ? <span>生成内部译文笔记<span className="block text-xs text-muted-foreground">仅包含已翻译片段</span></span> : '导出译文笔记'}
          </DropdownMenuItem>
        ) : null}
        {parsed ? (
          <DropdownMenuItem onSelect={onOpenTranslationTask}>
            <ListChecks size={14} aria-hidden="true" />
            {translationBusy ? '查看翻译任务' : '打开翻译任务'}
          </DropdownMenuItem>
        ) : null}
        {(parseStatus === 'Not started' || parseStatus === 'Canceled') && onStartPdfParse ? (
          <DropdownMenuItem disabled={reparseBusy} onSelect={onStartPdfParse}>
            <Play size={14} aria-hidden="true" />
            开始解析 PDF
          </DropdownMenuItem>
        ) : null}
        {parseStatus === 'Failed' && onRetryPdfParse ? (
          <DropdownMenuItem disabled={reparseBusy} onSelect={onRetryPdfParse}>
            <RotateCcw size={14} aria-hidden="true" />
            重试解析 PDF
          </DropdownMenuItem>
        ) : null}
        {(onOpenPdf || onRevealPdf) ? <DropdownMenuSeparator /> : null}
        {onOpenPdf ? (
          <DropdownMenuItem onSelect={onOpenPdf}>
            <ExternalLink size={14} aria-hidden="true" />
            使用系统打开原 PDF
          </DropdownMenuItem>
        ) : null}
        {onRevealPdf ? (
          <DropdownMenuItem onSelect={onRevealPdf}>
            <FolderOpen size={14} aria-hidden="true" />
            在文件夹中显示
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

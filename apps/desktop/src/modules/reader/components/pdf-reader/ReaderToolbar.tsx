import { useRef } from 'react';
import { CompactReaderSearch, PageNavigationControls, ReaderControlsRow, ReaderSearchControls } from '../ReaderControlsRow';
import { ToolbarTooltip } from '../ReaderTaskActions';
import { EntryFieldRecommendations } from '../EntryFieldRecommendations';
import type { SourceSegment } from '@/shared/types/domain';
import { ReadingModeControls } from '../ReadingModeControls';
import {
  Columns2,
  Download,
  ExternalLink,
  FolderOpen,
  Languages,
  ListPlus,
  Loader2,
  MoreHorizontal,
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
import { PdfReaderHeader } from './PdfReaderHeader';
import { useReadingSession } from '../../parallel-reading/ReadingSessionContext';
import { PdfReadingModeControl } from './PdfReadingModeControl';
import { PdfViewControls } from '../navigation/ReadingViewSession';
import { PdfZoomControls } from './PdfZoomControls';
import { RecommendedTagControls } from './RecommendedTagControls';
import { EntryTitleConsistency } from '../EntryTitleConsistency';

export function ReaderToolbar({
  metadataReady = true,
  compactSearch = false,
  viewportWidth = 0,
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
  metadataReady?: boolean;
  compactSearch?: boolean;
  viewportWidth?: number;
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
  const compact = Boolean(readingSession);
  const search = (compact || compactSearch)
    ? <CompactReaderSearch surface="PDF" active={Boolean(searchQuery)}>{searchControls}</CompactReaderSearch> : searchControls;
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const showExport = metadataReady ? segmentCount > 0 : entry.status === 'Parsed';
  const overflowMenu = (label?: string, onReview?: () => void) => <ReaderToolbarOverflowMenu width={viewportWidth} compact={compact} trigger={menuTrigger}
    reviewLabel={label} onReview={onReview} hasTranslation={hasTranslation}
    parseStatus={entry.status} parsed={entry.status === 'Parsed'} reparseBusy={reparseBusy} translationBusy={translationBusy}
    onExportTranslation={onExportTranslation} onExportPaper={showExport ? onExportPaper : undefined}
    onOpenPdf={onOpenPdf} onOpenTranslationTask={onOpenTranslationTask} translationPaused={translationPaused}
    onRetryPdfParse={onRetryPdfParse} onRevealPdf={onRevealPdf} onStartPdfParse={onStartPdfParse} />;

  const tagProps = {
    busy: tagSuggestionBusy, open: tagSuggestionsOpen, error: tagSuggestionError, appliedPaths: entry.tags,
    recommendedTags, selectedRecommendedTagPaths, onApply: onApplyRecommendedTags,
    onDismiss: onDismissRecommendedTags, onOpenChange: onTagSuggestionsOpenChange, onToggleTag: onRecommendedTagToggle,
    onGenerate: onGenerateRecommendedTags, disabledReason: tagSuggestionDisabledReason,
    generatedAt: tagSuggestionGeneratedAt, phase: tagSuggestionPhase,
  };
  const documentActions = entry.status !== 'Parsed' ? overflowMenu()
    : workspaceRoot && onRefreshEntries && !entry.sourceInfo?.kinds.length
      ? <EntryFieldRecommendations enabled={metadataReady} menuTrigger={menuTrigger} renderMenu={overflowMenu} root={workspaceRoot} entry={entry} segments={paperSegments}
          refresh={onRefreshEntries} tags={showTagSuggestionsInReader ? tagProps : undefined} />
      : showTagSuggestionsInReader && (onGenerateRecommendedTags || recommendedTags.length > 0 || tagSuggestionBusy || tagSuggestionError)
        ? <RecommendedTagControls {...tagProps} menuTrigger={menuTrigger} renderMenu={overflowMenu} /> : overflowMenu();

  const resetCards = onResetCards && (
    <Button size="icon-sm" variant="ghost" aria-label="重置侧卡布局" title="重置全部侧卡位置和 PDF 缩放" onClick={onResetCards}>
      <RotateCcw size={14} aria-hidden="true" />
    </Button>
  );

  // The parallel-reading frame already owns the title and PDF/reflow switch.
  const count = metadataReady ? segmentCount : undefined;
  if (readingSession) return <PdfReaderHeader entry={entry} segmentCount={count}>
    {pageNavigation}
    <div className="min-w-0 flex-1" />
    <PdfViewControls />
    <PdfReadingModeControl preferences={readerPreferences} onChange={onReaderPreferencesChange} />
    {resetCards}
    <PdfZoomControls zoom={zoom} onZoomIn={onZoomIn} onZoomOut={onZoomOut} onZoomReset={onZoomReset} onCenterPage={onCenterPage} />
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
    {search}
    {documentActions}
    {translationBusy ? <span className="sr-only" role="status">{translationMessage || '正在翻译'}</span> : null}
  </PdfReaderHeader>;
  return (
    <PdfReaderHeader entry={entry} segmentCount={count}
      titleAction={metadataReady && onRefreshEntries ?
          <EntryTitleConsistency entryId={entry.id} entryTitle={entry.title}
            pdfFileName={entry.pdfFileName} parsed={entry.status === 'Parsed'} root={workspaceRoot ?? null}
            reloadKey={titleCheckReloadKey} onRefreshEntries={onRefreshEntries} /> : null}
      actions={<>
        {entry.status === 'Parsed' && <ToolbarTooltip content={translationMessage || '查看翻译进度、选择片段或管理任务'}>
          <Button aria-label={translationBusy ? '翻译任务进行中' : translationPaused ? '翻译已暂停' : '翻译任务'}
            className="shrink-0" size="sm" type="button" variant={translationBusy ? 'secondary' : 'outline'}
            onClick={onOpenTranslationTask}>
            {translationBusy ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> :
              <Languages size={15} aria-hidden="true" />}
            <span className="pdf-reader-toolbar-label max-w-44 truncate" aria-live="polite">
              {translationBusy ? translationMessage || '翻译中' : translationPaused ? '翻译已暂停' : '翻译任务'}
            </span>
          </Button>
        </ToolbarTooltip>}
        {(entry.status === 'Not started' || entry.status === 'Canceled') && onStartPdfParse ? (
          <ToolbarTooltip content="原 PDF 已可阅读；开始解析后将增加片段、重排和证据能力">
            <Button
              aria-label="开始解析 PDF"
              className="shrink-0"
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
              className="shrink-0"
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

        {documentActions}
      </>}>

      <ReaderControlsRow label="PDF" navigation={pageNavigation} search={search} display={<>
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
    </PdfReaderHeader>
  );
}

function ReaderToolbarOverflowMenu({
  width,
  trigger,
  reviewLabel,
  onReview,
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
  translationPaused,
  onRetryPdfParse,
  onRevealPdf,
  onStartPdfParse
}: {
  width: number;
  trigger: React.RefObject<HTMLButtonElement>;
  reviewLabel?: string;
  onReview?: () => void;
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
  translationPaused: boolean;
  onRetryPdfParse?: () => void;
  onRevealPdf?: () => void;
  onStartPdfParse?: () => void;
}) {
  const reviewing = useRef(false);
  // Reserve the document heading, the task button and header padding. The viewport
  // already accounts for split panes and app zoom; no extra layout reads on resize.
  const actions: { label: string; short?: string; Icon: typeof Download; run: () => void; file?: boolean; review?: boolean; disabled?: boolean }[] = [];
  if (compact && parsed) actions.push({ label: translationBusy ? '查看翻译任务' : '打开翻译任务',
    short: translationBusy ? '翻译中' : translationPaused ? '翻译已暂停' : '翻译任务', Icon: Languages, run: onOpenTranslationTask });
  if (compact && (parseStatus === 'Not started' || parseStatus === 'Canceled') && onStartPdfParse) {
    actions.push({ label: '开始解析 PDF', short: '开始解析', Icon: Play, run: onStartPdfParse, disabled: reparseBusy });
  }
  if (compact && parseStatus === 'Failed' && onRetryPdfParse) {
    actions.push({ label: '重试解析 PDF', short: '重试解析', Icon: RotateCcw, run: onRetryPdfParse, disabled: reparseBusy });
  }
  if (onReview && reviewLabel) actions.push({ review: true, label: reviewLabel, short: reviewLabel, Icon: ListPlus, run: onReview });
  if (onExportPaper) actions.push({ label: '导出论文内容', Icon: Download, run: onExportPaper });
  else if (!translationBusy && hasTranslation) actions.push({ label: '导出译文笔记', Icon: Download, run: onExportTranslation });
  if (onOpenPdf) actions.push({ label: '使用系统打开原 PDF', Icon: ExternalLink, run: onOpenPdf, file: true });
  if (onRevealPdf) actions.push({ label: '在文件夹中显示', Icon: FolderOpen, run: onRevealPdf, file: true });
  if (!actions.length) return null;
  // Parallel reading shares one line with the page, zoom and search controls.
  const reserve = compact ? 760 : 264;
  const slots = Math.max(0, Math.floor((width - reserve) / 36));
  const count = slots >= actions.length ? actions.length : Math.max(0, slots - 1);
  const labels = width >= reserve + actions.reduce((sum, action) => sum + (action.short ? 164 : 36), 0);
  const inline = actions.slice(0, count);
  const remaining = actions.slice(count);
  // After a review closes, return focus to the next available document action.
  const focusAction = inline.find(action => action.review) ?? (!remaining.length ? inline.find(action => !action.disabled) : undefined);
  const menuItems = (files: boolean) => remaining.filter(action => !!action.file === files).map(({ label, Icon, run, review, disabled }) =>
    <DropdownMenuItem key={label} disabled={disabled} onSelect={() => {
      if (review) reviewing.current = true;
      run();
    }}><Icon size={14} aria-hidden />{label}</DropdownMenuItem>);
  return <div className="flex shrink-0 items-center gap-1.5">
    {inline.map(action => {
      const { label, short, Icon, run, disabled } = action;
      const text = labels && short;
      return <ToolbarTooltip key={label} content={label}>
        <Button ref={action === focusAction ? trigger : undefined} disabled={disabled} size={text ? 'sm' : 'icon-sm'} variant="outline"
          type="button" className="shrink-0" aria-label={label} onClick={run}>
          <Icon size={14} aria-hidden />{text && <span className="max-w-32 truncate">{text}</span>}
        </Button>
      </ToolbarTooltip>;
    })}
    {remaining.length > 0 && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={focusAction ? undefined : trigger}
          aria-label="更多 PDF 操作"
          className={compact ? 'shrink-0 px-2 text-xs' : 'shrink-0'}
          size={compact ? 'sm' : 'icon-sm'}
          title="更多 PDF 操作"
          type="button"
          variant={compact && translationBusy ? 'secondary' : 'outline'}
        >
          {compact ? translationBusy ? '翻译中' : translationPaused ? '翻译已暂停' : '工具' : <MoreHorizontal size={14} aria-hidden="true" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent viewportAligned align="end" onCloseAutoFocus={event => {
        // Do not immediately steal focus back from the review popover.
        if (reviewing.current) event.preventDefault();
        reviewing.current = false;
      }}>
        {menuItems(false)}
        {remaining.some(action => action.file) && remaining.some(action => !action.file) && <DropdownMenuSeparator />}
        {menuItems(true)}
      </DropdownMenuContent>
    </DropdownMenu>)}
  </div>;
}

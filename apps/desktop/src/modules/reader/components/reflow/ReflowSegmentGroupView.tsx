import { ContentPreviewDialog } from '@/shared/components/ContentPreviewDialog';
import { DestructiveActionDialog } from '@/shared/components/DestructiveActionDialog';
import { foldDisplayTranslationLanguage, foldTranslationKey } from '../../folding/foldTranslations';
import { InteractiveListContent, ListItemInteractionProvider } from './InteractiveListContent';
import { findSourceSegment, listItemAddress, requiresListItemChoice } from '@/shared/lib/listItemSegments';
import { QuickAnnotationDelete } from '@/modules/annotations/components/QuickAnnotationDelete';
import { useExperimentPanel } from '../experiment/ExperimentPanel';
import { experimentMetrics } from '../experiment/experimentData';
import { ExperimentView } from '../experiment/ExperimentView';
import { SegmentRecordButton } from '../SegmentRecordButton';
import { VisualTextDialog } from '../pdf-reader/VisualTextDialog';
import { BlockDragGrip } from '../pdf-reader/BlockDragGrip';
import { isPdfBlockDragControl, usePdfBlockDrag } from '../pdf-reader/usePdfBlockDrag';
import { PdfBlockDragPreview } from '../pdf-reader/PdfBlockDragPreview';
import { PaperTextPreview as SourceSnapshotPreview } from '../navigation/PaperReferences';
import { BilingualHeading } from '../BilingualHeading';
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ChartNoAxesCombined, TextSelect, EyeOff, Link2, MessageCircle, Pin, StickyNote } from "lucide-react";
import { useParagraphTools } from './ReflowStudy';

import { Button } from '@/components/ui/button';
import { useReaderPins } from '../pins/ReaderPinsContext';
import { Badge } from "@/components/ui/badge";
import { useFoldReaderContext } from '../../folding/FoldReaderContext';
import { FoldedParagraph } from '../../folding/FoldedParagraph';
import { FoldTranslatedParagraph } from '../../folding/FoldTranslatedParagraph';
import type { FoldLevel } from '../../folding/useFoldReader';
import { SegmentFoldControls } from '../../folding/SegmentFoldControls';
import { FOLD_GESTURE_HINT, useFoldLevelGesture } from '../../folding/useFoldLevelGesture';
import { foldViewsForSource } from '../../folding/foldViews';
import { foldSourceIssue } from '../../folding/foldInput';
import { FoldTranslationButton } from '../../folding/FoldTranslationButton';
import { hoverInteractionBlocked } from '@/components/ui/hover-interactions';
import { cn } from "@/lib/utils";
import type { TranslatedSegment } from "@/shared/ipc/workspaceApi";
import { reflowTextSizeScale } from "@/shared/lib/readerPreferences";
import type { Annotation, SegmentBlockNote, SourceSegment } from "@/shared/types/domain";

import {
  logicalSegmentUid,
  segmentDisplayLabel
} from "../pdf-reader/readerUtils";
import { SegmentActionMenu } from "../pdf-reader/SegmentActionMenu";
import { useParagraphTranslation } from './ParagraphTranslationContext';
import { hasMatchingDocumentTranslation, paragraphTranslationRunning } from './paragraphTranslationState';
import { ParagraphTranslationActions } from './ParagraphTranslationControls';
import { SentenceAlignedTranslationContent } from './SentenceAlignedTranslationContent';
import { isVisualReflowComponent, resolveReflowContent, type ReflowContentPreference } from '@/shared/lib/reflowContentPreferences';
import { useReflowSegmentPreferences } from './ReflowSegmentPreferences';
import { ReflowSegmentContentActions, ReflowSegmentViewControls } from './ReflowContentControls';
import { ReflowContentLayers, parsedReflowMarkdown } from './ReflowContentLayers';
import type { ParagraphTranslation } from '@/shared/ipc/paragraphTranslationApi';
import type { SourceBacklinksBySegmentUid } from "../../types";
import type { SourceBacklink } from "../../types";
import {
  type ReflowSegmentGroup
} from "./buildReflowBlocks";

export type ReflowTranslationMode = "source" | "translation" | "bilingual" | "sentences";

import {
  warmReflowPreviewAssets,
  type ReflowPreviewPointerState
} from './ReflowSourcePreview';
import {
  reflowComponentKeyForGroup,
  reflowGroupTextScale,
  reflowGroupVisualSize,
  useReflowComponentPreferences
} from './ReflowComponentPreferencesContext';

export const ReflowSegmentGroupView = memo(function ReflowSegmentGroupView({
  active,
  activeSegmentUid,
  flashSegmentUid,
  focusedSentenceIndex,
  sentenceLinked = false,
  annotationsBySegmentUid,
  entryId,
  flashed,
  hoverPreviewEnabled,
  notesBySegmentUid,
  pdfDocument,
  pdfPreviewError,
  onRetryPdfPreview,
  reflowTranslationMode,
  segmentGroup,
  translationBySegmentUid,
  sourceLinkCountBySegmentUid,
  sourceBacklinksBySegmentUid,
  workspaceRoot,
  onActivateSegment,
  recordOpen = false,
  altClickOpensNote = false,
  onOpenSegmentAnnotation,
  onOpenSegmentWorkspace,
  onOpenSegmentNote,
  onPreviewChange,
  onRequirePdfDocument,
  onHideSegment,
  onAddSourceLink,
  onCopyContent,
  onCopySourceLink,
  onOpenSourceBacklink,
  onAddAssistantContext,
  onTranslateSegment,
}: {
  active: boolean;
  activeSegmentUid?: string | null;
  flashSegmentUid?: string | null;
  focusedSentenceIndex?: number;
  sentenceLinked?: boolean;
  annotationsBySegmentUid: Map<string, Annotation[]>;
  entryId: string;
  flashed: boolean;
  hoverPreviewEnabled: boolean;
  notesBySegmentUid: Map<string, SegmentBlockNote>;
  pdfDocument: PDFDocumentProxy | null;
  pdfPreviewError?: string | null;
  onRetryPdfPreview?: () => void;
  reflowTranslationMode: ReflowTranslationMode;
  segmentGroup: ReflowSegmentGroup;
  translationBySegmentUid: Map<string, TranslatedSegment>;
  sourceLinkCountBySegmentUid: Map<string, number>;
  sourceBacklinksBySegmentUid: SourceBacklinksBySegmentUid;
  workspaceRoot: string | null;
  onActivateSegment: (
    segment: SourceSegment,
    options?: { jumpToPdf?: boolean },
  ) => void;
  recordOpen?: boolean;
  altClickOpensNote?: boolean;
  onOpenSegmentAnnotation: (segment: SourceSegment) => void;
  onOpenSegmentWorkspace?: (segment: SourceSegment) => void;
  onOpenSegmentNote: (segment: SourceSegment, toggle?: boolean) => void;
  onPreviewChange: (next: ReflowPreviewPointerState | null) => void;
  onRequirePdfDocument: () => void;
  onHideSegment: (segment: SourceSegment) => void;
  onAddSourceLink?: (segment: SourceSegment) => void;
  onCopyContent: (segment: SourceSegment) => void;
  onCopySourceLink: (segment: SourceSegment) => void;
  onOpenSourceBacklink: (backlink: SourceBacklink) => void;
  onAddAssistantContext?: (segment: SourceSegment) => void;
  onTranslateSegment?: (segment: SourceSegment) => void;
}) {
  const componentPreferences = useReflowComponentPreferences();
  const fold = useFoldReaderContext();
  const pins = useReaderPins();
  const tools = useParagraphTools(segmentGroup, () => onPreviewChange(null));
  const paragraphTranslation = useParagraphTranslation(segmentGroup.body);
  const segmentPreferences = useReflowSegmentPreferences(logicalSegmentUid(segmentGroup.body));
  const componentKey = reflowComponentKeyForGroup(segmentGroup);
  const componentContent = componentPreferences.content?.[componentKey];
  const resolvedContent = resolveReflowContent(componentKey, reflowTranslationMode, componentContent, segmentPreferences.override);
  const foldActive = Boolean(componentKey === 'paragraph' && fold && fold.level !== 'off' && segmentPreferences.override?.translationView !== 'sentences');
  const content = foldActive ? { ...resolvedContent, translationView: 'paragraph' as const } : resolvedContent;
  const foldRecord = segmentGroup.body.segment_type === 'paragraph' ? fold?.records[segmentGroup.body.uid] : undefined;
  const foldLevel = foldActive ? (fold?.overrides[segmentGroup.body.uid] ?? fold?.level ?? 'off') : 'off';
  const foldViews = useMemo(() => foldActive && foldRecord ? foldViewsForSource(foldRecord, segmentGroup.body.text) : null,
    [foldActive, foldRecord, segmentGroup.body.text]);
  const foldIssue = useMemo(() => foldActive ? foldSourceIssue(segmentGroup.body) : 'unsupported',
    [foldActive, segmentGroup.body]);
  const foldEligible = foldIssue === null;
  const foldTooShort = foldIssue === 'too_short';
  // A new minimum does not discard results the reader already generated.
  const foldAvailable = Boolean((foldEligible || foldTooShort) && foldViews && foldLevel !== 'off');
  const foldedContent = foldAvailable && foldRecord && foldLevel !== 'off'
    ? <FoldedParagraph record={foldRecord} source={segmentGroup.body.text.trim()} level={foldLevel} views={foldViews} globalLevel={fold?.level} /> : undefined;
  const candidateTranslation = foldRecord && foldLevel !== 'off' && foldLevel !== 'full'
    ? foldRecord.translations?.[foldTranslationKey(foldLevel, foldDisplayTranslationLanguage(foldRecord))] : undefined;
  const foldTranslation = candidateTranslation && foldLevel !== 'off' && foldLevel !== 'full'
    && candidateTranslation.source_text === foldViews?.[foldLevel].text ? candidateTranslation : undefined;
  const componentTextScale = reflowGroupTextScale(segmentGroup, componentPreferences);
  const relatedImagePath =
    segmentGroup.assetPath ?? segmentGroup.body.asset_path ?? null;
  const hasNote = segmentGroup.segments.some((segment) =>
    notesBySegmentUid.has(segment.uid),
  );
  const groupAnnotations = segmentGroup.segments.flatMap(segment => annotationsBySegmentUid.get(segment.uid) ?? []);
  const sourceLinkCount = segmentGroup.segments.reduce(
    (total, segment) => total + (sourceLinkCountBySegmentUid.get(segment.uid) ?? 0),
    0,
  );
  const isHeading = segmentGroup.body.segment_type === "heading";
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);
  const [menuSegment, setMenuSegment] = useState(segmentGroup.body);
  const [showText, setShowText] = useState(false);
  const [compare, setCompare] = useState(false);
  const openPanel = useExperimentPanel();
  const metrics = useMemo(() => (componentKey === 'table' || componentKey === 'chart') ? experimentMetrics(segmentGroup.body) : [],
    [componentKey, segmentGroup.body]);
  const canDrag = Boolean(onAddAssistantContext || (openPanel && metrics.length));
  const blockDrag = usePdfBlockDrag(`${workspaceRoot}:${entryId}:${segmentGroup.body.uid}`, canDrag);
  const targetSegment = (target: EventTarget | null) => {
    const uid = target instanceof Element ? target.closest<HTMLElement>('[data-reflow-list-item]')?.dataset.reflowListItem : undefined;
    return (uid && findSourceSegment(segmentGroup.segments, uid)) || segmentGroup.body;
  };
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [isHiding, setIsHiding] = useState(false);
  const hideTimerRef = useRef<number | null>(null);
  const cancelTextClick = useRef<() => void>();
  const foldGestureEnabled = foldAvailable && !isHiding && !menuPosition && !tools.peek;
  const foldGestureRef = useFoldLevelGesture({
    enabled: foldGestureEnabled, level: foldLevel, scope: `${workspaceRoot}:${entryId}:${segmentGroup.body.uid}`,
    onChange: level => fold?.setOverride(segmentGroup.body.uid, level), onInteraction: () => onPreviewChange(null)
  });

  useEffect(
    () => () => {
      cancelTextClick.current?.();
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    },
    [],
  );

  const updatePreview = (
    event: ReactMouseEvent<HTMLElement>,
    segment = segmentGroup.body,
  ) => {
    if ((event.target as Element).closest('[data-paper-reference]')) { onPreviewChange(null); return; }
    if (!hoverPreviewEnabled || event.buttons !== 0 || hoverInteractionBlocked()) {
      onPreviewChange(null);
      return;
    }

    if (componentKey !== 'figure') {
      warmReflowPreviewAssets({
        entryId,
        markdown: segment.markdown ?? segment.text,
        pdfDocument,
        relatedImagePath,
        segment,
        workspaceRoot,
      });
      if (!pdfDocument && segment.bbox) onRequirePdfDocument();
    }
    onPreviewChange({
      position: { x: event.clientX, y: event.clientY },
      relatedImagePath,
      segment,
    });
  };

  const hideWithAnimation = () => {
    if (isHiding) {
      return;
    }
    setIsHiding(true);
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      onHideSegment(segmentGroup.body);
    }, 180);
  };

  return (
    <ListItemInteractionProvider value={{ activeUid: activeSegmentUid, flashUid: flashSegmentUid,
      dragUid: blockDrag.dragItem?.segment.uid, translations: translationBySegmentUid }}>
    <section
      ref={foldGestureRef}
      onBlur={tools.blur}
      aria-description={foldGestureEnabled ? FOLD_GESTURE_HINT : undefined}
      aria-keyshortcuts={foldGestureEnabled ? 'Control+ArrowUp Control+ArrowDown' : undefined}
      className={cn(
        "group reflow-segment relative min-w-0 scroll-mt-3 border-b border-border/65 px-2 py-4 outline-none transition-[background-color,opacity,transform] duration-200",
        componentKey === 'paragraph' && "py-2",
        isHeading && "border-t pt-9 pb-3",
        tools.dim && !flashed && !tools.peek && "opacity-40 focus-within:opacity-100",
        active && !sentenceLinked && focusedSentenceIndex === undefined && "bg-primary/5",
        flashed && !sentenceLinked && focusedSentenceIndex === undefined && "segment-navigation-highlight",
        isHiding && "-translate-x-2 scale-[0.99] opacity-0",
      )}
      id={`reflow-segment-${segmentGroup.body.uid}`}
      style={{ fontSize: `${componentTextScale}em` }}
      tabIndex={0}
      {...blockDrag.pointerHandlers}
      onPointerDownCapture={event => {
        if (!event.currentTarget.contains(event.target as Node)) return;
        const chart = (event.target as Element).closest('[data-experiment-trigger], [data-experiment-bar], [data-experiment-mark]');
        if (!chart && (event.target as Element).closest('[data-experiment-chart]')) return;
        const segment = targetSegment(event.target);
        if (event.button === 0 && event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey && !isPdfBlockDragControl(event.target) && requiresListItemChoice(segment)) {
          event.preventDefault(); event.stopPropagation(); onPreviewChange(null);
          setMenuSegment(segment); setMenuPosition({ x: event.clientX, y: event.clientY });
          return;
        }
        const target = event.target as Element;
        const grip = target.closest('[data-block-drag-grip]');
        const image = target.matches('img[data-reflow-fit]') && isVisualReflowComponent(componentKey);
        if (blockDrag.start(event, { entryId, workspaceRoot, segment,
          bbox: segment.bbox?.length === 4 ? segment.bbox as [number, number, number, number] : [0, 0, 1000, 1000] },
          grip ? 'grip' : image || (chart && metrics.length) ? 'visual' : 'modifier')) {
          onPreviewChange(null);
          setMenuPosition(null);
        }
      }}
      onClickCapture={event => {
        if (!event.currentTarget.contains(event.target as Node) || !blockDrag.consumeClick()) return;
        // A drop can open the modal before Chromium sends its compatibility click.
        // Do not swallow a later keyboard activation on return to the reader.
        if (!event.detail && (event.target as Element).closest('[data-experiment-trigger]')) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={(event) => {
        if ((event.target as Element).closest('button, a, input, textarea, [data-paper-reference]')) return;
        const selection = window.getSelection();
        if (selection?.toString().trim() && selection.anchorNode && event.currentTarget.contains(selection.anchorNode)) return;
        const segment = targetSegment(event.target);
        if (requiresListItemChoice(segment)) {
          setMenuSegment(segment); setMenuPosition({ x: event.clientX, y: event.clientY }); return;
        }
        if (altClickOpensNote && event.altKey) {
          onOpenSegmentNote(segment);
          return;
        }
        if (event.detail > 0 && !altClickOpensNote && (event.target as Element).closest('[data-reflow-body="paragraph"]')) {
          // Let a second press start native word selection without mounting a card between clicks.
          cancelTextClick.current?.();
          if (event.detail > 1) return;
          const controller = new AbortController();
          const timer = window.setTimeout(() => {
            controller.abort();
            if (window.getSelection()?.isCollapsed !== false) onActivateSegment(segment, { jumpToPdf: true });
          }, 240);
          const cancel = () => { controller.abort(); window.clearTimeout(timer); };
          cancelTextClick.current = cancel;
          for (const name of ['pointerdown', 'scroll', 'blur', 'keydown', 'neuink:reader-surface-change']) {
            window.addEventListener(name, cancel, { capture: true, signal: controller.signal });
          }
          return;
        }
        onActivateSegment(segment, { jumpToPdf: true });
      }}
      onContextMenu={(event) => {
        const selection = window.getSelection();
        if (selection?.toString().trim() && selection.anchorNode && event.currentTarget.contains(selection.anchorNode)) return;
        event.preventDefault();
        setMenuSegment(targetSegment(event.target));
        onPreviewChange(null);
        setMenuPosition({ x: event.clientX, y: event.clientY });
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget && !(event.target as HTMLElement).hasAttribute('data-reflow-list-item')) return;
        if (event.target === event.currentTarget) tools.keyDown(event);
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault();
          const bounds = (event.target as HTMLElement).getBoundingClientRect();
          setMenuSegment(targetSegment(event.target));
          setMenuPosition({ x: bounds.left + 16, y: bounds.top + 24 });
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          const segment = targetSegment(event.target);
          if (requiresListItemChoice(segment)) {
            const bounds = (event.target as HTMLElement).getBoundingClientRect();
            setMenuSegment(segment); setMenuPosition({ x: bounds.left + 16, y: bounds.top + 24 });
          } else if (altClickOpensNote) onOpenSegmentNote(segment, true);
          else onActivateSegment(segment, { jumpToPdf: true });
        }
      }}
      onMouseLeave={
        hoverPreviewEnabled ? () => onPreviewChange(null) : undefined
      }
      onMouseMove={
        hoverPreviewEnabled
          ? (event) => {
              if (tools.peek || segmentGroup.body.segment_type === "list" ||
                  (event.target as Element).closest('[data-reading-sentence-index], [data-reflow-tools]')) {
                onPreviewChange(null);
                return;
              }
              updatePreview(event);
            }
          : undefined
      }
    >
      <PdfBlockDragPreview item={blockDrag.dragItem} preview={blockDrag.preview} metrics={metrics} canChat={Boolean(onAddAssistantContext)} showSource={false} />
      <div
        aria-hidden="true"
        className="absolute bottom-0 left-0 top-0 z-[1] w-12 -translate-x-12"
        onMouseMove={(event) => { event.stopPropagation(); onPreviewChange(null); }}
      />
      <button
        className="pointer-events-none absolute left-0 top-2 z-[2] reflow-hide-segment grid size-7 -translate-x-full place-items-center rounded-sm border bg-background/95 text-muted-foreground opacity-0 shadow-sm ring-1 ring-foreground/5 transition-[opacity,background-color,color] duration-150 hover:bg-muted hover:text-foreground focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
        title="隐藏此重排元素"
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          hideWithAnimation();
        }}
        onMouseMove={(event) => { event.stopPropagation(); onPreviewChange(null); }}
      >
        <EyeOff size={15} aria-hidden="true" />
      </button>
      <div className="min-w-0">
        <div data-reflow-tools className="mb-2 flex min-w-0 items-center gap-1"
          data-quiet={componentKey === 'paragraph' && !recordOpen && !hasNote && !groupAnnotations.length && !sourceLinkCount || undefined}>
          <div className="reflow-segment-metadata flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 text-xs text-muted-foreground">
            {canDrag && !requiresListItemChoice(segmentGroup.body) && <BlockDragGrip experiment={Boolean(metrics.length)} />}
            <Badge variant="outline" className="h-6 shrink-0">
              {segmentDisplayLabel(segmentGroup.body)}
            </Badge>
            <span className="shrink-0 whitespace-nowrap">第 {segmentGroup.body.page_idx + 1} 页</span>
            {openPanel && metrics.length > 0 && <Button type="button" variant="ghost" size="sm" data-experiment-trigger=""
              className="shrink-0 cursor-grab touch-none active:cursor-grabbing" title="向右拖动生成图表，或点击打开数据可视化"
              onClick={event => {
                event.stopPropagation();
                onPreviewChange(null);
                openPanel({ metrics, page: segmentGroup.body.page_idx + 1, trigger: event.currentTarget });
              }}>
              <ChartNoAxesCombined aria-hidden />可视化
            </Button>}
            {metrics.length > 0 && <Button type="button" size="sm" variant={compare ? 'secondary' : 'ghost'}
              className="shrink-0" aria-expanded={compare}
              onClick={event => { event.stopPropagation(); onPreviewChange(null); setCompare(value => !value); }}>
              {compare ? '收起对照' : '展开对照'}
            </Button>}
            {isVisualReflowComponent(componentKey) && (segmentGroup.body.bbox || componentKey !== 'figure') &&
              <Button type="button" size="sm" variant="ghost" className="shrink-0" title="选取图中文字或复制全部"
                onClick={event => { event.stopPropagation(); onPreviewChange(null); setShowText(true); }}>
                <TextSelect aria-hidden />图中文字
              </Button>}
            {pins && isVisualReflowComponent(componentKey) && (
              <Button size="sm" variant="ghost" className="shrink-0" title="固定在阅读区，滚动时文字自动环绕"
                onClick={event => {
                  event.stopPropagation();
                  onPreviewChange(null);
                  pins.pin(segmentGroup.body);
                }}>
                <Pin aria-hidden="true" />
                {pins.has(segmentGroup.body.uid) ? '查看固钉' : componentKey === 'table' ? '固定表格' : '固定图片'}
              </Button>
            )}
            {tools.buttons}
            {componentKey === 'paragraph' && <ReflowSegmentViewControls
              value={segmentPreferences.override?.translationView ?? 'inherit'} onInteraction={() => onPreviewChange(null)}
              onChange={view => segmentPreferences.update(view === 'inherit' ? { translationView: undefined }
                : { translationView: view })} />}
            {foldActive && segmentGroup.body.segment_type === 'paragraph' && <SegmentFoldControls
              value={fold?.overrides[segmentGroup.body.uid] ?? 'inherit'} globalLevel={fold?.level ?? 'off'}
              eligible={foldEligible || foldAvailable} available={foldAvailable}
              generating={fold?.running && fold.task?.progress?.activeSegmentUids?.includes(segmentGroup.body.uid)}
              disabled={fold?.running || !fold?.root || fold?.loadState !== 'ready'}
              onGenerate={() => { fold?.start([segmentGroup.body]); }} onChange={value => fold?.setOverride(segmentGroup.body.uid, value)}
              onInteraction={() => onPreviewChange(null)} />}
            <div className="ml-auto flex shrink-0 items-center gap-1.5" data-reflow-metadata-trailing>
            {hasNote ? (
              <Badge className="gap-1 bg-primary/10 text-primary hover:bg-primary/10">
                <StickyNote size={11} />
                Note
              </Badge>
            ) : null}
            {sourceLinkCount > 0 ? (
              <Badge className="gap-1 bg-success-surface text-success hover:bg-success-surface">
                <Link2 size={11} />
                Reference {sourceLinkCount}
              </Badge>
            ) : null}
            {groupAnnotations.length > 0 ? (
              <Badge className="gap-1 bg-warning-surface text-warning hover:bg-warning-surface">
                <MessageCircle size={11} />
                批注 {groupAnnotations.length}
              </Badge>
            ) : null}
            {groupAnnotations.length === 1 && <QuickAnnotationDelete annotation={groupAnnotations[0]} />}
            <MineruMetadataBadges segment={segmentGroup.body} />
            </div>
          </div>
          {!requiresListItemChoice(segmentGroup.body) && <SegmentRecordButton open={recordOpen}
            onToggle={() => { onPreviewChange(null); onOpenSegmentNote(segmentGroup.body, true); }} />}
        </div>
          <div {...tools.hoverHandlers} data-block-drag-enabled={canDrag ? '' : undefined} data-reflow-body={segmentGroup.body.segment_type} data-reading-selection-card-segment={segmentGroup.body.uid} data-reading-selection-source={foldAvailable && foldLevel !== 'full' ? undefined : segmentGroup.body.uid}>
          <ReflowGroupContent
            content={tools.peek ? { parsed: true, translation: false, image: false, translationView: 'paragraph' } : content}
            paragraphRecord={paragraphTranslation.record}
            focusedSentenceIndex={focusedSentenceIndex}
            onEnhance={paragraphTranslation.context?.ready ? () => {
              if (paragraphTranslation.context?.pending.has(segmentGroup.body.uid) || paragraphTranslationRunning(paragraphTranslation.record)) return;
              segmentPreferences.update({ translation: true, translationView: 'sentences' });
              paragraphTranslation.context?.translate(segmentGroup.body.uid, true);
            } : undefined}
            enhancing={Boolean(paragraphTranslation.context?.pending.has(segmentGroup.body.uid) || paragraphTranslationRunning(paragraphTranslation.record))}
            pdfError={pdfPreviewError}
            onRetryPdf={onRetryPdfPreview}
            entryId={entryId}
            reflowTranslationMode={reflowTranslationMode}
            relatedImagePath={relatedImagePath}
            pdfDocument={pdfDocument}
            hoverPreviewEnabled={hoverPreviewEnabled}
            segmentGroup={segmentGroup}
            translationBySegmentUid={translationBySegmentUid}
            workspaceRoot={workspaceRoot}
            onPreviewChange={onPreviewChange}
            onRequirePdfDocument={onRequirePdfDocument}
            foldedContent={tools.peek ? undefined : foldedContent}
            globalFoldLevel={fold?.level}
            foldedTranslationMissing={Boolean(foldAvailable && foldLevel !== 'full')}
            foldedTranslation={foldTranslation?.translated_text}
            foldedTranslationLabel={foldRecord && foldDisplayTranslationLanguage(foldRecord) === 'en' ? '英文译文' : '中文译文'}
            foldTranslationAction={foldAvailable && foldRecord && foldLevel !== 'off' && foldLevel !== 'full' && fold ?
              <FoldTranslationButton key={`${segmentGroup.body.uid}:${foldLevel}`} root={workspaceRoot} entryId={entryId} title={fold.title} record={foldRecord} level={foldLevel} /> : undefined}
          />
          </div>
          {metrics.length > 0 && <section hidden={!compare} aria-label="实验图表" data-experiment-chart=""
            className="@container mt-2 min-w-0 border-t pt-1 text-foreground"
            onClick={event => event.stopPropagation()} onMouseMove={event => event.stopPropagation()}>
            <ExperimentView metrics={metrics} detail open={compare} />
          </section>}
          {foldAvailable && foldRecord && foldLevel !== 'full' ? <ContentPreviewDialog className="mt-2" label="查看原文依据" title="原文依据">
            <div className="mt-1 space-y-1">{foldRecord.brief.map((sentence, index) =>
              <div key={foldRecord.evidence[index]} className="whitespace-pre-wrap" data-reading-selection-source={segmentGroup.body.uid} data-reading-selection-origin="derived">{sentence}</div>)}</div>
            {foldEligible ? <button type="button" className="mt-1 text-primary underline" disabled={fold?.running} onClick={event => { event.stopPropagation(); setConfirmRegenerate(true); }}>重新生成本段</button> : null}
            {confirmRegenerate && <DestructiveActionDialog open title="重新生成本段详略？"
              description="当前段落已有的详略和对应译文会被新结果替换。"
              confirmLabel="重新生成" disabled={fold?.running}
              onCancel={() => setConfirmRegenerate(false)}
              onConfirm={() => {
                if (fold?.start([segmentGroup.body], true)) setConfirmRegenerate(false);
              }} />}
          </ContentPreviewDialog> : null}
      </div>
      {showText && <VisualTextDialog segment={segmentGroup.body} pdf={pdfDocument}
        requestPdf={onRequirePdfDocument} pdfError={pdfPreviewError} retryPdf={onRetryPdfPreview} onClose={() => setShowText(false)} />}
      {menuPosition ? (
        <SegmentActionMenu
          canAddSourceLink={Boolean(onAddSourceLink)}
          canCopyContent={true}
          canCopySourceLink={true}
          position={menuPosition}
          segment={menuSegment}
          wholeListSegment={listItemAddress(menuSegment.uid) ? segmentGroup.body : undefined}
          sourceBacklinks={
            sourceBacklinksBySegmentUid[menuSegment.uid] ??
            sourceBacklinksBySegmentUid[logicalSegmentUid(menuSegment)] ??
            []
          }
          onClose={() => setMenuPosition(null)}
          onOpenSegmentAnnotation={onOpenSegmentAnnotation}
          onOpenSegmentWorkspace={onOpenSegmentWorkspace}
          onOpenSegmentNote={onOpenSegmentNote}
          onAddSourceLink={onAddSourceLink}
          onOpenVisualText={() => setShowText(true)}
          onCopyContent={onCopyContent}
          onCopySourceLink={onCopySourceLink}
          onAddAssistantContext={onAddAssistantContext}
          onTranslateSegment={componentKey === 'figure' ? undefined : onTranslateSegment}
          displayActions={componentKey === 'figure' || listItemAddress(menuSegment.uid) ? undefined : <ReflowSegmentContentActions component={componentKey} value={content} overridden={Boolean(segmentPreferences.override)}
            onChange={patch => {
              segmentPreferences.update(patch);
              setMenuPosition(null);
            }} />}
          translationActions={componentKey !== 'figure' && paragraphTranslation.context ? <ParagraphTranslationActions segment={segmentGroup.body} close={() => setMenuPosition(null)}
            hasDocumentTranslation={hasMatchingDocumentTranslation(segmentGroup.body, translationBySegmentUid.get(segmentGroup.body.uid))}
            viewControls={false} onTranslate={view => { segmentPreferences.update({ translation: true, translationView: view ?? 'sentences' }); }} /> : undefined}
          onHideSegment={listItemAddress(menuSegment.uid) ? undefined : onHideSegment}
          onOpenSourceBacklink={onOpenSourceBacklink}
        />
      ) : null}
    </section>
    </ListItemInteractionProvider>
  );
});

function ReflowGroupContent({
  content,
  paragraphRecord,
  focusedSentenceIndex,
  onEnhance,
  enhancing,
  pdfError,
  onRetryPdf,
  entryId,
  reflowTranslationMode,
  relatedImagePath,
  pdfDocument,
  hoverPreviewEnabled,
  segmentGroup,
  translationBySegmentUid,
  workspaceRoot,
  onPreviewChange,
  onRequirePdfDocument,
  foldedContent,
  globalFoldLevel,
  foldedTranslationMissing,
  foldedTranslation,
  foldedTranslationLabel,
  foldTranslationAction,
}: {
  content: ReflowContentPreference;
  paragraphRecord?: ParagraphTranslation;
  focusedSentenceIndex?: number;
  onEnhance?: () => void;
  enhancing: boolean;
  pdfError?: string | null;
  onRetryPdf?: () => void;
  entryId: string;
  reflowTranslationMode: ReflowTranslationMode;
  relatedImagePath: string | null;
  pdfDocument: PDFDocumentProxy | null;
  hoverPreviewEnabled: boolean;
  segmentGroup: ReflowSegmentGroup;
  translationBySegmentUid: Map<string, TranslatedSegment>;
  workspaceRoot: string | null;
  onPreviewChange: (next: ReflowPreviewPointerState | null) => void;
  onRequirePdfDocument: () => void;
  foldedContent?: React.ReactNode;
  globalFoldLevel?: FoldLevel;
  foldedTranslationMissing?: boolean;
  foldedTranslation?: string;
  foldedTranslationLabel?: string;
  foldTranslationAction?: React.ReactNode;
}) {
  const componentPreferences = useReflowComponentPreferences();
  const segment = segmentGroup.body;
  const documentTranslation = translationBySegmentUid.get(segment.uid);
  const savedTranslation = hasMatchingDocumentTranslation(segment, documentTranslation)
    ? documentTranslation?.translated_text
    : paragraphRecord?.paragraph.status === 'succeeded' ? paragraphRecord.paragraph.value : null;
  const headingSource = segment.segment_type === 'heading' && content.parsed && content.translation
    ? parsedReflowMarkdown(segment) : '';
  const pairedContent = headingSource && savedTranslation?.trim()
    ? <div className={headingClassName(segment)}>
        <BilingualHeading source={headingSource} translation={savedTranslation}
          renderText={markdown => <SourceSnapshotPreview allowScroll={false} markdown={markdown} segmentType="heading"
            sourceEntryId={entryId} workspaceRoot={workspaceRoot} />} />
      </div>
    : segment.segment_type === 'paragraph' && content.translationView === 'sentences'
    ? <SentenceAlignedTranslationContent source={segment.markdown ?? segment.text} savedTranslation={savedTranslation}
        showOriginal={content.parsed} showTranslation={content.translation} entryId={entryId} workspaceRoot={workspaceRoot}
        segmentUid={segment.uid} focusedSentenceIndex={focusedSentenceIndex}
        onEnhance={content.translation && !savedTranslation ? onEnhance : undefined} enhancing={enhancing}
        aiError={paragraphRecord?.paragraph.status === 'failed' ? paragraphRecord.paragraph.error : null} />
    : undefined;

  return (
    <div className="grid min-w-0 gap-3">
      {content.translation && documentTranslation?.status === 'failed' && <p role="status" className="text-xs text-warning">本段翻译未完成：{documentTranslation.error ?? '请重试本段'}。其他段落继续处理，可在翻译任务中重试。</p>}
      <ReflowContentLayers
        entryId={entryId}
        content={content}
        pdfDocument={pdfDocument}
        pdfError={pdfError}
        onRequirePdfDocument={onRequirePdfDocument}
        onRetryPdf={onRetryPdf}
        imageDetailEnabled={componentPreferences.imageClickToOpen}
        size={reflowGroupVisualSize(segmentGroup, componentPreferences)}
        parsedContent={foldedContent ?? (isVisualReflowComponent(reflowComponentKeyForGroup(segmentGroup)) ? undefined : <TextReflowContent
          entryId={entryId} hoverPreviewEnabled={hoverPreviewEnabled} onPreviewChange={onPreviewChange} pdfDocument={pdfDocument}
          reflowTranslationMode="source" relatedImagePath={null}
          segment={{ ...segmentGroup.body, markdown: parsedReflowMarkdown(segmentGroup.body) }}
          translatedText={null} workspaceRoot={workspaceRoot} />)}
        translationContent={foldedTranslationMissing && foldedTranslation && !/[*_`]|\]\(|<[^>]+>/.test(foldedTranslation) ? <FoldTranslatedParagraph text={foldedTranslation} globalLevel={globalFoldLevel} label={foldedTranslationLabel} /> : isVisualReflowComponent(reflowComponentKeyForGroup(segmentGroup)) ? undefined : <TextReflowContent
          entryId={entryId} hoverPreviewEnabled={hoverPreviewEnabled} onPreviewChange={onPreviewChange} pdfDocument={pdfDocument}
          reflowTranslationMode="translation" relatedImagePath={null} segment={segmentGroup.body}
          translatedText={foldedTranslationMissing ? foldedTranslation ?? null : savedTranslation ?? null} workspaceRoot={workspaceRoot} />}
        pairedContent={pairedContent}
        parsedIsDerived={foldedTranslationMissing}
        relatedImagePath={relatedImagePath}
        segment={segmentGroup.body}
        translatedText={
          foldedTranslationMissing ? foldedTranslation ?? null : savedTranslation ?? null
        }
        translationLabel={foldedTranslationMissing ? foldedTranslationLabel : undefined}
        translationEmptyMessage={foldedTranslationMissing ? '当前详略暂无对应译文。' : undefined}
        translationMissingAction={foldedTranslationMissing ? foldTranslationAction : undefined}
        workspaceRoot={workspaceRoot}
      />

      {componentPreferences.supportingText.visible ? segmentGroup.captions.map((caption) => (
        <RoleText
          key={caption.uid}
          label={segmentDisplayLabel(caption)}
          entryId={entryId}
          hoverPreviewEnabled={hoverPreviewEnabled}
          reflowTranslationMode={reflowTranslationMode}
          relatedImagePath={relatedImagePath}
          pdfDocument={pdfDocument}
          segment={caption}
          translatedText={
            translationBySegmentUid.get(caption.uid)?.translated_text ?? null
          }
          workspaceRoot={workspaceRoot}
          onPreviewChange={onPreviewChange}
          onRequirePdfDocument={onRequirePdfDocument}
        />
      )) : null}

      {componentPreferences.supportingText.visible ? segmentGroup.footnotes.map((footnote) => (
        <RoleText
          key={footnote.uid}
          label={segmentDisplayLabel(footnote)}
          entryId={entryId}
          hoverPreviewEnabled={hoverPreviewEnabled}
          reflowTranslationMode={reflowTranslationMode}
          relatedImagePath={relatedImagePath}
          pdfDocument={pdfDocument}
          segment={footnote}
          subtle
          translatedText={
            translationBySegmentUid.get(footnote.uid)?.translated_text ?? null
          }
          workspaceRoot={workspaceRoot}
          onPreviewChange={onPreviewChange}
          onRequirePdfDocument={onRequirePdfDocument}
        />
      )) : null}
    </div>
  );
}

function TextReflowContent({
  entryId,
  hoverPreviewEnabled,
  onPreviewChange,
  pdfDocument,
  reflowTranslationMode,
  relatedImagePath,
  segment,
  translatedText,
  workspaceRoot,
}: {
  entryId: string;
  hoverPreviewEnabled: boolean;
  onPreviewChange: (next: ReflowPreviewPointerState | null) => void;
  pdfDocument: PDFDocumentProxy | null;
  reflowTranslationMode: ReflowTranslationMode;
  relatedImagePath: string | null;
  segment: SourceSegment;
  translatedText: string | null;
  workspaceRoot: string | null;
}) {
  const text = segment.markdown ?? segment.text;
  const { imageClickToOpen } = useReflowComponentPreferences();

  if (segment.segment_type === "heading") {
    return (
      <div className={headingClassName(segment)}>
        <SegmentText
          entryId={entryId}
          originalText={text}
          reflowTranslationMode={reflowTranslationMode}
          segment={segment}
          translatedText={translatedText}
          workspaceRoot={workspaceRoot}
        />
      </div>
    );
  }

  if (segment.segment_type === "list") {
    return (
      <div className="min-w-0 text-[1em] leading-relaxed text-foreground">
        <InteractiveListContent
          entryId={entryId}
          hoverPreviewEnabled={hoverPreviewEnabled}
          onPreviewChange={onPreviewChange}
          pdfDocument={pdfDocument}
          reflowTranslationMode={reflowTranslationMode}
          relatedImagePath={relatedImagePath}
          segment={segment}
          translatedText={translatedText}
          workspaceRoot={workspaceRoot}
        />
      </div>
    );
  }

  if (segment.segment_type === "code") {
    return (
      <div className="min-w-0 text-[0.8125em] leading-normal">
        <SegmentText
          entryId={entryId}
          originalText={text}
          reflowTranslationMode={reflowTranslationMode}
          segment={segment}
          translatedText={translatedText}
          workspaceRoot={workspaceRoot}
        />
      </div>
    );
  }

  if (segment.segment_type === "math") {
    return (
      <div className="min-w-0 text-[1em] leading-relaxed">
        <SegmentText
          entryId={entryId}
          originalText={text}
          reflowTranslationMode={reflowTranslationMode}
          relatedImagePath={relatedImagePath}
          segment={segment}
          translatedText={translatedText}
          workspaceRoot={workspaceRoot}
        />
      </div>
    );
  }

  if (
    segment.segment_type === "page_footnote" ||
    segment.segment_type === "aside_text"
  ) {
    return (
      <div className="min-w-0 border-l-2 border-muted-foreground/25 pl-3 text-[0.875em] text-muted-foreground">
        <SourceSnapshotPreview
          allowScroll={false}
          imageDetailEnabled={imageClickToOpen}
          compact
          markdown={displayTextForMode(
            text,
            translatedText,
            reflowTranslationMode,
          )}
          segmentType={segment.segment_type}
          sourceEntryId={entryId}
          showMermaidDiagrams
          workspaceRoot={workspaceRoot}
        />
      </div>
    );
  }

  return (
    <SegmentText
      entryId={entryId}
      originalText={text}
      reflowTranslationMode={reflowTranslationMode}
      relatedImagePath={relatedImagePath}
      segment={segment}
      translatedText={translatedText}
      workspaceRoot={workspaceRoot}
    />
  );
}

function MineruMetadataBadges({ segment }: { segment: SourceSegment }) {
  const metadata = segment.mineru_metadata ?? {};
  const items = [
    segment.raw_type ? `MinerU: ${segment.raw_type}` : null,
    segment.sub_type ?? metadata.sub_type ?? null,
    metadata.level ? `Level ${metadata.level}` : null,
    metadata.list_type ?? null,
    metadata.table_type ?? null,
    metadata.math_type ?? null,
    metadata.code_language ?? metadata.language ?? metadata.lang ?? null,
    metadata.anchor ? `Anchor ${metadata.anchor}` : null,
    metadata.angle ? `Angle ${metadata.angle}` : null,
  ].filter(Boolean) as string[];

  if (items.length === 0) {
    return null;
  }

  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      {items.slice(0, 4).map((item) => (
        <Badge
          className="max-w-[160px] truncate bg-muted text-muted-foreground hover:bg-muted"
          key={item}
          title={item}
        >
          {item}
        </Badge>
      ))}
    </span>
  );
}

function headingClassName(segment: SourceSegment) {
  const level = Number(segment.mineru_metadata?.level ?? 2);
  return cn(
    "min-w-0 break-words font-semibold leading-snug text-foreground",
    level <= 1 && "text-[1.5em]",
    level === 2 && "text-[1.25em]",
    level === 3 && "text-[1.125em]",
    level >= 4 && "text-[1em]",
  );
}

function RoleText({
  entryId,
  hoverPreviewEnabled,
  label,
  reflowTranslationMode,
  relatedImagePath,
  pdfDocument,
  segment,
  subtle = false,
  translatedText,
  workspaceRoot,
  onPreviewChange,
  onRequirePdfDocument,
}: {
  entryId: string;
  hoverPreviewEnabled: boolean;
  label: string;
  reflowTranslationMode: ReflowTranslationMode;
  relatedImagePath?: string | null;
  pdfDocument: PDFDocumentProxy | null;
  segment: SourceSegment;
  subtle?: boolean;
  translatedText: string | null;
  workspaceRoot: string | null;
  onPreviewChange: (next: ReflowPreviewPointerState | null) => void;
  onRequirePdfDocument: () => void;
}) {
  const componentPreferences = useReflowComponentPreferences();
  const content = resolveReflowContent('supportingText', reflowTranslationMode, componentPreferences.content?.supportingText);
  if (!content.image && !content.parsed && !content.translation) return null;
  return (
    <div
      className={cn(
        "min-w-0 overflow-hidden rounded-sm border-l-2 px-3 py-2",
        subtle
          ? "bg-muted/30 text-[0.75em] text-muted-foreground"
          : "bg-muted/40 text-[0.875em]",
      )}
      style={{ fontSize: `${reflowTextSizeScale(componentPreferences.supportingText.size)}em` }}
      onMouseMove={(event) => {
        event.stopPropagation();
        if (!hoverPreviewEnabled || event.buttons !== 0 || hoverInteractionBlocked()) {
          onPreviewChange(null);
          return;
        }
        warmReflowPreviewAssets({
          entryId,
          markdown: segment.markdown ?? segment.text,
          pdfDocument,
          relatedImagePath,
          segment,
          workspaceRoot,
        });
        if (!pdfDocument && segment.bbox) {
          onRequirePdfDocument();
        }
        onPreviewChange({
          position: { x: event.clientX, y: event.clientY },
          relatedImagePath,
          segment,
        });
      }}
    >
      <div className="mb-1 text-[11px] font-semibold text-muted-foreground">
        {label}
      </div>
      <ReflowContentLayers entryId={entryId} content={content} relatedImagePath={segment.asset_path ?? null} segment={segment}
        translatedText={translatedText} workspaceRoot={workspaceRoot} pdfDocument={pdfDocument} onRequirePdfDocument={onRequirePdfDocument}
        size="standard" imageDetailEnabled={componentPreferences.imageClickToOpen} />
    </div>
  );
}

function SegmentText({
  entryId,
  imageSize = 'standard',
  originalText,
  reflowTranslationMode,
  relatedImagePath,
  segment,
  translatedText,
  workspaceRoot,
}: {
  entryId: string;
  imageSize?: 'compact' | 'standard' | 'large' | 'full';
  originalText: string;
  reflowTranslationMode: ReflowTranslationMode;
  relatedImagePath?: string | null;
  segment: SourceSegment;
  translatedText: string | null;
  workspaceRoot: string | null;
}) {
  const { imageClickToOpen: imageDetailEnabled } = useReflowComponentPreferences();
  if (reflowTranslationMode === "translation") {
    return (
      <SourceSnapshotPreview
        allowScroll={false}
        imageDetailEnabled={imageDetailEnabled}
        imageSize={imageSize}
        markdown={translatedText?.trim() || originalText}
        relatedImagePath={relatedImagePath}
        segmentType={segment.segment_type}
        sourceEntryId={entryId || null}
        showMermaidDiagrams
        workspaceRoot={workspaceRoot}
      />
    );
  }

  if ((reflowTranslationMode === "bilingual" || reflowTranslationMode === "sentences") && translatedText?.trim()) {
    return (
      <div className="grid min-w-0 gap-2">
        <SourceSnapshotPreview
          allowScroll={false}
          imageDetailEnabled={imageDetailEnabled}
          imageSize={imageSize}
          markdown={originalText}
          relatedImagePath={relatedImagePath}
          segmentType={segment.segment_type}
          sourceEntryId={entryId || null}
          showMermaidDiagrams
          workspaceRoot={workspaceRoot}
        />
        <div className="min-w-0 border-t pt-2 text-[0.95em] text-muted-foreground">
          <SourceSnapshotPreview
            allowScroll={false}
            imageDetailEnabled={imageDetailEnabled}
            markdown={translatedText}
            segmentType={segment.segment_type}
            sourceEntryId={entryId || null}
            showMermaidDiagrams
            workspaceRoot={workspaceRoot}
          />
        </div>
      </div>
    );
  }

  return (
    <SourceSnapshotPreview
      allowScroll={false}
      imageDetailEnabled={imageDetailEnabled}
      imageSize={imageSize}
      markdown={originalText}
      relatedImagePath={relatedImagePath}
      segmentType={segment.segment_type}
      sourceEntryId={entryId || null}
      showMermaidDiagrams
      workspaceRoot={workspaceRoot}
    />
  );
}

function displayTextForMode(
  originalText: string,
  translatedText: string | null,
  mode: ReflowTranslationMode,
) {
  if (mode === "translation") {
    return translatedText?.trim() || originalText;
  }
  if (mode === "bilingual" && translatedText?.trim()) {
    return `${originalText}\n\n---\n\n${translatedText}`;
  }
  return originalText;
}

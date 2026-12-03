import { memo, useEffect, useMemo, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { Link2, MessageCircle, StickyNote } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { annotationPaperProps } from '@/modules/annotations/annotationPaper';
import { PointerPreview, placePointerPreview } from '@/components/ui/pointer-preview';
import { useReaderPreviewVisible } from '@/components/ui/hover-interactions';
import { cn } from '@/lib/utils';
import { SourceSnapshotPreview } from '@/shared/components/SourceSnapshotPreview';
import type { TranslatedSegment, TranslationStatus } from '@/shared/ipc/workspaceApi';
import { normalizePdfPreviewSize, type PdfHoverPreviewFontSize, type PdfHoverPreviewSize } from '@/shared/lib/readerPreferences';
import type { Annotation, SourceSegment } from '@/shared/types/domain';

import { segmentColor, segmentDisplayLabel } from './readerUtils';
import { ListHoverPreview } from './ListHoverPreview';
import { pdfPreviewTextMetrics } from './pdfPreviewTypography';
import { translatedListItemText } from './listItemTranslation';
import { FittedTranslation } from './FittedTranslation';
import { preservesOriginalContent } from '../../translation/translationEligibility';
import { parseListItemRegions, type ListItemRegion } from './listItemRegions';

const PREVIEW_MARGIN = 12;
const PREVIEW_COLUMN_GAP = 18;

function SegmentRegionImpl({
  flashed,
  hasAnnotation,
  hasNote,
  active,
  hovered,
  interactionSuppressed = false,
  isContinuation,
  listItemIndex,
  pageIdx,
  previewPosition,
  previewNotice,
  previewActions,
  previewOriginalText,
  previewTranslatedText,
  previewFontSize = 100,
  previewSize = 100,
  previewShowRegion,
  previewShowOriginal,
  previewShowNote,
  previewShowAnnotation,
  previewShowTranslation,
  previewNote,
  previewAnnotations,
  relatedImagePath,
  relatedCaptionText,
  regionBbox,
  regionId,
  segment,
  showRegions,
  sourceBacklinkCount,
  sourceEntryId,
  sourceSegmentUid,
  sourceLinkHint,
  translatedSegment,
  translationStatus,
  translationMode,
  translationVisible,
  replacementFontSize,
  workspaceRoot,
  onAddSourceLink,
  onPreviewPointerEnter,
  onPreviewPointerLeave,
  onToggleSegment,
  onOpenNote, onOpenAnnotation, openedPanel, openedAnnotationId
}: {
  flashed: boolean;
  hasAnnotation: boolean;
  hasNote: boolean;
  active: boolean;
  hovered: boolean;
  interactionSuppressed?: boolean;
  isContinuation: boolean;
  listItemIndex?: number;
  pageIdx: number;
  previewPosition: { x: number; segmentRight?: number; segmentTop: number; segmentBottom: number } | null;
  previewNotice?: string | null;
  previewActions?: ReactNode;
  previewOriginalText?: string;
  previewTranslatedText?: string | null;
  previewFontSize?: PdfHoverPreviewFontSize;
  previewSize?: PdfHoverPreviewSize;
  previewShowRegion: boolean;
  previewShowOriginal: boolean;
  previewShowNote: boolean;
  previewShowAnnotation: boolean;
  previewShowTranslation: boolean;
  previewNote: string | null;
  previewAnnotations: Annotation[];
  relatedImagePath?: string | null;
  relatedCaptionText?: string | null;
  regionBbox: readonly [number, number, number, number];
  regionId: string;
  segment: SourceSegment;
  showRegions: boolean;
  sourceBacklinkCount: number;
  sourceEntryId: string;
  sourceSegmentUid?: string;
  sourceLinkHint?: string;
  translatedSegment: TranslatedSegment | null;
  translationStatus: TranslationStatus | null;
  translationMode: 'replace' | 'hover';
  translationVisible: boolean;
  replacementFontSize?: number;
  workspaceRoot: string | null;
  onAddSourceLink?: (segment: SourceSegment) => void;
  onPreviewPointerEnter?: () => void;
  onPreviewPointerLeave?: () => void;
  onToggleSegment: (segment: SourceSegment) => void;
  onOpenNote?: (segment: SourceSegment) => void;
  onOpenAnnotation?: (segment: SourceSegment, annotationId?: string) => void;
  openedAnnotationId?: string;
  openedPanel?: 'segment' | 'annotation';
  annotationCount?: number;
}) {
  const [hoveredAnnotationButton, setHoveredAnnotationButton] = useState<Annotation | null>(null);
  const [noteActionHeld, setNoteActionHeld] = useState(false);
  const [noteActionVisible, setNoteActionVisible] = useState(hovered || active);
  useEffect(() => {
    if (hovered || active || noteActionHeld) { setNoteActionVisible(true); return; }
    const timer = window.setTimeout(() => setNoteActionVisible(false), 450);
    return () => window.clearTimeout(timer);
  }, [hovered, active, noteActionHeld]);
  const [hoveredListItemBbox, setHoveredListItemBbox] = useState<ListItemRegion['bbox'] | null>(null);
  const [x0, y0, x1, y1] = regionBbox;
  const color = segmentColor(segment.segment_type);
  const displayLabel = segmentDisplayLabel(segment);
  const hasIndicators = hasNote || hasAnnotation || sourceBacklinkCount > 0;
  const visible = !interactionSuppressed && (showRegions || (hovered && previewShowRegion));
  const indicatorsExpanded = hovered || active;
  const interactive = !interactionSuppressed && (showRegions || flashed || hasIndicators || hovered || active);
  const translatedText = useMemo(() => {
    const fullTranslation = translatedSegment?.translated_text?.trim() || null;
    if (
      !fullTranslation ||
      segment.segment_type !== 'list' ||
      listItemIndex === undefined || translatedSegment?.segment_uid === segment.uid
    ) {
      return fullTranslation;
    }
    return translatedListItemText(segment.markdown ?? segment.text, translatedSegment?.source_text ?? '', fullTranslation);
  }, [listItemIndex, segment.segment_type, segment.markdown, segment.text, translatedSegment?.source_text, translatedSegment?.translated_text]);
  const showTranslationMask =
    translationVisible && translationMode === 'replace' && shouldMaskInTranslationMode(segment);
  const showTranslationReplacement = showTranslationMask;
  const replacementStyle = useMemo(
    () =>
      buildReplacementTextStyle({
        segmentType: segment.segment_type,
        preferredFontSize: replacementFontSize,
      }),
    [segment.segment_type, replacementFontSize]
  );
  const listItemRegions = useMemo(
    () => parseListItemRegions(segment.mineru_metadata?.list_item_regions),
    [segment.mineru_metadata?.list_item_regions],
  );


  useEffect(() => {
    if (!active) {
      setHoveredListItemBbox(null);
    }
  }, [active]);

  const selectWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onToggleSegment(segment);
    }
  };
  const selectWithPointer = (event: MouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    onToggleSegment(segment);
  };

  return (
    <div
      className={cn(
        'absolute rounded-[2px] text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
        'pointer-events-none',
        flashed && 'segment-navigation-highlight z-[3]'
      )}
      data-segment-uid={segment.uid}
      data-source-segment-uid={sourceSegmentUid ?? segment.uid}
      id={isContinuation ? `segment-${regionId}` : `segment-${segment.uid}`}
      role={interactive ? 'button' : undefined}
      style={{
        left: `${x0 / 10}%`,
        top: `${y0 / 10}%`,
        width: `${Math.max(1, x1 - x0) / 10}%`,
        height: `${Math.max(1, y1 - y0) / 10}%`,
        border: flashed
          ? '3px solid var(--primary)'
          : showTranslationMask
            ? '1.5px solid transparent'
            : `1.5px solid ${visible ? color : 'transparent'}`,
        backgroundColor: showTranslationMask || !visible
          ? 'transparent'
          : active
            ? `${color}24`
            : hovered
              ? `${color}10`
              : showRegions
                ? `${color}20`
            : 'transparent'
      }}
      title={`${displayLabel} · 第 ${
        pageIdx + 1
      }${isContinuation ? ' · 续段推断区域' : ''}`}
      tabIndex={interactive ? 0 : undefined}
      onClick={interactive ? selectWithPointer : undefined}
      onKeyDown={selectWithKeyboard}
    >
      {showTranslationMask ? (
        <div
          className={cn(
            'absolute inset-0 z-[1] flex overflow-hidden bg-white text-foreground'
          )}
          data-pdf-translation-region={regionId}
        >
          {showTranslationReplacement ? (
            <FittedTranslation fontSize={Number(replacementStyle.fontSize)} missing={!translatedText}>
              <SourceSnapshotPreview
                allowScroll={false}
                flush
                markdown={translatedText || '缺少翻译'}
                segmentType={segment.segment_type}
                sourceEntryId={sourceEntryId}
                workspaceRoot={workspaceRoot}
              />
            </FittedTranslation>
          ) : null}
        </div>
      ) : null}

      {hoveredListItemBbox ? (
        <span
          className="pointer-events-none absolute z-[3] rounded-[2px] border-2 border-primary bg-primary/15 shadow-[0_0_0_2px_rgba(255,255,255,0.8)]"
          style={listItemHighlightStyle(regionBbox, hoveredListItemBbox)}
        />
      ) : null}

      {noteActionVisible && openedPanel !== 'segment' && onOpenNote && !interactionSuppressed ? (
        <button type="button" data-block-action="note"
          className="absolute top-0 z-[8] inline-flex h-6 items-center gap-1 whitespace-nowrap rounded border border-border bg-card px-1.5 text-[11px] text-primary shadow-sm"
          style={{ right: 'calc(100% + 6px)', transform: 'translateY(-100%)', pointerEvents: 'auto' }}
          aria-label={hasNote ? '打开块笔记' : '添加块笔记'} title={hasNote ? '打开这个块的笔记' : '为这个块添加笔记'}
          onPointerEnter={() => setNoteActionHeld(true)} onPointerLeave={() => setNoteActionHeld(false)}
          onFocus={() => setNoteActionHeld(true)} onBlur={() => setNoteActionHeld(false)}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); onOpenNote(segment); }}><StickyNote size={12}/><span>笔记</span></button>
      ) : null}
      {noteActionVisible && onOpenAnnotation && !interactionSuppressed ? (
        <div className="absolute top-0 z-[8] flex max-h-40 flex-col gap-1 overflow-y-auto" data-block-action="annotation"
          style={{ ...( (x0 + x1) / 2 <= 500 ? { right: 'calc(100% + 6px)' } : { left: 'calc(100% + 6px)' }), top: 4, pointerEvents: 'auto' }}
          onPointerEnter={() => setNoteActionHeld(true)} onPointerLeave={() => { setNoteActionHeld(false); setHoveredAnnotationButton(null); }}>
          {previewAnnotations.map((annotation, index) => openedPanel === 'annotation' && openedAnnotationId === annotation.annotation_id ? null : (
            <button key={annotation.annotation_id} type="button"
              className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded border border-border bg-card px-1.5 text-[11px] text-primary shadow-sm"
              aria-label={`打开批注 ${index + 1}`} title={annotation.text_selection?.text || segment.text}
              onPointerEnter={() => setHoveredAnnotationButton(annotation)} onPointerLeave={() => setHoveredAnnotationButton(null)}
              onFocus={() => { setNoteActionHeld(true); setHoveredAnnotationButton(annotation); }} onBlur={() => { setNoteActionHeld(false); setHoveredAnnotationButton(null); }}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => { event.stopPropagation(); setHoveredAnnotationButton(null); onOpenAnnotation(segment, annotation.annotation_id); }}>
              <MessageCircle size={12}/><span>批注 {index + 1}</span>
            </button>
          ))}
          {previewAnnotations.length === 0 && openedPanel !== 'annotation' && <button type="button" className="h-6 shrink-0 whitespace-nowrap rounded border border-border bg-card px-1.5 text-[11px] text-muted-foreground"
            aria-label="添加块批注" title="添加一条批注"
            onPointerDown={event => event.stopPropagation()}
            onClick={event => { event.stopPropagation(); onOpenAnnotation(segment); }}>＋批注</button>}
        </div>
      ) : null}
      {hoveredAnnotationButton && !interactionSuppressed ? (
        <div className="pointer-events-none absolute inset-0 z-[6]" aria-hidden="true" data-annotation-anchor-preview>
          {(hoveredAnnotationButton.text_selection?.rects.length ? hoveredAnnotationButton.text_selection.rects : [regionBbox]).map((rect, index) => (
            <span key={index} className="absolute rounded-sm bg-primary/10 ring-2 ring-primary/70" style={{
              left: `${(rect[0] - x0) / Math.max(1, x1 - x0) * 100}%`, top: `${(rect[1] - y0) / Math.max(1, y1 - y0) * 100}%`,
              width: `${(rect[2] - rect[0]) / Math.max(1, x1 - x0) * 100}%`, height: `${(rect[3] - rect[1]) / Math.max(1, y1 - y0) * 100}%`
            }}/>
          ))}
        </div>
      ) : null}

      {sourceBacklinkCount > 0 ? (
        <span
          className={cn(
            segmentIndicatorClassName('bottom-left', indicatorsExpanded),
            'bg-success text-white ring-success/20'
          )}
          title={`${sourceBacklinkCount} 个笔记引用`}
        >
          <Link2 size={11} aria-hidden="true" />
          {indicatorsExpanded ? <span className="pr-0.5">{sourceBacklinkCount}</span> : null}
        </span>
      ) : null}


      {!interactionSuppressed && active && previewPosition ? (
        <SegmentPreview
          actions={previewActions}
          isContinuation={isContinuation}
          listItemRegions={listItemRegions}
          pageIdx={pageIdx}
          position={previewPosition}
          notice={[previewNotice, translatedSegment?.error ? `本段翻译提示：${translatedSegment.error}` : null].filter(Boolean).join('；') || null}
          previewFontSize={previewFontSize}
          previewSize={previewSize}
          showOriginal={previewShowOriginal}
          showNote={previewShowNote}
          showAnnotation={previewShowAnnotation}
          showTranslation={previewShowTranslation}
          noteText={previewNote}
          annotations={previewAnnotations}
          relatedImagePath={relatedImagePath}
          relatedCaptionText={relatedCaptionText}
          segment={previewOriginalText === undefined ? segment : { ...segment, text: previewOriginalText, markdown: previewOriginalText }}
          translatedText={previewTranslatedText === undefined ? translatedText : previewTranslatedText}
          translationStatus={translationStatus}
          translationMode={translationMode}
          translationVisible={translationVisible}
          sourceEntryId={sourceEntryId}
          sourceLinkHint={sourceLinkHint}
          workspaceRoot={workspaceRoot}
          onListItemHover={setHoveredListItemBbox}
          onPointerEnter={onPreviewPointerEnter}
          onPointerLeave={onPreviewPointerLeave}
        />
      ) : null}
    </div>
  );
}


export const SegmentRegion = memo(
  SegmentRegionImpl,
  (previous, next) => {
    for (const key of Array.from(new Set([...Object.keys(previous), ...Object.keys(next)])) as Array<keyof typeof previous>) {
      if (key.startsWith('on')) {
        continue;
      }
      if (previous[key] !== next[key]) {
        return false;
      }
    }
    return true;
  },
);

function listItemHighlightStyle(
  region: readonly [number, number, number, number],
  item: ListItemRegion['bbox'],
): CSSProperties {
  const width = Math.max(1, region[2] - region[0]);
  const height = Math.max(1, region[3] - region[1]);
  return {
    left: `${((item[0] - region[0]) / width) * 100}%`,
    top: `${((item[1] - region[1]) / height) * 100}%`,
    width: `${((item[2] - item[0]) / width) * 100}%`,
    height: `${((item[3] - item[1]) / height) * 100}%`,
  };
}

type ReplacementTextStyleInput = {
  preferredFontSize?: number;
  segmentType: SourceSegment['segment_type'];
};

function segmentIndicatorClassName(
  corner: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right',
  expanded: boolean
) {
  const cornerClass = {
    'top-left': 'left-0 top-0',
    'top-right': 'right-0 top-0',
    'bottom-left': 'bottom-0 left-0',
    'bottom-right': 'bottom-0 right-0'
  }[corner];
  const expandedTransform = {
    'top-left': '-ml-2 -translate-x-full -translate-y-6',
    'top-right': 'ml-2 translate-x-full -translate-y-6',
    'bottom-left': '-ml-2 -translate-x-full translate-y-6',
    'bottom-right': 'ml-2 translate-x-full translate-y-6'
  }[corner];

  return cn(
    'pointer-events-none absolute z-[4] inline-flex items-center justify-center rounded-full border border-white text-[10px] font-semibold shadow-sm ring-1 transition-all duration-150 ease-out overflow-hidden',
    cornerClass,
    expanded
      ? `h-5 min-w-5 gap-1 px-1 opacity-100 ${expandedTransform}`
      : 'size-1.5 min-w-0 gap-0 px-0 opacity-75'
  );
}

function buildReplacementTextStyle({
  preferredFontSize,
  segmentType,
}: ReplacementTextStyleInput): CSSProperties {
  const isHeading = segmentType === 'heading';
  // Keep peer paragraphs at the same reading size. Overflow is scrollable;
  // fitting each block by shrinking its text made adjacent paragraphs inconsistent.
  const fontSize = preferredFontSize ? preferredFontSize * (isHeading ? 1.35 : 1) : isHeading ? 18 : 12;
  return {
    fontSize,
    fontWeight: isHeading ? 700 : 400,
    lineHeight: `${replacementLineHeight(fontSize, isHeading)}px`
  };
}

function replacementLineHeight(fontSize: number, isHeading: boolean) {
  return Math.max(fontSize + 2, Math.ceil(fontSize * (isHeading ? 1.15 : 1.35)));
}

function plainTextForMeasurement(text: string) {
  const normalized = text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

  if (/<[a-z][\s\S]*>/i.test(normalized) && typeof DOMParser !== 'undefined') {
    try {
      const document = new DOMParser().parseFromString(normalized, 'text/html');
      return (document.body.textContent ?? normalized).trim() || ' ';
    } catch {
      return normalized.replace(/<[^>]+>/g, ' ').trim() || ' ';
    }
  }

  return (
    normalized
      .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
      .replace(/[`*_#>|~-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || ' '
  );
}

function shouldMaskInTranslationMode(segment: SourceSegment) {
  return !preservesOriginalContent(segment.segment_type);
}

function SegmentPreview({
  actions,
  position,
  notice,
  isContinuation,
  listItemRegions,
  pageIdx,
  previewFontSize,
  previewSize,
  relatedImagePath,
  relatedCaptionText,
  segment,
  showOriginal,
  showNote,
  showAnnotation,
  showTranslation,
  noteText,
  annotations,
  translatedText,
  translationStatus,
  translationMode,
  translationVisible,
  sourceEntryId,
  sourceLinkHint,
  workspaceRoot,
  onListItemHover,
  onPointerEnter,
  onPointerLeave
}: {
  position: { x: number; segmentRight?: number; segmentTop: number; segmentBottom: number };
  notice?: string | null;
  actions?: ReactNode;
  isContinuation: boolean;
  listItemRegions: ListItemRegion[];
  pageIdx: number;
  previewFontSize: PdfHoverPreviewFontSize;
  previewSize: PdfHoverPreviewSize;
  relatedImagePath?: string | null;
  relatedCaptionText?: string | null;
  segment: SourceSegment;
  showOriginal: boolean;
  showNote: boolean;
  showAnnotation: boolean;
  showTranslation: boolean;
  noteText: string | null;
  annotations: Annotation[];
  translatedText: string | null;
  translationStatus: TranslationStatus | null;
  translationMode: 'replace' | 'hover';
  translationVisible: boolean;
  sourceEntryId: string;
  sourceLinkHint?: string;
  workspaceRoot: string | null;
  onListItemHover: (bbox: ListItemRegion['bbox'] | null) => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}) {
  const visible = useReaderPreviewVisible(segment.uid);
  if (!visible || typeof document === 'undefined') {
    return null;
  }

  const originalText = segment.markdown ?? segment.text;
  const captionText = relatedCaptionText?.trim() || null;
  const isScrollableList = segment.segment_type === 'list';
  const showTranslationPreview =
    showTranslation && translationVisible && Boolean(translatedText);
  const showNotePreview = showNote && Boolean(noteText?.trim());
  const showAnnotationPreview = showAnnotation && annotations.length > 0;
  const translationHint = getTranslationHint({
    showTranslation,
    translatedText,
    translationStatus
  });
  if (
    !showOriginal &&
    !showTranslationPreview &&
    !translationHint &&
    !showNotePreview &&
    !showAnnotationPreview
  ) {
    return null;
  }

  const layoutText = [
    notice,
    showOriginal ? originalText : null,
    showOriginal ? captionText : null,
    showTranslationPreview ? translatedText : null,
    showNotePreview ? noteText : null,
    showAnnotationPreview ? annotations.map((annotation) =>
      `${annotation.text_selection?.text?.trim() || segment.text.trim()}\n${annotation.content}`
    ).join('\n') : null
  ]
    .filter(Boolean)
    .join('\n\n');
  const previewLayout = buildPreviewLayout({
    fontSize: previewFontSize,
    hasFooter: Boolean(
      sourceLinkHint || (translationVisible && translationMode === 'replace' && translatedText)
    ),
    position,
    preferScrollable: segment.segment_type === 'list',
    size: previewSize,
    text: layoutText
  });

  return (
    <PointerPreview
      anchor={{ x: position.x, right: position.segmentRight, top: position.segmentTop, bottom: position.segmentBottom }}
      width={previewLayout.width}
      maxHeight={previewLayout.maxHeight}
      interactive
      className="pdf-segment-preview font-sans"
      role="region"
      aria-label="片段悬停预览"
      tabIndex={0}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      onKeyDown={event => { if (event.key !== 'Escape') event.stopPropagation(); }}
    >
      {actions ? <div className="px-2 pb-2">{actions}</div> : null}
      {notice ? <p role="status" className="px-2 pt-2 text-xs leading-4 text-muted-foreground">{notice}</p> : null}
      <div className="mb-1 flex items-center gap-2 px-2 pt-2">
        <Badge variant="secondary">
          {segmentDisplayLabel(segment)}
        </Badge>
        <span className="font-semibold">第 {pageIdx + 1} 页</span>
        {isContinuation ? (
          <span className="text-[11px] text-muted-foreground">续段推断</span>
        ) : null}
      </div>

      <div className="block min-w-0 overflow-visible px-2 pb-2 text-muted-foreground">
        <div className="space-y-3" style={previewLayout.contentStyle}>
          {showOriginal ? (
            <div>
              <div className="mb-1 text-[11px] font-semibold text-muted-foreground">解析后原文</div>
              {isScrollableList ? (
                <ListHoverPreview
                  regions={listItemRegions}
                  text={originalText}
                  onItemHover={onListItemHover}
                />
              ) : (
                <SourceSnapshotPreview
                  allowScroll={false}
                  compact
                  markdown={originalText}
                  relatedImagePath={relatedImagePath}
                  segmentType={segment.segment_type}
                  sourceEntryId={sourceEntryId}
                  workspaceRoot={workspaceRoot}
                />
              )}
            </div>
          ) : null}
          {showOriginal && captionText ? (
            <div className="border-t pt-2">
              <div className="mb-1 text-[11px] font-semibold text-muted-foreground">题注</div>
              <SourceSnapshotPreview
                allowScroll={false}
                compact
                markdown={captionText}
                segmentType="paragraph"
                sourceEntryId={sourceEntryId}
                workspaceRoot={workspaceRoot}
              />
            </div>
          ) : null}
          {showTranslationPreview && translatedText ? (
            <div className={showOriginal ? 'border-t pt-2' : ''}>
              <div className="mb-1 text-[11px] font-semibold text-muted-foreground">译文</div>
              <SourceSnapshotPreview
                allowScroll={false}
                compact
                markdown={translatedText}
                segmentType={segment.segment_type}
                sourceEntryId={sourceEntryId}
                workspaceRoot={workspaceRoot}
              />
            </div>
          ) : null}
          {showNotePreview && noteText ? (
            <div className={(showOriginal || showTranslationPreview) ? 'border-t pt-2' : ''}>
              <div className="mb-1 text-[11px] font-semibold text-muted-foreground">片段笔记</div>
              <SourceSnapshotPreview
                allowScroll={false}
                compact
                markdown={noteText}
                segmentType="paragraph"
                sourceEntryId={sourceEntryId}
                workspaceRoot={workspaceRoot}
              />
            </div>
          ) : null}
          {showAnnotationPreview ? (
            <div className={(showOriginal || showTranslationPreview || showNotePreview) ? 'border-t pt-2' : ''}>
              <div className="mb-1 text-[11px] font-semibold text-muted-foreground">批注</div>
              <div className="grid gap-1.5">
                {annotations.map((annotation) => (
                  <div {...annotationPaperProps(annotation)} className="rounded-sm border bg-background/70 px-2 py-1.5 text-[inherit] leading-[inherit]" key={annotation.annotation_id}>
                    <div className="mb-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Badge variant="outline">{annotation.kind}</Badge>
                      <span>重要性 {annotation.importance}</span>
                    </div>
                    <div className="mb-0.5 text-[11px] font-semibold text-muted-foreground">批注原文</div>
                    <p className="mb-1 whitespace-pre-wrap break-words text-foreground">{annotation.text_selection?.text?.trim() || segment.text.trim()}</p>
                    {annotation.content.trim() ? <div className="border-t pt-1 text-[11px] font-semibold text-muted-foreground">批注内容</div> : null}
                    <p className="whitespace-pre-wrap break-words text-foreground">{annotation.content}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          {translationHint ? (
            <div className={showOriginal ? 'border-t pt-2' : ''}>
              <div className="mb-1 text-[11px] font-semibold text-muted-foreground">译文</div>
              <p className="text-[inherit] leading-[inherit] text-muted-foreground">{translationHint}</p>
            </div>
          ) : null}
        </div>
      </div>

      {translationVisible && translationMode === 'replace' && translatedText ? (
        <div className="block border-t bg-muted/40 px-2 py-1.5 text-[11px] leading-4 text-muted-foreground">
          当前覆盖显示译文，悬停预览保留解析后原文。
        </div>
      ) : null}

      {sourceLinkHint ? (
        <div className="block border-t bg-muted/40 px-2 py-1.5 text-[11px] leading-4 text-muted-foreground">
          {sourceLinkHint}
        </div>
      ) : null}
    </PointerPreview>
  );
}

function getTranslationHint({
  showTranslation,
  translatedText,
  translationStatus
}: {
  showTranslation: boolean;
  translatedText: string | null;
  translationStatus: TranslationStatus | null;
}) {
  if (!showTranslation || translatedText) {
    return null;
  }

  if (!translationStatus || translationStatus === 'idle') {
    return '尚未生成译文。请先在工具栏启动全文翻译。';
  }

  if (translationStatus === 'running') {
    return '译文仍在生成中，当前片段尚未完成翻译。';
  }

  if (translationStatus === 'partial' || translationStatus === 'failed') {
    return '当前片段没有可用译文。请继续或重试翻译任务。';
  }

  return '当前片段暂无译文。';
}

type PreviewLayoutInput = {
  fontSize?: PdfHoverPreviewFontSize;
  hasFooter: boolean;
  position: { x: number; segmentRight?: number; segmentTop: number; segmentBottom: number };
  preferScrollable: boolean;
  size?: PdfHoverPreviewSize;
  text: string;
};

type PreviewLayout = {
  contentStyle: CSSProperties;
  maxHeight: number;
  left: number;
  top: number;
  width: number;
};

export function buildPreviewLayout({
  fontSize = 100,
  hasFooter,
  position,
  preferScrollable,
  size = 100,
  text
}: PreviewLayoutInput): PreviewLayout {
  const viewportWidth = typeof window === 'undefined' ? 1024 : window.innerWidth;
  const viewportHeight = typeof window === 'undefined' ? 768 : window.innerHeight;
  const maxWidth = Math.max(0, viewportWidth - PREVIEW_MARGIN * 2);
  const availableHeight = Math.max(0, viewportHeight - PREVIEW_MARGIN * 2);
  const maxHeight = availableHeight * previewCardHeightScale(size);
  const cardScale = previewCardWidthScale(size);
  const typography = pdfPreviewTextMetrics(fontSize);

  const candidates = (preferScrollable
    ? [{ columns: 1, width: 480 }]
    : [
    { columns: 1, width: 500 },
    { columns: 1, width: 640 }
  ])
    .map((candidate) => ({
      ...candidate,
      ...typography,
      width: Math.min(candidate.width * cardScale, maxWidth)
    }))
    .map((candidate) => ({
      ...candidate,
      columns: Math.min(candidate.columns, maxColumnsForWidth(candidate.width))
    }))
    .filter((candidate, index, list) => {
      const previous = list[index - 1];
      return (
        !previous ||
        previous.width !== candidate.width ||
        previous.columns !== candidate.columns ||
        previous.fontSize !== candidate.fontSize
      );
    });

  const lineUnits = measurePreviewLineUnits(text);
  const measuredCandidates = candidates.map((candidate) => {
    const contentWidth = Math.max(
      180,
      candidate.width - 16 - Math.max(0, candidate.columns - 1) * PREVIEW_COLUMN_GAP
    );
    const columnWidth = Math.max(160, contentWidth / candidate.columns);
    const textHeight = estimateTextHeight(
      lineUnits,
      columnWidth,
      candidate.fontSize,
      candidate.lineHeight
    );
    const chromeHeight = 52 + (hasFooter ? 30 : 0);
    const estimatedHeight = Math.ceil(textHeight / candidate.columns) + chromeHeight;

    return {
      ...candidate,
      estimatedHeight
    };
  });

  const selected =
    measuredCandidates.find((candidate) => candidate.estimatedHeight <= maxHeight) ??
    measuredCandidates[measuredCandidates.length - 1];

  const safeHeight = Math.min(selected.estimatedHeight, maxHeight);
  const { left, top } = placePointerPreview(
    { x: position.x, right: position.segmentRight, top: position.segmentTop, bottom: position.segmentBottom },
    { width: selected.width, height: safeHeight },
    { width: viewportWidth, height: viewportHeight },
  );

  return {
    contentStyle: {
      columnCount: preferScrollable ? undefined : selected.columns,
      columnFill: preferScrollable ? undefined : 'balance',
      columnGap: preferScrollable ? undefined : PREVIEW_COLUMN_GAP,
      fontSize: selected.fontSize,
      lineHeight: `${selected.lineHeight}px`,
    },
    maxHeight,
    left,
    top,
    width: selected.width
  };
}

function previewCardWidthScale(size: PdfHoverPreviewSize) {
  return normalizePdfPreviewSize(size) / 100;
}

function previewCardHeightScale(size: PdfHoverPreviewSize) {
  const percent = normalizePdfPreviewSize(size);
  // Interpolate through the old compact/standard/large heights, bounded by the viewport.
  return Math.min(1, 0.78 + (percent - 100) * (percent < 100 ? 0.16 / 18 : 0.16 / 20));
}

function estimateTextHeight(
  lineUnits: number[],
  width: number,
  fontSize: number,
  lineHeight: number
) {
  const unitsPerLine = Math.max(12, width / fontSize);
  const lineCount = lineUnits.reduce(
    (total, units) => total + Math.max(1, Math.ceil(units / unitsPerLine)),
    0
  );
  return Math.max(lineHeight, lineCount * lineHeight);
}

function measurePreviewLineUnits(text: string) {
  return text.split(/\r?\n/).map((line) => {
    let units = 0;
    for (const character of line) units += previewCharacterWidth(character);
    return units;
  });
}

function previewCharacterWidth(character: string) {
  if (/\s/.test(character)) return 0.35;
  if (character.charCodeAt(0) > 0xff) return 1;
  if (/[A-Z0-9]/.test(character)) return 0.68;
  if (/\p{P}/u.test(character)) return 0.4;
  return 0.55;
}

function hasTableLikeContent(text: string) {
  return /<\/?table[\s>]/i.test(text) || /&lt;\/?table(?:\s|&gt;)/i.test(text) || /^\s*\|.+\|\s*$/m.test(text);
}

function maxColumnsForWidth(width: number) {
  return Math.max(1, Math.floor((width + PREVIEW_COLUMN_GAP) / (210 + PREVIEW_COLUMN_GAP)));
}

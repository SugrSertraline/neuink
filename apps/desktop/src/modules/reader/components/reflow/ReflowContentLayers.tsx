import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ImageOff, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SourceSnapshotImage } from '@/shared/components/SourceSnapshotImage';
import { resolveSourceSnapshotAssetUrl } from '@/shared/components/sourceSnapshotAssets';
import type { SourceSegment } from '@/shared/types/domain';
import type { ReflowContentPreference } from '@/shared/lib/reflowContentPreferences';
import type { ReflowVisualSize } from '@/shared/lib/readerPreferences';
import { visualComponentKey } from './buildReflowBlocks';
import { useReaderPins } from '../pins/ReaderPinsContext';
import { PaperTextPreview } from '../navigation/PaperReferences';
import { renderPdfVisualDetail } from '../pdf-reader/renderPdfVisualDetail';
import { readCachedPdfSegmentSnapshot } from './pdfSourceSnapshot';

/** One segment owns three independent layers. Parsed/translated text can retain its existing reader renderer. */
export function ReflowContentLayers({ segment, content, relatedImagePath, entryId, workspaceRoot, pdfDocument, pdfError,
  onRequirePdfDocument, onRetryPdf, translatedText, size, imageDetailEnabled, parsedContent, translationContent, pairedContent, parsedIsDerived = false, translationEmptyMessage, translationMissingAction, translationLabel }: {
  segment: SourceSegment; content: ReflowContentPreference; relatedImagePath: string | null; entryId: string;
  workspaceRoot: string | null; pdfDocument: PDFDocumentProxy | null; pdfError?: string | null;
  onRequirePdfDocument: () => void; onRetryPdf?: () => void; translatedText?: string | null;
  size: ReflowVisualSize; imageDetailEnabled: boolean;
  parsedIsDerived?: boolean;
  parsedContent?: ReactNode; translationContent?: ReactNode; pairedContent?: ReactNode; translationEmptyMessage?: string; translationMissingAction?: ReactNode; translationLabel?: string;
}) {
  const pins = useReaderPins();
  // Keep captions and the original location. Only lift the image after its pin has loaded.
  const lifted = pins?.isWrappedImage(segment.uid);
  if (lifted && !content.parsed && !content.translation) return null;
  const parsed = content.parsed ? parsedReflowMarkdown(segment) : '';
  const multiple = [content.image && !lifted, content.parsed, content.translation].filter(Boolean).length > 1;
  const textParagraph = segment.segment_type === 'paragraph';
  const preview = (text: string) => <PaperTextPreview allowScroll={false} imageDetailEnabled={imageDetailEnabled} markdown={text} segmentType={segment.segment_type}
    sourceEntryId={entryId} workspaceRoot={workspaceRoot} showMermaidDiagrams />;
  return <div className="grid min-w-0 gap-3">
    {content.image && !lifted ? <section className="min-w-0" aria-label="片段原图">
      {multiple ? <LayerLabel>原图</LayerLabel> : null}
      <ReflowOriginalVisual key={`${entryId}:${segment.uid}:${segment.page_idx}:${segment.bbox?.join(',')}:${relatedImagePath ?? segment.asset_path}`} segment={segment} relatedImagePath={relatedImagePath}
        entryId={entryId} workspaceRoot={workspaceRoot} pdfDocument={pdfDocument} pdfError={pdfError}
        onRequirePdfDocument={onRequirePdfDocument} onRetryPdf={onRetryPdf} size={size} imageDetailEnabled={imageDetailEnabled} />
    </section> : null}
    {pairedContent && (content.parsed || content.translation) ? <section aria-label={content.parsed && content.translation ? '片段解析与翻译' : content.parsed ? '片段解析后内容' : '片段翻译'}>
      {multiple && segment.segment_type !== 'heading' ? <LayerLabel>{content.parsed ? (textParagraph ? '源语言与中文译文' : '解析后内容与翻译') : (textParagraph ? translationLabel ?? '中文译文' : '翻译')}</LayerLabel> : null}
      {pairedContent}
    </section> : <>
    {content.parsed ? <section data-reflow-original="" aria-label="片段解析后内容">
      {multiple ? <LayerLabel>{textParagraph ? '源语言' : '解析后内容'}</LayerLabel> : null}
      {parsed && !resolveSourceSnapshotAssetUrl(parsed, workspaceRoot, entryId)
        ? <div data-reading-selection-origin={parsedIsDerived ? 'derived' : 'source'}>{parsedContent ?? preview(parsed)}</div>
        : <Unavailable>此片段没有独立的解析内容。</Unavailable>}
    </section> : null}
    {content.translation ? <section aria-label="片段翻译" data-reading-selection-origin="derived">
      {multiple ? <LayerLabel>{textParagraph ? translationLabel ?? '中文译文' : '翻译'}</LayerLabel> : null}
      {translatedText?.trim() ? translationContent ?? preview(translatedText) : <Unavailable>{translationEmptyMessage ?? '暂无翻译，可通过翻译任务生成。'} {translationMissingAction}</Unavailable>}
    </section> : null}
    </>}
    {!content.image && !content.parsed && !content.translation ? <Unavailable>内容已关闭，右键可调整此片段显示。</Unavailable> : null}
  </div>;
}

export function parsedReflowMarkdown(segment: SourceSegment) {
  const stripImages = (markdown: string) => markdown.replace(/!\[[^\]]*\]\([^)]+\)/g, '').trim();
  const parsed = stripImages(segment.markdown ?? segment.text);
  return !parsed && segment.segment_type === 'heading' ? stripImages(segment.text) : parsed;
}

function LayerLabel({ children }: { children: React.ReactNode }) {
  return <div data-reflow-layer-label className="mb-1 text-xs font-medium text-muted-foreground">{children}</div>;
}
function Unavailable({ children }: { children: React.ReactNode }) {
  return <p role="status" className="py-2 text-xs text-muted-foreground">{children}</p>;
}

export function ReflowOriginalVisual({ segment, relatedImagePath, entryId, workspaceRoot, pdfDocument, pdfError, onRequirePdfDocument,
  onRetryPdf, size, imageDetailEnabled }: {
  segment: SourceSegment; relatedImagePath: string | null; entryId: string; workspaceRoot: string | null;
  pdfDocument: PDFDocumentProxy | null; pdfError?: string | null; onRequirePdfDocument: () => void;
  onRetryPdf?: () => void; size: ReflowVisualSize; imageDetailEnabled: boolean;
}) {
  const kind = visualComponentKey(segment);
  const fit = kind === 'table' ? 'table' : kind ? 'figure' : undefined;
  const markdown = segment.markdown ?? segment.text;
  const asset = resolveSourceSnapshotAssetUrl(relatedImagePath ?? segment.asset_path ?? '', workspaceRoot, entryId)
    ?? resolveSourceSnapshotAssetUrl(markdown.match(/!\[[^\]]*\]\(([^)]+)\)/)?.[1] ?? markdown, workspaceRoot, entryId);
  const [assetFailed, setAssetFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<{ document: PDFDocumentProxy; url: string | null } | null>(null);
  const needsPdf = !asset || assetFailed;
  // Keep the small cached crop in the reading flow. Rasterize the detail only on demand.
  const loadDetail = useMemo(() => pdfDocument
    ? (signal: AbortSignal) => renderPdfVisualDetail(pdfDocument, segment, signal)
    : undefined, [pdfDocument, segment]);
  useEffect(() => {
    if (!needsPdf || !segment.bbox) return;
    if (!pdfDocument) { if (!pdfError) onRequirePdfDocument(); return; }
    let active = true;
    void readCachedPdfSegmentSnapshot(pdfDocument, segment).then(url => {
      if (active) setSnapshot({ document: pdfDocument, url });
    }).catch(() => { if (active) setSnapshot({ document: pdfDocument, url: null }); });
    return () => { active = false; };
  }, [needsPdf, pdfDocument, pdfError, segment, onRequirePdfDocument, attempt]);
  if (asset && !assetFailed) return <SourceSnapshotImage reflowFit={fit} figureId={segment.uid} alt="片段原图" src={asset} size={size} detailEnabled={imageDetailEnabled} onError={() => setAssetFailed(true)} />;
  const current = snapshot?.document === pdfDocument ? snapshot : null;
  if (current?.url) return <SourceSnapshotImage reflowFit={fit} figureId={segment.uid} alt="PDF 原文截图" src={current.url} size={size}
    detailEnabled={imageDetailEnabled} loadDetail={loadDetail}
    onError={() => setSnapshot({ document: current.document, url: null })} />;
  if (!segment.bbox || pdfError || current) {
    const retryPdf = segment.bbox && pdfError ? onRetryPdf : undefined;
    return <div role="status" className="flex min-h-6 items-center justify-center gap-1.5 text-xs text-muted-foreground">
      <ImageOff className="size-3.5" aria-hidden />原图暂不可用
      {(assetFailed || current || retryPdf) && <Button size="icon-xs" variant="ghost" title="重试原图" aria-label="重试原图"
        onClick={event => {
          event.stopPropagation();
          setAssetFailed(false);
          setSnapshot(null);
          setAttempt(value => value + 1);
          retryPdf?.();
        }}><RotateCw aria-hidden /></Button>}
    </div>;
  }
  return <Unavailable>正在载入原文截图…</Unavailable>;
}

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Image } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fitImageFrame } from '@/shared/components/useImageViewport';
import { ImageGalleryContext, type ComparisonFrame, type GalleryItem } from '@/shared/components/ImageViewerTools';
import { resolveSourceSnapshotAssetUrl } from '@/shared/components/sourceSnapshotAssets';
import type { SourceSegment } from '@/shared/types/domain';
import { usePdfVisualSource } from '../pdf-reader/PdfVisualDetail';
import { isVisualSegment } from '../pdf-reader/usePdfVisualDetail';
import { segmentTypeLabel } from '../pdf-reader/readerUtils';
import { readCachedPdfSegmentSnapshot } from '../reflow/pdfSourceSnapshot';

type Source = {
  pdfDocument: PDFDocumentProxy | null; workspaceRoot: string | null; entryId: string;
  onRequirePdfDocument?: () => void; pdfError?: string | null; onRetryPdf?: () => void;
};
export function comparisonLabels(figures: SourceSegment[]) {
  const labels = new Map<string, string>();
  const pages = new Map<string, SourceSegment[]>();
  for (const segment of figures) {
    const heading = '第 ' + (segment.page_idx + 1) + ' 页 · ' + segmentTypeLabel(segment.segment_type);
    if (!pages.has(heading)) pages.set(heading, []);
    pages.get(heading)!.push(segment);
  }
  for (const [heading, items] of pages) items.forEach(({ uid }, index) =>
    labels.set(uid, items.length === 1 ? heading : heading + '（本页第 ' + (index + 1) + ' 个）'));
  return labels;
}

function FigureThumbnail({ segment, source }: { segment: SourceSegment; source: Source }) {
  const host = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  const [crop, setCrop] = useState<string | null>(null);
  const asset = !failed && segment.asset_path && resolveSourceSnapshotAssetUrl(segment.asset_path, source.workspaceRoot, source.entryId);
  useEffect(() => {
    if (!host.current || typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || asset || !source.pdfDocument) return;
    let active = true;
    void readCachedPdfSegmentSnapshot(source.pdfDocument, segment).then(url => { if (active) setCrop(url); });
    return () => { active = false; };
  }, [visible, asset, segment, source.pdfDocument]);
  const url = asset || crop;
  return <span ref={host} aria-hidden className="grid h-12 w-20 shrink-0 place-items-center overflow-hidden rounded border bg-muted">
    {visible && url ? <img alt="" src={url} draggable={false} className="size-full min-h-0 object-contain"
      onError={() => asset ? setFailed(true) : setCrop(null)} /> : <Image className="text-muted-foreground" />}
  </span>;
}

function CompanionImage({ segment, source, style }: { segment: SourceSegment; source: Source; style: ComparisonFrame }) {
  const image = usePdfVisualSource(segment, source.pdfDocument, source.workspaceRoot, source.entryId);
  const [loaded, setLoaded] = useState<{ src: string; ratio: number }>();
  const bounds = fitImageFrame(style, loaded?.src === image.src ? loaded?.ratio : undefined);
  const [failed, setFailed] = useState<string | null>(null);
  const needsPdf = !source.pdfDocument && !image.src;
  useEffect(() => {
    if (needsPdf && !source.pdfError && segment.bbox) source.onRequirePdfDocument?.();
  }, [needsPdf, source.pdfError, source.onRequirePdfDocument, segment.bbox]);
  const error = image.loadError || (failed && failed === image.src) ||
    (needsPdf && (source.pdfError || !segment.bbox || !source.onRequirePdfDocument));
  return <>
    {image.src && !error && <img draggable={false} decoding="async" src={image.src} alt="图表 B"
      onLoad={({ currentTarget }) => setLoaded({ src: image.src!, ratio: currentTarget.naturalWidth / currentTarget.naturalHeight })}
      onError={() => { setFailed(image.src); image.onImageError(); }}
      className="absolute left-1/2 top-1/2 max-w-none cursor-grab select-none object-contain active:cursor-grabbing" style={{ ...style, ...bounds }} />}
    {(error || !image.src || loaded?.src !== image.src) && <div role="status" className="absolute top-1/2 left-1/2 grid -translate-x-1/2 -translate-y-1/2 gap-2 rounded-lg bg-popover px-3 py-2 text-center text-xs text-popover-foreground shadow-sm">
      {error ? <>配图暂时不可用<Button size="xs" variant="outline" onClick={() => {
        setFailed(null); setLoaded(undefined); image.onRetry();
        if (needsPdf) source.onRetryPdf?.();
      }}>重新加载</Button></> : '正在加载配图…'}
    </div>}
  </>;
}

/** Only visible picker rows request thumbnails. The second full image loads after selection. */
export function ReaderFigureGallery({ children, figures, onLocate, pdfDocument, workspaceRoot, entryId,
  onRequirePdfDocument, pdfError, onRetryPdf }: Source & {
  children: ReactNode; figures?: SourceSegment[]; onLocate: (segment: SourceSegment) => boolean;
}) {
  const segments = useMemo(() => [...new Map(figures?.filter(isVisualSegment).map(item => [item.uid, item])).values()], [figures]);
  const labels = useMemo(() => comparisonLabels(segments), [segments]);
  const locate = useRef(onLocate);
  locate.current = onLocate;
  const items = useMemo<GalleryItem[]>(() => {
    if (segments.length < 2) return [];
    const source = { pdfDocument, workspaceRoot, entryId, onRequirePdfDocument, pdfError, onRetryPdf };
    return segments.map(segment => ({
      id: segment.uid, label: labels.get(segment.uid)!,
      caption: segment.text.trim().replace(/\s+/g, ' ').slice(0, 120),
      preview: () => <FigureThumbnail source={source} segment={segment} />,
      detail: style => <CompanionImage source={source} segment={segment} style={style} />,
      locate: () => locate.current(segment)
    }));
  }, [segments, labels, pdfDocument, workspaceRoot, entryId, onRequirePdfDocument, pdfError, onRetryPdf]);
  return <ImageGalleryContext.Provider value={items}>{children}</ImageGalleryContext.Provider>;
}

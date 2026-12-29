import { useEffect, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ExperimentChart } from '../experiment/ExperimentChart';
import { Dialog } from '@/components/ui/dialog';
import { SourceSnapshotImageDetail } from '@/shared/components/SourceSnapshotImageDetail';
import { resolveSourceSnapshotAssetUrl } from '@/shared/components/sourceSnapshotAssets';
import type { SourceSegment } from '@/shared/types/domain';
import { renderPdfVisualDetail } from './renderPdfVisualDetail';

export function usePdfVisualSource(segment: SourceSegment, pdfDocument: PDFDocumentProxy | null, workspaceRoot: string | null, entryId: string) {
  const asset = segment.asset_path ? resolveSourceSnapshotAssetUrl(segment.asset_path, workspaceRoot, entryId) : null;
  const [assetFailed, setAssetFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const useAsset = (segment.segment_type === 'figure' || !pdfDocument) && Boolean(asset) && !assetFailed;
  const [snapshot, setSnapshot] = useState<{ src: string | null; error: boolean }>({ src: null, error: false });
  useEffect(() => {
    if (useAsset || !pdfDocument) return;
    const controller = new AbortController();
    setSnapshot({ src: null, error: false });
    void renderPdfVisualDetail(pdfDocument, segment, controller.signal).then(src => {
      if (!controller.signal.aborted) setSnapshot({ src, error: false });
    }).catch(() => {
      if (!controller.signal.aborted) setSnapshot({ src: assetFailed ? null : asset, error: !asset || assetFailed });
    });
    return () => controller.abort();
  }, [pdfDocument, segment, useAsset, asset, assetFailed, attempt]);
  return { src: useAsset ? asset : pdfDocument ? snapshot.src : null, loadError: !useAsset && Boolean(pdfDocument && snapshot.error),
    onImageError: () => { if (asset && !assetFailed) setAssetFailed(true); },
    onRetry: () => { setAssetFailed(false); setAttempt(value => value + 1); } };
}

export function PdfVisualDetail({ segment, pdfDocument, workspaceRoot, entryId, onClose, onRestoreFocus }: {
  segment: SourceSegment; pdfDocument: PDFDocumentProxy; workspaceRoot: string | null; entryId: string;
  onClose: () => void; onRestoreFocus: () => void;
}) {
  const source = usePdfVisualSource(segment, pdfDocument, workspaceRoot, entryId);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <SourceSnapshotImageDetail title={segment.segment_type === 'table' ? '表格详情' : '图片详情'}
      alt={`第 ${segment.page_idx + 1} 页 · ${segment.segment_type === 'table' ? '表格' : '图片'}`}
      {...source} figureId={segment.uid} supplement={<ExperimentChart segment={segment} compact />}
      onClose={onClose} onCloseAutoFocus={onRestoreFocus} />
  </Dialog>;
}

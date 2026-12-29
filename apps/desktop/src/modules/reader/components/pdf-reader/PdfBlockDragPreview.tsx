import type { ExperimentMetric } from '../experiment/experimentData';
import { ExperimentDrop } from '../experiment/ExperimentDrop';
import { PointerPreview } from '@/components/ui/pointer-preview';
import type { PdfBlockDragItem } from '@/shared/lib/pdfBlockDrag';

export function PdfBlockDragPreview({ item, preview, metrics, canChat = true, showSource = true }: {
  item: PdfBlockDragItem | null;
  showSource?: boolean;
  metrics?: ExperimentMetric[];
  canChat?: boolean;
  preview: { item: PdfBlockDragItem; x: number; y: number } | null;
}) {
  if (!item) return null;
  const [left, top, right, bottom] = item.bbox;
  return <>
    {showSource && <div aria-hidden="true" data-pdf-block-drag-highlight="true"
      className="pointer-events-none absolute z-[5] rounded-sm bg-primary/15"
      style={{ left: `${left / 10}%`, top: `${top / 10}%`, width: `${(right - left) / 10}%`, height: `${(bottom - top) / 10}%` }} />}
    {preview && metrics?.length ? <ExperimentDrop item={item} metrics={metrics} /> : null}
    {preview && metrics?.length ? <PointerPreview anchor={{ x: preview.x, top: preview.y, bottom: preview.y }} width={184}>
      <div className="p-2 text-xs"><strong>实验表格 · 第 {item.segment.page_idx + 1} 页</strong>
        <p className="mt-1 text-muted-foreground">{canChat ? '拖到右侧制图或附到聊天' : '拖到右侧生成图表'} · Esc 取消</p>
      </div>
    </PointerPreview> : preview ? <PointerPreview anchor={{ x: preview.x, top: preview.y, bottom: preview.y }} width={260}>
      <div className="p-2"><div className="text-xs font-medium">拖入聊天框 · 第 {item.segment.page_idx + 1} 页</div>
        <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{item.segment.text || item.segment.markdown}</p>
        <div className="mt-1 text-xs text-muted-foreground">Esc 取消</div></div>
    </PointerPreview> : null}
  </>;
}

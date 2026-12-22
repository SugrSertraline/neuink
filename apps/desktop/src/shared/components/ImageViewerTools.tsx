import { createContext, useState, type PointerEvent, type ReactNode } from 'react';
import { ChevronUp, Columns2, GalleryHorizontalEnd, GripVertical, Image, Layers, LocateFixed, Maximize, Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { useImageViewport } from './useImageViewport';
import type { useImageGuides } from './useImageGuides';

export type ComparisonFrame = { width: number; height: number; transform: string };
export type GalleryItem = {
  id: string;
  label: string;
  caption: string;
  preview: () => ReactNode;
  detail: (style: ComparisonFrame) => ReactNode;
  locate: () => boolean;
};
export const ImageGalleryContext = createContext<GalleryItem[]>([]);

function ChooseFigure({ options, second, choose }: {
  options: GalleryItem[]; second?: GalleryItem; choose: (item: GalleryItem) => void;
}) {
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <Button size="sm" variant="ghost" title="从当前论文选择另一张图表">
        <GalleryHorizontalEnd aria-hidden />{second ? '更换配图' : '选择配图'}<ChevronUp aria-hidden className="size-3" />
      </Button>
    </PopoverTrigger>
    <PopoverContent side="top" align="end" viewportAligned collisionPadding={8} aria-label="当前论文的其他配图"
      className="w-80 max-w-[var(--radix-popover-content-available-width)] max-h-[min(24rem,var(--radix-popover-content-available-height))] gap-1 p-1.5"
      onWheel={e => e.stopPropagation()}>
      <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs font-medium">
        <span>选择配图并排查看</span><span className="tabular-nums text-muted-foreground">共 {options.length} 张</span>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        {open && options.map(item => <Button key={item.id} size="sm"
          variant={item.id === second?.id ? 'secondary' : 'ghost'} aria-pressed={item.id === second?.id}
          className="h-auto w-full justify-start gap-3 px-2 py-1.5 text-left" onClick={() => { choose(item); setOpen(false); }}>
          {item.preview()}
          <span className="grid min-w-0 gap-0.5">
            <span className="truncate">{item.label}</span>
            {item.caption && <span className="line-clamp-2 whitespace-normal break-words text-xs font-normal text-muted-foreground">{item.caption}</span>}
          </span>
        </Button>)}
      </div>
    </PopoverContent>
  </Popover>;
}

export function ImageViewerTools({ view, guides, ready, options, first, second, wipe, change, locate }: {
  view: ReturnType<typeof useImageViewport>; guides: ReturnType<typeof useImageGuides>; ready: boolean;
  options: GalleryItem[]; first?: GalleryItem; second?: GalleryItem; wipe: boolean;
  change: (second?: GalleryItem, wipe?: boolean) => void; locate: (item: GalleryItem) => void;
}) {
  return <div className="reader-image-tools mx-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-md"
    role="group" aria-label="图片缩放">
    <div className="flex items-center">
      <Button size="icon-sm" variant="ghost" aria-label="缩小图片" title="缩小图片（−）"
        disabled={!ready || view.scale <= view.minScale} onClick={() => view.zoomBy(0.8)}><Minus /></Button>
      <Button size="xs" variant="ghost" aria-label="原始大小" title="原始大小（100%）"
        className="min-w-12 tabular-nums" disabled={!ready} onClick={view.original}>
        <span aria-label="图片缩放比例">{ready ? Math.round(view.scale * 100) + '%' : '—'}</span>
      </Button>
      <Button size="icon-sm" variant="ghost" aria-label="放大图片" title="放大图片（+）"
        disabled={!ready || view.scale >= 4} onClick={() => view.zoomBy(1.25)}><Plus /></Button>
      <Button size="sm" variant="ghost" aria-label="适应窗口" title="适应窗口并居中（0）"
        disabled={!ready} onClick={view.fit}><Maximize aria-hidden />适应</Button>
    </div>
    {guides.toggle}
    {guides.enabled && <Button size="sm" variant={guides.frozen ? 'secondary' : 'ghost'} aria-pressed={guides.frozen}
      title="固定或清除参考线（F）" onClick={() => { guides.freeze(); view.focus(); }}>
      {guides.frozen ? '清除参考线' : '固定参考线'}
    </Button>}
    {first && options.length > 0 && <ChooseFigure options={options} second={second} choose={item => change(item, wipe)} />}
    {first && second && <>
      <div role="group" aria-label="比较方式" className="flex items-center">
        <Button size="sm" variant={!wipe ? 'secondary' : 'ghost'} aria-pressed={!wipe} onClick={() => change(second, false)}><Columns2 />并排</Button>
        <Button size="sm" variant={wipe ? 'secondary' : 'ghost'} aria-pressed={wipe} onClick={() => change(second, true)}><Layers />叠加</Button>
        <Button size="sm" variant="ghost" onClick={() => change()}><Image />单图</Button>
      </div>
      <div className="flex items-center gap-0.5">
        {[first, second].map((item, index) => <Button key={item.id} size="xs" variant="ghost" title={item.label + ' · 定位原文'}
          aria-label={'定位图表 ' + (index ? 'B' : 'A')} onClick={() => locate(item)}>
          <LocateFixed aria-hidden />{index ? 'B' : 'A'} 原文
        </Button>)}
      </div>
    </>}
  </div>;
}

export function WipeHandle({ value, change }: { value: number; change: (n: number) => void }) {
  const move = (e: PointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.parentElement!.getBoundingClientRect();
    if (rect.width > 0) change(Math.min(100, Math.max(0, Math.round((e.clientX - rect.left) / rect.width * 100))));
  };
  return <div role="slider" aria-label="叠加分割线" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} tabIndex={0}
    className="absolute inset-y-0 flex w-6 -translate-x-1/2 cursor-ew-resize touch-none items-center justify-center focus-visible:ring-2 focus-visible:ring-ring"
    style={{ left: value + '%' }}
    onKeyDown={e => {
      const step = e.shiftKey ? 10 : 1;
      const next = ({ ArrowLeft: value - step, ArrowRight: value + step, Home: 0, End: 100 } as Record<string, number>)[e.key];
      if (typeof next !== 'number') return;
      e.stopPropagation(); e.preventDefault(); change(Math.min(100, Math.max(0, next)));
    }}
    onPointerDown={e => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); move(e); } }}
    onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e); }}>
    <span className="pointer-events-none absolute inset-y-0 w-0.5 bg-primary ring-1 ring-background" />
    <GripVertical aria-hidden className="pointer-events-none relative rounded-full border bg-popover p-0.5 text-foreground shadow" />
  </div>;
}

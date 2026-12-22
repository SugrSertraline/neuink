import { useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { fitImageFrame, useImageViewport } from './useImageViewport';
import { useImageGuides } from './useImageGuides';
import { ImageGalleryContext, ImageViewerTools, WipeHandle, type GalleryItem } from './ImageViewerTools';

/** Keep the source and focus in one dialog when adding or removing a companion figure. */
export function SourceSnapshotImageDetail({ alt, src, title = '图片详情', loadError = false, onRetry, onImageError, onClose, onCloseAutoFocus, figureId, supplement }: {
  supplement?: React.ReactNode;
  figureId?: string;
  alt: string; src: string | null; title?: string; loadError?: boolean;
  onClose: () => void; onRetry?: () => void; onImageError?: () => void; onCloseAutoFocus?: () => void;
}) {
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const pressedContent = useRef(false);
  const gallery = useContext(ImageGalleryContext);
  const first = gallery.find(item => item.id === figureId);
  const options = useMemo(() => first ? gallery.filter(item => item !== first) : [], [first, gallery]);
  const [secondId, setSecondId] = useState<string>();
  const second = options.find(item => item.id === secondId);
  const [overlay, setOverlay] = useState(false);
  const wipe = Boolean(second && overlay);
  const [divider, setDivider] = useState(50);
  const [locateError, setLocateError] = useState(false);
  const columns = second && !wipe ? 2 : 1;
  const image = useImageViewport(natural, columns);
  const guides = useImageGuides(columns, image.focus);
  const change = (item?: GalleryItem, overlay = false) => {
    setSecondId(item?.id);
    setOverlay(overlay);
    setDivider(50);
    setLocateError(false);
    guides.clear();
    image.fit();
    image.focus();
  };
  useLayoutEffect(() => {
    setNatural({ width: 0, height: 0 });
    setStatus('loading');
    image.fit();
  }, [src]);
  const failed = loadError || status === 'error';
  const ready = Boolean(src) && !failed && status === 'ready';
  const size = second ? fitImageFrame(image.frame, natural.width / natural.height)
    : { width: natural.width * image.scale, height: natural.height * image.scale };
  const transform = `translate(-50%, -50%) translate(${image.offset.x}px, ${image.offset.y}px)`;
  // Transparent panes let the same dialog shade show through in all three modes.
  const placement = 'pointer-events-none absolute inset-y-0 overflow-hidden [&>*]:pointer-events-auto';
  return <DialogContent closeLabel="关闭大图" overlayClassName="reader-image-shade" className="reader-image-viewer"
    onClick={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}
    onPointerUp={event => event.stopPropagation()}
    onKeyDown={event => event.stopPropagation()}
    onMouseMove={event => event.stopPropagation()}
    onPointerMove={event => event.stopPropagation()}
    onContextMenu={event => event.stopPropagation()}
    onOpenAutoFocus={event => { event.preventDefault(); image.focus(); }}
    onCloseAutoFocus={onCloseAutoFocus ? event => { event.preventDefault(); onCloseAutoFocus(); } : undefined}
    onEscapeKeyDown={event => { if (image.endDrag(true)) event.preventDefault(); }}>
    <DialogTitle className="sr-only">{title}</DialogTitle>
    <DialogDescription className="sr-only">
      {alt}。滚轮居中缩放，拖动图片或用方向键移动，按加减键缩放，按 0 复位。启用辅助线后按 F 固定参考线。按 Esc 关闭。
    </DialogDescription>
    <div className="flex h-full min-h-0 flex-col">
      <div ref={image.setViewport} role="region" aria-label={second ? '图表同步视口' : '图片详情内容'} tabIndex={0}
        aria-busy={!ready && !failed} {...image.handlers}
        onKeyDown={event => {
          if (guides.enabled && event.key.toLowerCase() === 'f' && !event.metaKey && !event.ctrlKey && !event.altKey &&
            !event.shiftKey && !event.nativeEvent.isComposing && !event.defaultPrevented) {
            event.preventDefault();
            if (!event.repeat) guides.freeze();
          } else image.handlers.onKeyDown(event);
        }}
        onPointerMoveCapture={guides.handlers.onPointerMoveCapture}
        onPointerDownCapture={event => { pressedContent.current = event.target !== event.currentTarget; guides.handlers.onPointerDownCapture(event); }}
        onClick={event => {
          if (event.target === event.currentTarget && !pressedContent.current) onClose();
        }}
        className="relative flex min-h-0 flex-1 touch-none select-none overflow-hidden overscroll-contain px-[min(2%,1rem)] py-3 outline-none">
        <div className={second ? cn(placement, wipe ? 'inset-x-0' : 'left-0 w-1/2') : 'contents'}
          style={wipe ? { clipPath: 'inset(0 ' + (100 - divider) + '% 0 0)' } : undefined}>
          {src && <img key={`${src}:${attempt}`} alt={alt} src={src} draggable={false} decoding="async"
            onLoad={event => {
              setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight });
              setStatus('ready');
            }}
            onError={() => { setNatural({ width: 0, height: 0 }); setStatus('error'); onImageError?.(); }}
            className={cn('absolute top-1/2 left-1/2 block max-w-none select-none object-contain', image.dragging ? 'cursor-grabbing' : 'cursor-grab')}
            style={{ ...size,
              visibility: ready ? 'visible' : 'hidden', transform }} />}
          {!ready && <div role="status" className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-lg bg-popover px-3 py-2 text-sm text-popover-foreground shadow-sm">
            {!failed ? <><LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />正在加载图片…</> : <>
              图片无法读取。
              <Button size="xs" variant="outline" onClick={() => { image.fit(); setStatus('loading'); setAttempt(value => value + 1); onRetry?.(); }}>重试图片</Button>
            </>}
          </div>}
        </div>
        {second && <div key={second.id} className={cn(placement, wipe ? 'inset-x-0' : 'right-0 w-1/2')}
          style={wipe ? { clipPath: 'inset(0 0 0 ' + divider + '%)' } : undefined}>
          {second.detail({ ...image.frame, transform })}
        </div>}
        {ready && guides.overlay}
        {wipe && <WipeHandle value={divider} change={setDivider} />}
      </div>
      <div className="relative flex max-h-[45%] shrink-0 flex-col items-center gap-1.5 overflow-y-auto overscroll-contain px-2 pb-3 pt-1">
        {locateError && <span role="alert" className="rounded bg-popover px-2 text-xs text-destructive">暂时找不到原文位置</span>}
        {first && second && <div className="flex max-w-full gap-4 rounded-md bg-popover px-3 py-1 text-xs text-popover-foreground" aria-live="polite">
          <span className="truncate">A · {first.label}</span><span className="truncate">B · {second.label}</span>
        </div>}
        {!second && supplement}
        <ImageViewerTools view={image} guides={guides} ready={ready} first={first} options={options} second={second} wipe={wipe}
          change={change} locate={item => { if (item.locate()) onClose(); else setLocateError(true); }} />
      </div>
    </div>
  </DialogContent>;
}

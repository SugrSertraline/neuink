import { ImageIcon, X } from 'lucide-react';

import {
  MAX_COMPOSER_IMAGES,
  type PendingComposerImage
} from './useAssistantComposerImages';

export function AssistantComposerImageStrip({
  images,
  disabled,
  onRemove,
  onPreview
}: {
  images: readonly PendingComposerImage[];
  disabled?: boolean;
  onRemove: (id: string) => void;
  onPreview: (image: { src: string; title: string; subtitle?: string }) => void;
}) {
  if (!images.length) return null;

  return (
    <div
      className="flex flex-wrap items-center gap-1.5 border-b border-input/70 px-3 py-2"
      role="list"
      aria-label="已附带的图片"
    >
      {images.map((image) => (
        <div
          key={image.id}
          role="listitem"
          className="group/thumb relative size-12 shrink-0 overflow-hidden rounded border border-border bg-card"
        >
          <button
            type="button"
            className="flex size-full items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`预览图片 ${image.fileName}`}
            title={image.fileName}
            onClick={() =>
              onPreview({
                src: image.previewUrl,
                title: image.fileName,
                subtitle: image.sizeBytes ? `${Math.max(1, Math.round(image.sizeBytes / 1024))} KB` : undefined
              })
            }
          >
            {image.previewUrl ? (
              <img
                src={image.previewUrl}
                alt={image.fileName}
                className="size-full object-cover"
              />
            ) : (
              <ImageIcon size={16} className="text-muted-foreground" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            disabled={disabled}
            aria-label={`移除图片 ${image.fileName}`}
            title="移除图片"
            onClick={(event) => {
              event.stopPropagation();
              onRemove(image.id);
            }}
            className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm transition-opacity hover:bg-destructive hover:text-destructive-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring sm:opacity-0 sm:group-hover/thumb:opacity-100 sm:group-focus-within/thumb:opacity-100"
          >
            <X size={10} aria-hidden="true" />
          </button>
        </div>
      ))}
      <span className="ml-auto self-end text-[11px] tabular-nums text-muted-foreground">
        {images.length}/{MAX_COMPOSER_IMAGES}
      </span>
    </div>
  );
}

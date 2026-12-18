import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export type AssistantImagePreviewState = {
  src: string;
  title: string;
  subtitle?: string;
} | null;

export function AssistantImagePreviewDialog({
  image,
  onClose
}: {
  image: AssistantImagePreviewState;
  onClose: () => void;
}) {
  return (
    <Dialog open={Boolean(image)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-[min(90vw,56rem)]">
        <DialogHeader>
          <DialogTitle className="truncate">{image?.title ?? '图片预览'}</DialogTitle>
          {image?.subtitle ? (
            <DialogDescription>{image.subtitle}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">查看附带的图片预览</DialogDescription>
          )}
        </DialogHeader>
        {image ? (
          <div className="flex max-h-[72vh] items-center justify-center overflow-auto rounded-md border border-border bg-muted/30 p-2">
            <img
              src={image.src}
              alt={image.title}
              className="max-h-[68vh] max-w-full rounded object-contain"
            />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

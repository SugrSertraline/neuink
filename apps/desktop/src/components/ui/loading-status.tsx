import { Loader2, type LucideIcon } from 'lucide-react';

/** Indeterminate loading only. Keep the page's existing scroll and focus owners. */
export function LoadingStatus({ label, icon: Icon }: { label: string; icon?: LucideIcon }) {
  if (!Icon) return (
    <span role="status" aria-busy="true" className="inline-flex items-center gap-2">
      <Loader2 aria-hidden="true" className="size-4 shrink-0 text-primary motion-safe:animate-spin" />
      <span>{label}</span>
    </span>
  );
  return (
    <div role="status" aria-live="polite" aria-busy="true"
      className="flex h-full min-h-0 w-full flex-1 flex-col items-center justify-center gap-3 p-4 text-sm text-muted-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
      <span aria-hidden="true" className="relative grid size-10 shrink-0 place-items-center text-primary">
        <span className="absolute inset-0 rounded-full border-2 border-primary/15 border-t-primary border-r-primary/60 motion-safe:animate-spin" />
        <Icon className="size-[18px]" strokeWidth={1.8} />
      </span>
      <span>{label}</span>
    </div>
  );
}

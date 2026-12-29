import { Loader2 } from 'lucide-react';
import { useEffect, useId, useState } from 'react';

import { cn } from '@/lib/utils';
import { renderMermaidSvg } from '@/shared/lib/mermaidRenderer';

export function MermaidDiagramPreview({
  code,
  compact = false,
  className,
}: {
  code: string;
  compact?: boolean;
  className?: string;
}) {
  const id = useId().replace(/:/g, '-');
  const [renderState, setRenderState] = useState<
    | { status: 'error' }
    | { status: 'loading' }
    | { status: 'ready'; svg: string }
  >({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setRenderState({ status: 'loading' });
    void renderMermaidSvg(`${id}-${Date.now()}`, code).then(
      (svg) => {
        if (!cancelled) {
          setRenderState({ status: 'ready', svg });
        }
      },
      () => {
        if (!cancelled) {
          setRenderState({
            status: 'error',
          });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [code, id]);

  if (renderState.status === 'loading') {
    return (
      <div className={cn('flex min-h-32 items-center justify-center gap-2 text-sm text-muted-foreground', className)}>
        <Loader2 className="animate-spin" size={16} aria-hidden="true" />
        正在渲染 Mermaid 图…
      </div>
    );
  }

  if (renderState.status === 'error') {
    return (
      <div role="status" data-diagram-error className={cn('rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive', className)}>
        渲染失败
      </div>
    );
  }

  return (
    <div
      className={cn(
        'overflow-auto rounded-md border bg-white p-3 [&_svg]:mx-auto [&_svg]:max-w-full',
        compact && 'p-2 [&_svg]:max-h-72',
        className,
      )}
      dangerouslySetInnerHTML={{ __html: renderState.svg }}
    />
  );
}


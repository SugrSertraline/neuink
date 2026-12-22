import { GripVertical } from 'lucide-react';
import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

// Pointer shortcut. The keyboard-accessible action stays in the segment menu.
export function BlockDragGrip({ region, style, experiment }: { experiment?: boolean; region?: string; style?: CSSProperties }) {
  return <span data-block-drag-grip={region ?? ''} title={experiment ? "向右拖动表格生成图表" : "拖动此片段到聊天框"} style={style}
    className={cn('inline-flex size-7 shrink-0 touch-none cursor-grab select-none items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing',
      region && 'pdf-block-tools absolute border bg-background shadow-sm')}>
    <GripVertical size={17} aria-hidden="true" />
  </span>;
}

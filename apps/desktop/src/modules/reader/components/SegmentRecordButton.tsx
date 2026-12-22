import { MessageSquareText } from 'lucide-react';
import { TooltipIconButton } from '@/shared/components/TooltipIconButton';

export function SegmentRecordButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const label = open ? '收起片段卡片' : '打开片段卡片';
  return <TooltipIconButton label={label} tooltipSide="right" variant={open ? 'secondary' : 'ghost'}
    className="size-8 shrink-0" data-record-trigger="" aria-expanded={open}
    onPointerDown={event => event.stopPropagation()}
    onClick={event => { event.stopPropagation(); onToggle(); }}>
    <MessageSquareText aria-hidden />
  </TooltipIconButton>;
}

import { MessageSquareText } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function SegmentRecordButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const label = open ? '收起片段卡片' : '打开片段卡片';
  return <Button type="button" variant={open ? 'secondary' : 'ghost'} size="icon-xs"
    className="shrink-0" data-record-trigger="" aria-expanded={open} aria-label={label} title={label}
    onPointerDown={event => event.stopPropagation()}
    onClick={event => { event.stopPropagation(); onToggle(); }}>
    <MessageSquareText aria-hidden />
  </Button>;
}

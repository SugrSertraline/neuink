import { useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export const readerChoiceButton = 'min-w-[5em] max-w-28 flex-1 px-1 text-xs';

export function ReaderPlanOptions<T extends string>({ label, options, value, onSelect, disabled, actions }: {
  actions?: ReactNode;
  label: string;
  options: readonly { value: T; label: string }[];
  value?: T;
  onSelect: (value: T) => void;
  disabled?: boolean;
}) {
  return <div className="grid min-w-0 shrink-0 gap-1.5">
    <div className="flex flex-wrap items-center justify-between gap-1 pl-1">
      <h3 className="text-sm font-medium">整体方案</h3>
      {actions}
    </div>
    <div role="group" aria-label={label} className={`grid min-w-0 grid-cols-3 gap-1 rounded-md bg-muted p-1 ${actions ? 'max-h-[clamp(2.25rem,18vh,7rem)] overflow-y-auto overscroll-contain' : ''}`}>
      {options.map(item => <Button key={item.value} type="button" size="xs" variant="ghost"
        title={item.label} aria-pressed={value === item.value} disabled={disabled} onClick={() => onSelect(item.value)}
        className="min-w-0 px-1 aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-sm">
        <span className="truncate">{item.label}</span>
      </Button>)}
    </div>
  </div>;
}

export const readerPlanPopover = 'max-h-[min(42rem,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-2rem)] gap-2 overflow-hidden p-2';
export const readerPlanBody = 'min-h-0 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]';

export function ReaderConfigHeading() {
  return <h3 className="shrink-0 border-t px-1 pt-2 text-sm font-medium">具体配置项</h3>;
}

export function ReaderChoice<T extends string>({ label, options, value, onChange, children, placeholder, className = '' }: {
  label: string;
  options: readonly { value: T; label: string }[];
  value?: T;
  onChange: (value: T) => void;
  children?: ReactNode;
  placeholder?: string;
  className?: string;
}) {
  const index = options.findIndex(item => item.value === value);
  const step = (delta: number) => {
    const next = index < 0 ? delta < 0 ? options.length - 1 : 0 : (index + delta + options.length) % options.length;
    onChange(options[next].value);
  };
  const title = options[index]?.label ?? placeholder;
  return <div role="group" aria-label={label + '切换'}
    className={'inline-flex h-7 shrink-0 items-center rounded-md border bg-background text-foreground ' + className}
    onKeyDown={event => {
      if (!event.currentTarget.contains(event.target as Node) || event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      event.stopPropagation();
      step(event.key === 'ArrowLeft' ? -1 : 1);
    }}>
    <Button type="button" size="icon-xs" variant="ghost" aria-label={'上一项' + label} title={'上一项' + label}
      onClick={() => step(-1)}><ChevronLeft /></Button>
    {children ?? <span aria-live="polite" className="flex-1 px-1 text-center text-xs">{title}</span>}
    <Button type="button" size="icon-xs" variant="ghost" aria-label={'下一项' + label} title={'下一项' + label}
      onClick={() => step(1)}><ChevronRight /></Button>
  </div>;
}

export function ReaderChoiceMenu<T extends string>({ label, value, options, onChange, placeholder, className }: {
  label: string;
  options: readonly { value: T; label: string }[];
  value?: T;
  onChange: (value: T) => void;
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const title = options.find(item => item.value === value)?.label ?? placeholder;
  return <ReaderChoice {...{ label, value, options, onChange, className }}>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="xs" className={readerChoiceButton} aria-label={label} title={label}>
          <span aria-live="polite">{title}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent viewportAligned align="center" className="grid w-36 gap-0.5 p-1">
        {options.map(option => <ChoiceItem key={option.value} label={option.label} selected={value === option.value}
          onClick={() => { setOpen(false); onChange(option.value); }} />)}
      </PopoverContent>
    </Popover>
  </ReaderChoice>;
}

function ChoiceItem({ label, selected, onClick }: { label: string; selected: boolean; onClick: () => void }) {
  return <Button type="button" size="sm" variant={selected ? 'secondary' : 'ghost'} aria-pressed={selected}
    className="w-full justify-start text-xs" onClick={onClick}>{label}</Button>;
}

import { useRef, type ComponentPropsWithoutRef, type RefObject } from 'react';
import { Search, X } from 'lucide-react';
import { Button } from './button';
import { Input } from './input';
import { cn } from '@/lib/utils';

/** Compact collection search with a stable clear-button slot. */
export function SearchInput({ label, placeholder, value, onValueChange, className, compact = false,
  inputRef, ...inputProps
}: Omit<ComponentPropsWithoutRef<'input'>, 'value' | 'defaultValue' | 'onChange' | 'type'> & {
  inputRef?: RefObject<HTMLInputElement>;
  label: string; placeholder: string; value: string; onValueChange: (value: string) => void; className?: string;
  compact?: boolean;
}) {
  const internalRef = useRef<HTMLInputElement>(null);
  const field = inputRef ?? internalRef;
  return <div className={cn('relative min-w-24 flex-1', className)}>
    <Search data-slot="search-input-icon" className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
    <Input {...inputProps} ref={field} className={cn('h-8 pl-8 pr-8 text-xs', compact && 'h-7 pl-7 pr-7 text-[11px] md:text-[11px]')} aria-label={label} placeholder={placeholder} value={value} onChange={event => onValueChange(event.target.value)} />
    <Button type="button" aria-label="清除搜索" title="清除搜索" size="icon-sm" className={cn('absolute right-0.5 top-0.5 text-muted-foreground', compact && 'size-6')} variant="ghost" disabled={!value || inputProps.disabled || inputProps.readOnly}
      onClick={() => { onValueChange(''); field.current?.focus(); }}><X size={13} aria-hidden="true" /></Button>
  </div>;
}

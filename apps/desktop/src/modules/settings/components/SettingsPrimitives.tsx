import { forwardRef, useId, type ReactNode } from 'react';
import { DisclosureIcon } from '@/components/ui/disclosure-icon';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { TabsContent } from '@/components/ui/tabs';
import type { SettingsTab } from '../settingsCatalog';

export function SettingsPage({ tab, id, title, description, children }: { tab: SettingsTab; id?: string; title: string; description: string; children: ReactNode }) {
  return <TabsContent forceMount value={tab} className="settings-content">
    <div className="settings-panel-content-inner settings-form"><header data-setting-id={id} tabIndex={id ? -1 : undefined}><h2 className="text-base font-semibold">{title}</h2>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p></header>{children}</div>
  </TabsContent>;
}

export function SettingsGroup({ id, title, description, children, action }: { id?: string; title?: string; description?: string; children: ReactNode; action?: ReactNode }) {
  return <section data-setting-id={id} tabIndex={id ? -1 : undefined} className="settings-group">
    {(title || action) && <div className="flex flex-wrap items-center justify-between gap-2">{title && <h3 className="text-sm font-semibold">{title}</h3>}{action}</div>}
    {description && <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>}
    <div className={title || action || description ? "mt-2" : undefined}>{children}</div>
  </section>;
}

/** Keep forms mounted and let the surrounding settings viewport own scrolling. */
export const SettingsServiceSection = forwardRef<HTMLElement, {
  id?: string; title: string; description?: string; status: string; attention?: boolean; collapsible?: boolean; children: ReactNode;
}>(function SettingsServiceSection({ id, title, description, status, attention, collapsible, children }, ref) {
  const Container = collapsible ? 'details' : 'div';
  const Header = collapsible ? 'summary' : 'div';
  return <section ref={ref} data-setting-id={id} aria-label={title} tabIndex={id ? -1 : undefined} className="settings-service"
    onFocus={event => {
      if (collapsible && event.target === event.currentTarget) {
        const details = event.currentTarget.querySelector('details');
        if (details) details.open = true;
      }
    }}>
    <Container>
    <Header className={`flex flex-wrap items-center gap-3 bg-muted/30 px-3 py-2.5 ${collapsible
      ? 'cursor-pointer list-none hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
      : ''}`}>
      {collapsible && <DisclosureIcon size={15} />}
      <div className="min-w-0 flex-1 break-words">
        <h4 className="text-[13px] font-medium">{title}</h4>
        {description && <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>}
      </div>
      <span aria-live="polite" className={`shrink-0 rounded border px-2 py-0.5 text-[11px] ${attention
        ? 'border-warning-border bg-warning-surface text-warning'
        : 'border-border bg-background text-muted-foreground'}`}>{status}</span>
    </Header>
    <div className="min-w-0 border-t border-border p-3">{children}</div>
    </Container>
  </section>;
});

type SettingRowProps = { id?: string; label: string; description?: string; disabled?: boolean; children: ReactNode; controlId?: string; className?: string };
export function SettingRow({ id, label, description, children, controlId, className = '' }: SettingRowProps) {
  return <div data-setting-id={id} tabIndex={id ? -1 : undefined} className={`settings-row ${className}`}>
    <div className="min-w-0 flex-1"><Label htmlFor={controlId} className="text-[13px] font-medium">{label}</Label>
      {description && <p id={controlId ? `${controlId}-description` : undefined} className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>}</div>
    <div className="settings-row-control">{children}</div>
  </div>;
}

export function SettingSwitch({ id, label, description, disabled, checked, onCheckedChange }: Omit<SettingRowProps, 'children'> & { checked: boolean; onCheckedChange: (value: boolean) => void }) {
  const controlId = useId();
  return <SettingRow id={id} label={label} description={description} controlId={controlId} className="settings-row-switch">
    <Switch id={controlId} aria-describedby={description ? `${controlId}-description` : undefined} disabled={disabled} checked={checked} onCheckedChange={onCheckedChange} />
  </SettingRow>;
}

export function SettingSelect({ id, label, description, disabled, value, options, placeholder = '请选择', onValueChange }: Omit<SettingRowProps, 'children'> & { value: string; placeholder?: string; options: ReadonlyArray<{ value: string; label: string }>; onValueChange: (value: string) => void }) {
  const controlId = useId();
  return <SettingRow id={id} label={label} description={description} controlId={controlId} className="settings-row-select">
    <Select disabled={disabled} value={value} onValueChange={onValueChange}><SelectTrigger id={controlId} title={options.find(option => option.value === value)?.label} aria-describedby={description ? `${controlId}-description` : undefined} size="sm" className="w-full min-w-0"><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>{options.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
    </Select>
  </SettingRow>;
}

export function SettingCheckbox({ label, checked, disabled, onCheckedChange }: { label: string; checked: boolean; disabled?: boolean; onCheckedChange: (checked: boolean) => void }) {
  const id = useId();
  return <Label htmlFor={id} className="flex items-center gap-2 py-1.5 text-xs font-normal leading-5">
    <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={value => onCheckedChange(value === true)} />{label}
  </Label>;
}

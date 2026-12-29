import { Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FieldValue } from '@/modules/library/components/EntryFieldsEditor';
import type { FieldSuggestion } from '@/modules/library/components/aiFieldCompletion';
import { casYearField, displayFieldValue } from '@/modules/library/components/venueRatings';
import type { FieldDefinition } from '@/shared/ipc/fieldDefinitionsApi';

type Props = {
  definitions: FieldDefinition[];
  values: Record<string, string>;
  drafts: Record<string, FieldSuggestion>;
  venue: string;
  notice?: string;
  disabled: boolean;
  checking: boolean;
  verified?: FieldSuggestion[];
  canonical?: string;
  approved: (row: FieldSuggestion) => boolean;
  onApprove: (row: FieldSuggestion, checked: boolean) => void;
  invalidYear: boolean;
  onChange: (name: string, value: string) => void;
};

export function VenueRatingFields({ definitions, values, drafts, venue, notice, disabled, checking, invalidYear, onChange,
  canonical, verified, approved, onApprove }: Props) {
  return <section aria-label="期刊与会议评级" className="space-y-3 border-t border-border pt-3">
    <h3 className="font-medium">期刊与会议评级{canonical && ` · ${canonical}`}</h3>
    {venue && <p className="text-xs text-muted-foreground">按最新可核实的目录和报告展示，年份独立于论文发表时间。CCF 会议等级仅适用于正式长文。</p>}
    {definitions.some(d => d.name === '中科院分区' || d.name === casYearField) &&
      <p className="text-xs text-muted-foreground">中科院分区按历史大类填写，分区表截至 2025 年。评级针对期刊或会议。</p>}
    <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
      {definitions.map(definition => {
        const { name } = definition;
        const current = values[name]?.trim();
        const draft = current ? verified?.find(row => row.name === name) : drafts[name];
        const value = draft?.value ?? '';
        return <div key={name} className="min-w-0 space-y-1">
          <div className="flex min-h-9 items-center gap-2">
            <span className="w-24 shrink-0 text-xs">{name}</span>
            {current ? <span className="break-words">{displayFieldValue(current)}</span> : <>
              <div className="min-w-0 flex-1 [&_[role=combobox]]:w-full"><FieldValue definition={definition} disabled={disabled}
                field={{ id: name, key: name, value }} onChange={v => onChange(name, v)} /></div>
              {value && definition.kind === 'select' && <Button variant="ghost" size="icon" className="size-7"
                disabled={disabled} aria-label={`清除${name}`} onClick={() => onChange(name, '')}><X size={14} /></Button>}
            </>}
          </div>
          {current && draft && current !== value && <label className="flex cursor-pointer items-center gap-2 text-xs">
            <Checkbox disabled={disabled} checked={approved(draft)} onCheckedChange={yes => onApprove(draft, yes === true)} />
            {name}更新为 {value}（{draft.year}）
          </label>}
          {draft?.quote && <blockquote className="break-words border-l-2 border-border pl-2 text-xs text-muted-foreground">
            {draft.quote}<span className="block break-all">{draft.year} · {draft.source}</span>
          </blockquote>}
        </div>;
      })}
    </div>
    {invalidYear && <p role="alert" className="text-xs text-destructive">请输入 2000 至 2025 之间的四位分区年份。</p>}
    {checking ? <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
      <Loader2 className="animate-spin" size={14} />正在核查 {venue} 的评级…
    </p> : notice && <p role="status" className="text-xs leading-5 text-muted-foreground">{venue} · {notice}</p>}
  </section>;
}

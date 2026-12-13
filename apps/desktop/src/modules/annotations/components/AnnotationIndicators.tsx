import { useState } from 'react';
import { Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Annotation, AnnotationImportance } from '@/shared/types/domain';
import { IMPORTANCE_OPTIONS, annotationImportanceLabel, annotationImportanceRank, annotationKindLabel } from '../annotationRegistry';

export function annotationDisplayLabel(annotation: Annotation) {
  if (annotation.text_selection) return annotation.content.trim() ? '选区批注' : '高亮';
  return annotationKindLabel(annotation.kind);
}

export function AnnotationTypeBadge({ label }: { label: string }) {
  return <span className="inline-flex items-center rounded-md border border-primary/20 bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary">
    {label}
  </span>;
}

export function ImportanceBadge({ importance }: { importance: AnnotationImportance }) {
  const rank = annotationImportanceRank(importance);
  return <span className="inline-flex items-center gap-1 rounded-md border border-warning-border bg-warning-surface px-1.5 py-0.5 text-[11px] font-semibold text-warning">
    {annotationImportanceLabel(importance)}
    <span className="inline-flex items-center gap-0.5">
      {IMPORTANCE_OPTIONS.map(item => <Star key={item.value} size={10} aria-hidden
        className={annotationImportanceRank(item.value) <= rank ? 'fill-current' : 'opacity-40'} />)}
    </span>
  </span>;
}

export function ImportanceRating({ value, onChange, disabled, compact }: {
  value: AnnotationImportance;
  onChange: (value: AnnotationImportance) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const [preview, setPreview] = useState<AnnotationImportance | null>(null);
  const shown = disabled ? value : preview ?? value;
  const rank = annotationImportanceRank(shown);
  return <div className="inline-flex items-center gap-2" role="group" aria-label="重要性星级">
    <div className="inline-flex rounded-md border bg-muted/20" onMouseLeave={() => setPreview(null)}>
      {IMPORTANCE_OPTIONS.map(item => {
        const level = annotationImportanceRank(item.value);
        return <Button key={item.value} variant="ghost" size={compact ? 'icon-xs' : 'icon-sm'} type="button"
          className="text-warning" title={item.label} aria-label={`设为${level}星`} aria-pressed={item.value === value}
          disabled={disabled} onMouseEnter={() => setPreview(item.value)} onKeyDown={() => setPreview(null)}
          onClick={() => { setPreview(null); onChange(item.value); }}>
          <Star className={level <= rank ? 'size-4 fill-current' : 'size-4 text-muted-foreground/50'} aria-hidden />
        </Button>;
      })}
    </div>
    {!compact && <span className="text-xs font-medium text-muted-foreground">{annotationImportanceLabel(shown)}</span>}
  </div>;
}

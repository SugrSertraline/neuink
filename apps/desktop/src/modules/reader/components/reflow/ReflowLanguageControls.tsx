import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { ReaderChoice, readerChoiceButton, readerPlanBody, readerPlanPopover, ReaderConfigHeading, ReaderPlanOptions } from '@/shared/components/ReaderChoice';
import { SaveReaderLayout } from '@/shared/components/SaveReaderLayout';
import { ReflowComponentList } from './ReflowComponentControls';
import { REFLOW_FONT_SIZE_MIN, REFLOW_FONT_SIZE_MAX, reflowDisplayOptions, withReflowDisplayOptions, type ReaderPreferences, type ReflowOriginalDisplay } from '@/shared/lib/readerPreferences';

const layouts = [
  { value: 'source', label: '仅原文', original: 'original', translation: false },
  { value: 'translation', label: '仅译文', original: 'hidden', translation: true },
  { value: 'bilingual', label: '双语整段', original: 'original', translation: true },
  { value: 'sentences', label: '逐句对照', original: 'sentences', translation: true },
  { value: 'split', label: '原文逐句', original: 'sentences', translation: false },
] as const;

export function ReflowLanguageControls({ original, translation, onChange, preferences, onPreferencesChange }: {
  original: ReflowOriginalDisplay;
  translation: boolean;
  onChange: (original: ReflowOriginalDisplay, translation: boolean) => void;
  preferences?: ReaderPreferences;
  onPreferencesChange?: (next: ReaderPreferences) => void;
}) {
  const saved = preferences?.reflowLayouts ?? [];
  const options = [...layouts, ...saved.map(item => ({ value: 'custom:' + item.name, label: item.name }))];
  const active = saved.find(item => item.name === preferences?.reflowLayoutName);
  const selected = active ? 'custom:' + active.name : layouts.find(item =>
    item.original === original && item.translation === translation)?.value;
  const choose = (key: string) => {
    const preset = layouts.find(item => item.value === key);
    if (preset) return onChange(preset.original, preset.translation);
    const item = saved.find(layout => 'custom:' + layout.name === key);
    if (!item || !preferences) return;
    const { name, ...appearance } = item;
    onPreferencesChange?.({ ...preferences, ...appearance, reflowLayoutName: name });
  };

  return <ReaderChoice label="正文对照" value={selected} options={options} className="reflow-toolbar-translation" onChange={choose}>
    <Popover>
      <PopoverTrigger asChild>
        <Button size="xs" variant="ghost" aria-label="正文对照" title="配置重排阅读方案" className={readerChoiceButton}>
          <span className="max-w-24 truncate" aria-live="polite">{options.find(item => item.value === selected)?.label ?? '正文已隐藏'}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent viewportAligned align="start" className={readerPlanPopover}>
        <ReaderPlanOptions label="正文对照方案" options={options} value={selected} onSelect={choose} actions={preferences && onPreferencesChange && (
          <SaveReaderLayout title="新建重排阅读方案"
            initial={withReflowDisplayOptions(preferences, original === 'hidden' && !translation ? 'original' : original, translation)}
            names={options.map(item => item.label)} active={active?.name}
            onSave={(name, draft) => {
              const { reflowComponents, reflowTranslationMode, reflowFontSize } = draft;
              const item = { name, reflowComponents, reflowTranslationMode, reflowFontSize };
              onPreferencesChange({ ...preferences, reflowComponents, reflowTranslationMode, reflowFontSize,
                reflowLayoutName: name, reflowLayouts: [...saved, item] });
            }}
            onRemove={() => onPreferencesChange({ ...preferences, reflowLayoutName: undefined,
              reflowLayouts: saved.filter(item => item !== active) })}>
            {(draft, update) => {
              const display = reflowDisplayOptions(draft);
              const change = (source: ReflowOriginalDisplay, translated: boolean) =>
                update(withReflowDisplayOptions(draft, source, translated));
              return <>
                <ReaderPlanOptions label="起始方案" options={layouts}
                  value={layouts.find(item => item.original === display.original && item.translation === display.translation)?.value}
                  onSelect={key => {
                    const layout = layouts.find(item => item.value === key);
                    if (layout) change(layout.original, layout.translation);
                  }} />
                <ReaderConfigHeading />
                <LanguageFields {...display} onChange={change} />
                <label className="grid gap-2 px-2">正文字号 · {draft.reflowFontSize} px
                  <input type="range" min={REFLOW_FONT_SIZE_MIN} max={REFLOW_FONT_SIZE_MAX} value={draft.reflowFontSize}
                    onChange={e => update({ ...draft, reflowFontSize: e.target.valueAsNumber })} />
                </label>
                <h4 className="border-t pt-3 text-sm font-medium">阅读组件设置</h4>
                <ReflowComponentList preferences={draft} onChange={update} />
              </>;
            }}
          </SaveReaderLayout>
        )} />
        <ReaderConfigHeading />
        <div className={readerPlanBody} data-reader-config-scroll>
          <LanguageFields original={original} translation={translation} onChange={onChange} />
        </div>
      </PopoverContent>
    </Popover>
  </ReaderChoice>;
}

function LanguageFields({ original, translation, onChange }: {
  original: ReflowOriginalDisplay;
  translation: boolean;
  onChange: (original: ReflowOriginalDisplay, translation: boolean) => void;
}) {
  const source = original !== 'hidden';
  return <div className="grid gap-2 px-2 py-1 text-sm">
          <label className="flex justify-between">显示原文<Switch checked={source}
            onCheckedChange={on => onChange(on ? 'original' : 'hidden', !on || translation)} /></label>
          <label className="flex justify-between">显示译文<Switch checked={translation}
            onCheckedChange={on => onChange(!on && !source ? 'original' : original, on)} /></label>
          <label className="flex justify-between">逐句排列<Switch checked={original === 'sentences'} disabled={!source}
            onCheckedChange={on => onChange(on ? 'sentences' : 'original', translation)} /></label>
        </div>;
}

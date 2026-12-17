import { useRef, useState, type ReactNode } from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { ReaderChoiceMenu, readerPlanBody, readerPlanPopover } from '@/shared/components/ReaderChoice';
import { Switch } from '@/components/ui/switch';
import { ReflowContentControls } from './ReflowContentControls';
import { resolveReflowContent, type ReflowComponentKey } from '@/shared/lib/reflowContentPreferences';
import {
  DEFAULT_REFLOW_COMPONENT_PREFERENCES, reflowDisplayOptions, withReflowDisplayOptions,
  reflowTextSizeScale, reflowVisualSizeScale,
  type ReaderPreferences,
  type ReflowComponentPreferences
} from '@/shared/lib/readerPreferences';

const TEXT_COMPONENTS = [
  { key: 'heading', label: '标题' },
  { key: 'paragraph', label: '正文' },
  { key: 'list', label: '列表' },
  { key: 'math', label: '公式' },
  { key: 'code', label: '代码' },
  { key: 'supportingText', label: '脚注与边注' }
] as const;

const VISUAL_COMPONENTS = [
  { key: 'table', label: '表格' },
  { key: 'figure', label: '图片' },
  { key: 'chart', label: '解析图表' }
] as const;

const componentOptions = [...TEXT_COMPONENTS, ...VISUAL_COMPONENTS];

type SettingsProps = {
  preferences: ReaderPreferences;
  onChange: (preferences: ReaderPreferences) => void;
};

function ComponentFields({ preferences, onChange, component, picker }: SettingsProps & {
  component: ReflowComponentKey;
  picker?: ReactNode;
}) {
  const components = preferences.reflowComponents;
  const label = componentOptions.find(option => option.key === component)!.label;
  const current = components[component];
  const visual = component === 'figure' || component === 'chart' || component === 'table';
  const scale = component === 'table' ? reflowVisualSizeScale(current.size === 'small' ? 'compact' : current.size)
    : visual ? reflowVisualSizeScale(components[component].size) : reflowTextSizeScale(components[component].size);
  const update = (next: ReflowComponentPreferences) => onChange({ ...preferences, reflowComponents: next });
  const sizeLabel = label + (visual ? '展示大小' : '文字大小');
  const slider = <SizeSlider label={sizeLabel} max={component === 'table' ? 100 : 200} disabled={!current.visible} value={scale}
    onChange={size => update({ ...components, [component]: { ...current, size } })} />;
  return <div className="grid min-w-0 gap-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      {picker}
      <label className="flex items-center gap-2 text-xs font-medium">
        <Switch aria-label={`显示${label}`} checked={current.visible}
          onCheckedChange={visible => update({ ...components, [component]: { ...current, visible } })} />
        {picker ? '显示' : label}
      </label>
      {!picker && slider}
    </div>
    {picker && <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
      <span>{visual ? '展示大小' : '文字比例'}</span>{slider}
    </div>}
    {component !== 'figure' && <ReflowContentControls keepImage={component === 'table'} label={label} disabled={!current.visible}
      value={resolveReflowContent(component, preferences.reflowTranslationMode, components.content?.[component])}
      onChange={patch => update({ ...components, content: { ...components.content,
        [component]: { ...components.content?.[component], ...patch } } })} />}
  </div>;
}

function ImageDetailSwitch({ preferences, onChange }: SettingsProps) {
  return <label className="flex items-center justify-between gap-2 text-xs">点击图片查看详情
    <Switch checked={preferences.reflowComponents.imageClickToOpen}
      onCheckedChange={imageClickToOpen => onChange({ ...preferences,
        reflowComponents: { ...preferences.reflowComponents, imageClickToOpen } })} />
  </label>;
}

function ResetComponents({ preferences, onChange }: SettingsProps) {
  return <Button size="xs" type="button" variant="outline"
    onClick={() => onChange({ ...preferences, reflowComponents: DEFAULT_REFLOW_COMPONENT_PREFERENCES })}>
    <RotateCcw aria-hidden />恢复全部类型默认设置
  </Button>;
}

/** Quick edit in Appearance and the full component panel use the same layer controls. */
export function ReflowComponentControls(props: SettingsProps) {
  const [key, setKey] = useState<ReflowComponentKey>('paragraph');
  const label = componentOptions.find(item => item.key === key)!.label;
  return <div className="grid min-w-0 gap-3 pt-2">
    <ComponentFields {...props} component={key} picker={
      <ReaderChoiceMenu label="内容类型" value={key} onChange={setKey}
        options={componentOptions.map(item => ({ value: item.key, label: item.label }))} />
    } />
    <p className="text-xs leading-5 text-muted-foreground">{key === 'figure' ? '图片直接显示原图，图注单独显示。' :
      key === 'table' ? '表格按原图显示，保留行列和合并单元格。可在下方附加解析文字或已有译文。' :
      `仅调整${label}。原图取自 PDF，解析后内容可选字。打开翻译只显示已有译文。`}</p>
    <ImageDetailSwitch {...props} />
    <ResetComponents {...props} />
  </div>;
}

export function ReflowComponentList(props: SettingsProps) {
  return <div className="min-w-0 divide-y divide-border">
    {componentOptions.map(({ key }) => <div className="py-3" key={key}>
      <ComponentFields {...props} component={key} />
    </div>)}
    <div className="py-3"><ImageDetailSwitch {...props} /></div>
  </div>;
}

export function ReflowComponentMenu({ preferences, onChange }: SettingsProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [boundary, setBoundary] = useState<HTMLElement | null>(null);
  const display = reflowDisplayOptions(preferences);
  return <Popover onOpenChange={open => {
    if (open) setBoundary(trigger.current?.closest<HTMLElement>('[data-guide="reflow-reader"]') ?? null);
  }}>
    <PopoverTrigger asChild>
      <Button ref={trigger} type="button" size="sm" variant="outline" aria-label="重排组件设置"
        title="重排组件设置" className="reflow-component-trigger h-7 shrink-0 gap-1 px-2 text-xs">
        <SlidersHorizontal aria-hidden /><span className="reflow-component-label">组件</span>
      </Button>
    </PopoverTrigger>
    <PopoverContent viewportAligned align="start" collisionBoundary={boundary} collisionPadding={8} sticky="always"
      aria-label="阅读组件设置" className={cn(readerPlanPopover, 'w-[23rem] max-w-[var(--radix-popover-content-available-width)]')}>
      <h3 className="shrink-0 border-b px-1 pb-2 text-sm font-medium">阅读组件设置</h3>
      <div className={cn(readerPlanBody, 'px-1')} data-reader-config-scroll>
        <p className="text-xs leading-5 text-muted-foreground">图片直接显示原图。表格和图表默认显示原图，可切换到解析内容。标题默认显示文字。</p>
        <label className="mt-2 flex items-center justify-between gap-2 border-b pb-2 text-xs">正文逐句对照
          <Switch checked={display.original === 'sentences'}
            onCheckedChange={checked => onChange(withReflowDisplayOptions(preferences, checked ? 'sentences' : 'original', display.translation))} />
        </label>
        <ReflowComponentList preferences={preferences} onChange={onChange} />
      </div>
      <div className="flex shrink-0 justify-end border-t pt-2">
        <ResetComponents preferences={preferences} onChange={onChange} />
      </div>
    </PopoverContent>
  </Popover>;
}

function SizeSlider({ label, value, disabled, onChange, max }: {
  label: string; value: number; max: number; disabled: boolean; onChange: (value: number) => void;
}) {
  const percent = Math.min(max, Math.round(value * 100));
  return <div className="flex w-36 shrink-0 items-center gap-2">
    <input type="range" aria-label={label} aria-valuetext={`${percent}%`} min={50} max={max} step={1}
      disabled={disabled} value={percent} className="h-5 min-w-0 flex-1 cursor-pointer accent-primary disabled:opacity-40"
      onChange={event => onChange(Number(event.target.value) / 100)} />
    <Button type="button" variant="plain" size="xs" disabled={disabled}
      className="h-6 w-11 px-0 text-xs tabular-nums text-muted-foreground hover:text-primary"
      aria-label={`${label}恢复100%`} title="点击恢复 100%" onClick={() => onChange(1)}>{percent}%</Button>
  </div>;
}

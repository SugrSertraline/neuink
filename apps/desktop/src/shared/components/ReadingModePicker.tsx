import { ReaderConfigHeading, ReaderPlanOptions } from './ReaderChoice';
import { Switch } from '@/components/ui/switch';
import { SaveReaderLayout } from './SaveReaderLayout';
import { canHighlightPdfRegion, withReadingMode, readingMode, customModes, copyPdfMode, removePdfMode, type ReaderPreferences, type ReadingMode } from '@/shared/lib/readerPreferences';

export const readingModeLabels = { hover: '悬停速读', cards: '侧卡精读', focus: '专注阅读' };
export function modeName(value: ReadingMode) {
  return value.startsWith('custom:') ? value.slice(7) : readingModeLabels[value as keyof typeof readingModeLabels];
}

export function readingOptions(p: ReaderPreferences) {
  return [...Object.keys(readingModeLabels) as ReadingMode[], ...customModes(p)].map(value => ({ value, label: modeName(value) }));
}

export function ReadingModePicker({ value, onSelect, disabled, preferences, onChange }: {
  preferences: ReaderPreferences;
  onChange: (next: ReaderPreferences) => void;
  value: ReadingMode;
  onSelect: (mode: ReadingMode) => void;
  disabled?: boolean;
}) {
  const options = readingOptions(preferences);
  const hover = preferences.hoverPreviewEnabled ? '悬停预览片段'
    : canHighlightPdfRegion(preferences) && preferences.hoverPreviewShowRegion ? '悬停高亮片段' : '片段悬停已关闭';
  const gesture = preferences.segmentNoteOpenGesture === 'single' ? '单击打开侧卡' : 'Alt + 单击打开侧卡';
  return <>
    <ReaderPlanOptions label="PDF 阅读预设" {...{ options, value, onSelect, disabled }} actions={
      <SaveReaderLayout title="新建 PDF 阅读方案" initial={preferences} names={options.map(item => item.label)} active={value.startsWith("custom:") ? modeName(value) : undefined}
        onSave={(name, draft) => onChange(copyPdfMode(preferences, name, draft))} onRemove={() => onChange(removePdfMode(preferences, value))}>
        {(draft, update) => <>
          <ReaderPlanOptions label="起始方案" options={options} value={readingMode(draft)}
            onSelect={mode => update(withReadingMode(preferences, mode))} />
          <ReaderConfigHeading />
          <div className="grid gap-3 px-2">
            <label className="flex justify-between">单击打开侧卡<Switch checked={draft.segmentNoteOpenGesture === 'single'}
              onCheckedChange={on => update({ ...draft, segmentNoteOpenGesture: on ? 'single' : 'modifier' })} /></label>
            {([['hoverPreviewEnabled', '启用悬停预览'], ['showRegions', '显示片段区域'],
              ['inlineAnnotationHoverEnabled', '行内批注悬停'], ['paperReferenceHoverEnabled', '文内引用悬停']] as const)
              .map(([key, label]) => <label className="flex justify-between" key={key}>{label}
                <Switch checked={draft[key]} onCheckedChange={on => update({ ...draft, pdfMode: readingMode(draft), [key]: on })} />
              </label>)}
          </div>
        </>}
      </SaveReaderLayout>
    } />
    <p aria-live="polite" className="mt-1 shrink-0 px-1 text-xs text-muted-foreground">
      {hover}，{gesture}{value === 'focus' && ' · 暂藏已开的侧卡，退出后恢复'}{value.startsWith('custom:') && ' · 自动保存至本方案'}
    </p>
  </>;
}

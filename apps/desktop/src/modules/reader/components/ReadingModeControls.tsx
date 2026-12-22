import { useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ReaderChoice, readerChoiceButton, ReaderConfigHeading, readerPlanBody, readerPlanPopover } from '@/shared/components/ReaderChoice';
import { ReadingModePicker, modeName, readingOptions } from '@/shared/components/ReadingModePicker';
import { readingMode, withReadingMode, resetPdfMode, reflowPreviewOf, type ReaderPreferences } from '@/shared/lib/readerPreferences';
import { HoverPreviewToggle, ReaderPreviewControls } from '@/shared/components/ReaderPreviewControls';
import { PdfPreviewSizeControls } from './pdf-reader/PdfPreviewSizeControls';

export function ReadingModeControls({ preferences: stored, onChange, mode = 'pdf' }: {
  preferences: ReaderPreferences;
  onChange: (preferences: ReaderPreferences) => void;
  mode?: 'pdf' | 'reflow';
}) {
  const [, startTransition] = useTransition();
  const current = readingMode(stored);
  const pdf = mode === 'pdf';
  const preferences = pdf ? stored : { ...stored, ...reflowPreviewOf(stored) };
  const gesture = pdf ? preferences.segmentNoteOpenGesture : stored.reflowNoteOpenGesture ?? stored.segmentNoteOpenGesture;
  const enabled = pdf ? preferences.hoverPreviewEnabled : preferences.reflowHoverSourceEnabled;
  const update = (changes: Partial<ReaderPreferences>) => {
    if (pdf) onChange({ ...stored, pdfMode: current, ...changes });
    else if ('reflowHoverSourceEnabled' in changes || 'reflowNoteOpenGesture' in changes) onChange({ ...stored, ...changes });
    else onChange({ ...stored, reflowPreview: { ...reflowPreviewOf(stored), ...changes } });
  };
  const choose = (choice: typeof current) => {
    if (choice !== current) startTransition(() => onChange(withReadingMode(stored, choice)));
  };
  const trigger = <PopoverTrigger asChild>
    <Button aria-label={pdf ? '阅读方式' : '重排悬停设置'} title={pdf ? '配置当前 PDF 预设' : '重排悬停设置'}
      type="button" size={pdf ? 'xs' : 'sm'} variant={pdf ? 'ghost' : 'outline'} className={pdf ? readerChoiceButton : 'shrink-0 px-2 text-xs'}>
      <span className="max-w-24 truncate" aria-live="polite">{pdf ? modeName(current) : '悬停'}</span>
    </Button>
  </PopoverTrigger>;
  return <Popover>
    {pdf ? <ReaderChoice label="阅读方式" options={readingOptions(stored)} value={current} onChange={choose}>
      {trigger}
    </ReaderChoice> : trigger}
    <PopoverContent viewportAligned align="end" aria-label={pdf ? '阅读方式' : '重排悬停设置'} sideOffset={6}
      className={readerPlanPopover}>
      {pdf && <>
        <ReadingModePicker preferences={stored} onChange={onChange} value={current} onSelect={choose} />
        <ReaderConfigHeading />
      </>}
      {!pdf && <h3 className="shrink-0 border-b px-1 pb-2 text-sm font-medium">重排悬停设置</h3>}
      <div className={readerPlanBody} data-reader-config-scroll>
        <HoverPreviewToggle label={pdf ? '单击打开侧卡' : '单击打开片段卡片'} checked={gesture === 'single'}
          onClick={() => update(pdf ? { segmentNoteOpenGesture: gesture === 'single' ? 'modifier' : 'single' }
            : { reflowNoteOpenGesture: gesture === 'single' ? 'modifier' : 'single' })} />
        <p className="px-2 text-xs leading-5 text-muted-foreground">{pdf
          ? 'Alt + 单击可开关侧卡。图表单击定位，双击放大，表内文字可直接选择。'
          : '关闭后，点击片段边缘的卡片按钮或按住 Alt 单击。'}</p>
        {pdf && <HoverPreviewToggle label="显示片段区域" checked={preferences.showRegions}
          onClick={() => update({ showRegions: !preferences.showRegions })} />}
      <section className="grid gap-2 border-t border-border pt-2">
        <h3 className="px-2 text-xs font-medium">悬停与预览细节</h3>
        <section aria-label={mode === 'pdf' ? 'PDF 片段悬停' : '重排悬停'}>
          <p className="px-2 text-xs font-medium text-muted-foreground">{mode === 'pdf' ? 'PDF 片段' : '重排内容'}</p>
          <HoverPreviewToggle checked={enabled} label="启用悬停预览" onClick={() => update(
            mode === 'pdf' ? { hoverPreviewEnabled: !enabled } : { reflowHoverSourceEnabled: !enabled })} />
          <div className="ml-2 grid gap-0.5 border-l pl-2">
            <ReaderPreviewControls preferences={preferences} mode={mode} update={update} />
          </div>
        </section>
        {mode === 'pdf' && <PdfPreviewSizeControls preferences={preferences} onChange={onChange} />}
        <section aria-label="其他悬停" className="border-t pt-2">
          {mode === 'pdf' ? <HoverPreviewToggle checked={preferences.inlineAnnotationHoverEnabled}
            label="行内批注" onClick={() => update({ inlineAnnotationHoverEnabled: !preferences.inlineAnnotationHoverEnabled })} /> : null}
          <HoverPreviewToggle checked={preferences.paperReferenceHoverEnabled} label="文内引用悬停"
            onClick={() => update({ paperReferenceHoverEnabled: !preferences.paperReferenceHoverEnabled })} />
        </section>
      </section>
      </div>
      {pdf && <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 border-t pt-2">
        <Button type="button" size="xs" variant="ghost" className="text-muted-foreground"
          disabled={stored.pdfHoverPreviewFontSize === 100 && stored.pdfHoverPreviewSize === 100}
          onClick={() => onChange({ ...stored, pdfHoverPreviewFontSize: 100, pdfHoverPreviewSize: 100 })}>恢复默认大小</Button>
        {!current.startsWith('custom:') && <Button size="xs" type="button" variant="outline"
          onClick={() => onChange(resetPdfMode(stored))}>恢复本档默认</Button>}
      </div>}
    </PopoverContent>
  </Popover>;
}

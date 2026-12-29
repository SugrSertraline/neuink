import { taskId } from '@/shared/lib/modelRouting';
import { ReadingModePicker } from '@/shared/components/ReadingModePicker';
import { readingMode, withReadingMode, type ReaderPreferences } from '@/shared/lib/readerPreferences';
import type { SettingsPanelLayoutProps } from './SettingsPanelLayout';
import { SettingsPage, SettingsGroup, SettingsServiceSection, SettingSwitch, SettingCheckbox } from './SettingsPrimitives';
import { ReaderPreviewControls } from '@/shared/components/ReaderPreviewControls';

export function ReaderSettingsSection({ props }: { props: SettingsPanelLayoutProps }) {
  const p = props.readerPreferences;
  const foldModel = props.settings.profiles.find(profile => profile.id === taskId(props.settings, 'folds'));
  const foldSource = props.modelsUnavailable ? '模型配置尚未就绪' : foldModel?.name ?? '未配置阅读详略模型';
  const update = (patch: Partial<ReaderPreferences>) => props.onReaderPreferencesChange({ ...p, pdfMode: readingMode(p), ...patch });
  return <SettingsPage tab="reader" title="阅读与批注" description="选择常用的阅读方式，阅读中也可以从工具栏切换。">
    <SettingsGroup id="reader-mode" title="PDF 阅读预设" description="每档分别保存悬停、侧卡与区域显示设置。重排视图从左侧单独打开。">
      <ReadingModePicker preferences={p} onChange={props.onReaderPreferencesChange} value={readingMode(p)} onSelect={mode => props.onReaderPreferencesChange(withReadingMode(p, mode))} />
      <SettingSwitch id="reader-open-note" label="单击打开侧卡" description="仅用于当前 PDF 方案。Alt + 单击可开关侧卡，双击图表放大。分屏仅定位时单击只联动对侧。"
        checked={p.segmentNoteOpenGesture === 'single'} onCheckedChange={enabled => update({ segmentNoteOpenGesture: enabled ? 'single' : 'modifier' })} />
      <SettingSwitch id="reader-open-pdf" label="打开条目时直接阅读" description="关闭后先显示条目概览。" checked={p.openEntryPdfByDefault ?? true} onCheckedChange={openEntryPdfByDefault => update({ openEntryPdfByDefault })} />
    </SettingsGroup>
    <SettingsGroup title="悬停与预览细节">
      <SettingSwitch id="reader-preview" label="PDF 片段悬停" description="悬停时预览下方选中的内容。侧卡精读和自定义方案也支持只高亮片段。" checked={p.hoverPreviewEnabled} onCheckedChange={hoverPreviewEnabled => update({ hoverPreviewEnabled })} />
      <section data-setting-id="reader-preview-content" tabIndex={-1} aria-label="片段预览内容">
        <div data-setting-id="reader-sentence-hover" tabIndex={-1} className="grid gap-1 border-l pl-2 [&>label]:pr-0 [&>section]:pr-0">
          <ReaderPreviewControls preferences={p} mode="pdf" update={update} />
        </div>
      </section>
      <SettingSwitch id="reader-inline-annotation-hover" label="行内批注" description="悬停在选区批注上时预览原文和批注，独立于片段悬停。" checked={p.inlineAnnotationHoverEnabled} onCheckedChange={inlineAnnotationHoverEnabled => update({ inlineAnnotationHoverEnabled })} />
      <SettingSwitch id="reader-paper-reference-hover" label="文内引用悬停" description="悬停预览参考文献和图表，关闭后仍可点击定位。" checked={p.paperReferenceHoverEnabled} onCheckedChange={paperReferenceHoverEnabled => update({ paperReferenceHoverEnabled })} />
      <SettingSwitch id="reader-reflow-gesture" label="重排单击打开片段卡片" description="独立于 PDF 阅读方案。关闭后可点击片段边缘的按钮或按住 Alt 单击。"
        checked={(p.reflowNoteOpenGesture ?? p.segmentNoteOpenGesture) === 'single'}
        onCheckedChange={enabled => update({ reflowNoteOpenGesture: enabled ? 'single' : 'modifier' })} />
      <SettingSwitch id="reader-reflow-preview" label="重排悬停预览" description="预览内容在重排视图的工具栏中单独配置。" checked={p.reflowHoverSourceEnabled} onCheckedChange={reflowHoverSourceEnabled => update({ reflowHoverSourceEnabled })} />
    </SettingsGroup>
    <SettingsGroup title="片段与侧卡">
          <SettingSwitch id="reader-regions" label="默认显示 PDF 分段框" description="显示 PDF 上解析得到的分段区域框。" checked={p.showRegions} onCheckedChange={showRegions => update({ showRegions })} />
          <section className="settings-subsection" data-setting-id="reader-close-overlay" tabIndex={-1}>
            <h4 className="settings-subheading">关闭侧卡</h4>
            <p className="text-xs leading-5 text-muted-foreground">可同时启用；有未保存内容时仍保留保存保护。</p>
            <SettingCheckbox label="点击空白处关闭" checked={p.closeSegmentOverlayOnBlankClick} onCheckedChange={closeSegmentOverlayOnBlankClick => update({ closeSegmentOverlayOnBlankClick })} />
            <SettingCheckbox label="再次点击当前片段关闭" checked={p.closeSegmentOverlayOnSameSegmentClick} onCheckedChange={closeSegmentOverlayOnSameSegmentClick => update({ closeSegmentOverlayOnSameSegmentClick })} />
          </section>
    </SettingsGroup>
    <SettingsGroup title="重排阅读">
      <SettingsServiceSection title="文本折叠" status={p.autoGenerateFolds ? '自动生成' : '手动生成'} description="重排正文的精简、要点、结论和主题">
        <SettingSwitch id="reader-auto-fold" label="打开重排版时自动生成阅读详略" description={'开启后会把新增或有变化的正文发送给模型，并补齐各层译文。当前模型 · ' + foldSource}
          disabled={!p.autoGenerateFolds && !foldModel} checked={p.autoGenerateFolds ?? false} onCheckedChange={autoGenerateFolds => update({ autoGenerateFolds })} />
      </SettingsServiceSection>
    </SettingsGroup>
  </SettingsPage>;
}

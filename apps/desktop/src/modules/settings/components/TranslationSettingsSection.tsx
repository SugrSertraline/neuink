import { useState } from 'react';
import type { SelectionTranslationSettings as Service } from '@/shared/ipc/selectionTranslationApi';
import type { SettingsPanelLayoutProps } from './SettingsPanelLayout';
import { SettingsPage, SettingsGroup, SettingsServiceSection, SettingSwitch, SettingCheckbox } from './SettingsPrimitives';
import { SelectionTranslationSettings } from './SelectionTranslationSettings';
import { TranslationSourcesSettings } from './TranslationSourcesSettings';
import { Button } from '@/components/ui/button';

const TRANSLATION_TYPES = [
  ['paragraph', '段落'], ['heading', '标题'], ['table', '表格'], ['math', '公式'], ['figure', '图片'], ['code', '代码'],
  ['list', '列表'], ['page_header', '页眉'], ['page_footer', '页脚'], ['page_number', '页码'], ['aside_text', '侧栏文字'], ['page_footnote', '脚注']
] as const;

export function TranslationSettingsSection({ props }: { props: SettingsPanelLayoutProps }) {
  const [services, setServices] = useState<Service[]>([]);
  const p = props.readerPreferences;
  const automation = props.translationAutomation;
  return <SettingsPage tab="translation" title="翻译" description="选择翻译服务或大模型，设置自动翻译与场景偏好。">
    <TranslationSourcesSettings active={props.activeSettingsTab === 'translation'} profiles={props.settings.profiles}
      defaultProfileId={props.settings.translation_profile_id} unavailable={props.modelsUnavailable}
      providers={services.filter(service => service.has_key).map(service => service.provider)} models={props.settings}>
    {(selection, document, ready) => <>

    <SelectionTranslationSettings onServices={setServices} active={props.activeSettingsTab === 'translation'} modelConnections={
      <SettingsServiceSection collapsible id="translation-model-connections" title="大模型连接" description="使用“模型与助手”中已保存的连接"
        status={props.modelsUnavailable ? '尚未就绪' : props.settings.profiles.length ? `已配置 ${props.settings.profiles.length} 个` : '未配置'}>
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">{props.modelsUnavailable ? <p className="text-xs text-muted-foreground">模型配置尚未就绪，请在“模型与助手”中查看加载状态或重试。</p>
          : props.settings.profiles.length ? <ul aria-label="可用于翻译的大模型连接" className="divide-y divide-border">
            {props.settings.profiles.map(profile => <li key={profile.id} className="min-w-0 py-2 first:pt-0">
              <p className="truncate text-[13px] font-medium" title={profile.name}>{profile.name}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground" title={profile.model}>{profile.model}</p>
            </li>)}
          </ul> : <p className="text-xs text-muted-foreground">还没有大模型连接，可前往“模型与助手”添加。</p>}
        <div className="flex shrink-0 items-center gap-2">
          <Button size="xs" variant="outline" onClick={() => props.onSetActiveSettingsTab('models')}>配置大模型连接</Button>
        </div></div>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">连接和 API Key 与系统模型配置共用。配置后，可以跟随任务分类或单独指定。</p>
      </SettingsServiceSection>
    } />
    <SettingsGroup title="自动翻译">
      <SettingSwitch id="translation-selection" label="选中文字后自动翻译" description={!ready ? '翻译来源尚未就绪' : selection ? '选中文字 → ' + selection : '请先选择可用的选区翻译来源。'} disabled={!selection && !p.autoTranslateTextSelection} checked={p.autoTranslateTextSelection}
        onCheckedChange={autoTranslateTextSelection => props.onReaderPreferencesChange({ ...p, autoTranslateTextSelection })} />
      <SettingSwitch id="translation-auto" label="解析后自动翻译 PDF" description={!ready || props.workspaceSettingsUnavailable ? '翻译设置尚未就绪' : document ? '解析成功 → ' + document + ' · 英译中' : '请先选择可用的整篇翻译来源。'} checked={automation.auto_translate_pdf}
        disabled={props.workspaceSettingsUnavailable || (!document && !automation.auto_translate_pdf)}
        onCheckedChange={auto_translate_pdf => props.onTranslationAutomationChange({ ...automation, auto_translate_pdf,
          segment_types: auto_translate_pdf && !automation.segment_types.length ? ['paragraph', 'heading'] : automation.segment_types })} />
      <div className="settings-connections mt-2">
      <SettingsServiceSection id="translation-content" title="自动翻译范围" status={props.workspaceSettingsUnavailable ? '尚未就绪' : automation.segment_types.length + ' 项'}>
        {!props.workspaceSettingsUnavailable && <>
        <p className="mb-2 text-xs text-muted-foreground">仅用于解析后的自动翻译，至少保留一项。</p>
        <div className="settings-checkbox-grid">{TRANSLATION_TYPES.map(([value, label]) => <SettingCheckbox key={value} label={label}
          disabled={props.workspaceSettingsUnavailable || (automation.segment_types.length === 1 && automation.segment_types.includes(value))} checked={automation.segment_types.includes(value)}
          onCheckedChange={checked => props.onTranslationAutomationChange({ ...automation, segment_types: checked ? [...automation.segment_types, value] : automation.segment_types.filter(type => type !== value) })} />)}</div>
        {!automation.segment_types.length && <p role="status" className="mt-2 text-xs text-warning">至少选择一种内容类型，否则不会启动自动翻译。</p>}
        </>}
      </SettingsServiceSection>
      </div>
    </SettingsGroup>
    </>}
    </TranslationSourcesSettings>
  </SettingsPage>;
}

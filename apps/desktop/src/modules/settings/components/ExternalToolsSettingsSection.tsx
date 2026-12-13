import { SettingsPage } from './SettingsPrimitives';
import { SciverseSettingsSection } from '@/modules/sciverse/components/SciverseSettingsSection';
import { ResearchSettingsSection } from './ResearchSettingsSection';
import { RerankSettingsSection } from './RerankSettingsSection';
import { VisualSettingsSection } from './VisualSettingsSection';
import { ModelAccessSettings } from './ModelAccessSettings';
import { ResearchComponentSettings } from './ResearchComponentSettings';

import { AgentToolRuntimeSection } from './AgentSettingsSection';
import { ADVANCED_ASSISTANT_SETTINGS_VISIBLE } from '../settingsCatalog';
import type { SettingsPanelLayoutProps } from './SettingsPanelLayout';

export function ExternalToolsSettingsSection({
  props
}: {
  props: SettingsPanelLayoutProps;
}) {
  const active = props.activeSettingsTab === 'external-tools';

  return (
    <>
    <SettingsPage tab="index" title="检索与索引" description="管理资料库的文本、图像检索和结果重排。">
      <ModelAccessSettings active={props.activeSettingsTab === 'index'} root={props.workspaceRoot ?? ''} />
      <VisualSettingsSection active={props.activeSettingsTab === 'index'} root={props.workspaceRoot ?? ''} />
      <RerankSettingsSection active={props.activeSettingsTab === 'index'} />
    </SettingsPage>
    <SettingsPage tab="external-tools" title="搜索与研究" description="管理论文搜索、网页搜索与深度研究组件。">
        <ResearchSettingsSection active={active}>
          <SciverseSettingsSection active={active} />
          <ResearchComponentSettings active={active} workspaceRoot={props.workspaceRoot} />
        </ResearchSettingsSection>
        {ADVANCED_ASSISTANT_SETTINGS_VISIBLE && <fieldset data-setting-id="tools-mcp" tabIndex={-1} disabled={props.runtimeUnavailable} className="min-w-0"><AgentToolRuntimeSection
          runtimeSettings={props.runtimeSettings}
          onUpdateRuntimeSettings={props.onUpdateRuntimeSettings}
        /></fieldset>}
    </SettingsPage>
    </>
  );
}

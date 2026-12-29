import { SettingsPage } from './SettingsPrimitives';
import { SciverseSettingsSection } from '@/modules/sciverse/components/SciverseSettingsSection';
import { ResearchSettingsSection } from './ResearchSettingsSection';
import { RerankSettingsSection } from './RerankSettingsSection';
import { RetrievalDiagnosticsSetting } from './RetrievalDiagnosticsSetting';
import { VisualSettingsSection } from './VisualSettingsSection';
import { ModelAccessSettings } from './ModelAccessSettings';
import { QuickIndexSettings } from './QuickIndexSettings';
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
  const tab = props.activeSettingsTab;
  const root = props.workspaceRoot ?? '';

  return (
    <>
    <SettingsPage tab="index" id="index-quick" title="检索与索引" description="关键词搜索无需配置。想用自己的话查找相关段落，建议开启语义搜索。">
      {tab === 'index' && <QuickIndexSettings key={root} root={root} onConfigure={props.onSetActiveSettingsTab} />}
      <RetrievalDiagnosticsSetting active={tab === 'index'} root={root} />
    </SettingsPage>
    <SettingsPage tab="index-text" title="文本模型" description="用于语义搜索。更换模型后需要更新文本索引。">
      <ModelAccessSettings active={tab === 'index-text'} root={root} />
    </SettingsPage>
    <SettingsPage tab="index-visual" title="图像模型" description="按内容查找 PDF 页面和图表。未启用时仍可搜索文本。">
      <VisualSettingsSection active={tab === 'index-visual'} root={root} />
    </SettingsPage>
    <SettingsPage tab="index-rerank" title="结果重排" description="按相关程度对候选结果再次排序。模型不可用时保留原始顺序。">
      <RerankSettingsSection active={tab === 'index-rerank'} />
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

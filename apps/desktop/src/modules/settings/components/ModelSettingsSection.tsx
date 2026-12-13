import { AssistantDebugSetting } from './AssistantDebugSetting';
import { LocalAgentSettingsSection } from './LocalAgentSettingsSection';
import { CheckCircle2, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SettingsGroup, SettingsPage } from './SettingsPrimitives';
import { TaskModelSetting, modelUsage } from './TaskModelSetting';
import { ModelProfileEditor } from './ModelProfileEditor';
import type { SettingsPanelLayoutProps } from './SettingsPanelLayout';
import { useModelProfileRecovery } from '../useModelProfileRecovery';

export function ModelSettingsSection({ props }: { props: SettingsPanelLayoutProps }) {
  const modelEditor = useModelProfileRecovery(props);
  const setProfileEditorOpen = modelEditor.setOpen;
  const [deleteConfirmProfile, setDeleteConfirmProfile] =
    useState<SettingsPanelLayoutProps['editingProfile']>(null);
  const { busy, settings, profileTestStates, formatContextLength, onNewProfile,
    onProviderPresetSelect, onTestProfile, onDeleteProfile } = props;

  return (
            <>
            <SettingsPage tab="agents" title="Agent 与权限" description="管理本地 Agent、操作授权和调试信息。">
              <LocalAgentSettingsSection active={props.activeSettingsTab === 'agents'} workspaceRoot={props.workspaceRoot} />
              <AssistantDebugSetting />
            </SettingsPage>
            <SettingsPage tab="models" title="模型与助手" description="先添加连接，再按任务分配模型。对话中临时切换只影响当前会话。">
                <SettingsGroup title="默认模型">
                  <TaskModelSetting props={props} />
                  <Button size="sm" variant="ghost" onClick={() => props.onSetActiveSettingsTab('translation')}>设置翻译来源 →</Button>
                </SettingsGroup>
                <SettingsGroup id="models-connections" title="自定义大模型配置" action={
                  <Button disabled={props.modelsUnavailable || taskBusy(props)} size="sm" type="button" variant="outline" onClick={() => {
                    onNewProfile();
                    setProfileEditorOpen(true);
                  }}>
                    <Plus />
                    新增配置
                  </Button>}>
    
                <div data-setting-id="models-advanced" tabIndex={-1} className="settings-model-list" role="list" aria-label="模型连接列表">
                  {!props.modelsUnavailable && settings.profiles.length === 0 && <p className="py-6 text-sm text-muted-foreground">还没有模型连接，点击“新增配置”开始。</p>}
                  {settings.profiles.map(profile => {
                    const testState = profileTestStates[profile.id];
                    return <div className="settings-model-row" role="listitem" key={profile.id}>
                      <div className="min-w-0">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="min-w-0 truncate text-[13px] font-semibold" title={profile.name}>{profile.name}</span>
                          <span className="flex flex-wrap gap-1">
                            {modelUsage(props, profile.id).map(label => <Badge key={label} variant="secondary">{label}</Badge>)}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs" title={profile.model}>{profile.model}</p>
                        <p className="mt-1 truncate text-xs text-muted-foreground" title={profile.base_url}>{profile.base_url}</p>
                      </div>
                      <div className="settings-model-meta text-xs text-muted-foreground">
                        <span>{profile.api_protocol === 'anthropic' ? 'Anthropic' : profile.api_protocol === 'google' ? 'Gemini' : 'OpenAI 兼容'}</span>
                        <span>上下文 {formatContextLength(profile.max_context_length ?? undefined).replace(/\s*ctx$/, '')}{profile.max_output_tokens ? ` · 输出 ${formatContextLength(profile.max_output_tokens).replace(/\s*ctx$/, '')}` : ''}</span>
                      </div>
                      <div className="settings-model-actions">
                        <Button disabled={props.modelsUnavailable || taskBusy(props)} size="sm" variant="outline" title={`编辑 ${profile.name}`} onClick={() => {
                          onProviderPresetSelect(`__profile__${profile.id}`); setProfileEditorOpen(true);
                        }}><Pencil />编辑</Button>
                        <Button className={profileTestButtonClassName(testState?.status)} disabled={props.modelsUnavailable || taskBusy(props) || testState?.status === 'testing'}
                          size="sm" variant="outline" title={testState?.message ?? `测试 ${profile.name}`} onClick={() => onTestProfile(profile)}>
                          {testState?.status === 'testing' ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}{profileTestButtonLabel(testState?.status)}
                        </Button>
                        <Button disabled={props.modelsUnavailable || taskBusy(props)} size="icon-sm" variant="ghost" className="text-muted-foreground hover:text-destructive"
                          aria-label={`删除模型配置 ${profile.name}`} title="删除配置" onClick={() => setDeleteConfirmProfile(profile)}><Trash2 /></Button>
                      </div>
                      {testState?.status === 'error' && testState.message && <p role="status" className="settings-model-error text-xs text-destructive">{testState.message}</p>}
                    </div>;
                  })}
                </div>

                </SettingsGroup>
                <ModelProfileEditor props={props} open={modelEditor.open} onOpenChange={modelEditor.onOpenChange}
                  recovery={modelEditor.recovery} onSaved={modelEditor.saved} onDiscard={modelEditor.saved} />
                {modelEditor.dialog}
    
                <Dialog open={Boolean(deleteConfirmProfile)} onOpenChange={(open) => {
                  if (!open) {
                    setDeleteConfirmProfile(null);
                  }
                }}>
                  <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                      <DialogTitle>删除模型配置</DialogTitle>
                      <DialogDescription>
                        确认删除“{deleteConfirmProfile?.name}”？引用该连接的任务和翻译需要重新选择模型，不会自动切换。
                        {deleteConfirmProfile && modelUsage(props, deleteConfirmProfile.id).length > 0 &&
                          <span className="mt-2 block">当前用于{modelUsage(props, deleteConfirmProfile.id).join('、')}。</span>}
                      </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="sm:justify-center">
                      <Button disabled={busy} size="sm" type="button" variant="outline" onClick={() => setDeleteConfirmProfile(null)}>
                        取消
                      </Button>
                      <Button
                        disabled={busy || !deleteConfirmProfile}
                        size="sm"
                        type="button"
                        variant="destructive"
                        onClick={() => {
                          const profileId = deleteConfirmProfile?.id;
                          if (!profileId) {
                            return;
                          }
                          void Promise.resolve(onDeleteProfile(profileId)).then(() => setDeleteConfirmProfile(null));
                        }}
                      >
                        <Trash2 />
                        删除
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
            </SettingsPage>
            </>
  );
}

function profileTestButtonLabel(status: 'error' | 'idle' | 'success' | 'testing' | undefined) {
  if (status === 'testing') {
    return '测试中';
  }
  if (status === 'success') {
    return '测试通过';
  }
  if (status === 'error') {
    return '测试未通过';
  }
  return '测试连接';
}

function profileTestButtonClassName(status: 'error' | 'idle' | 'success' | 'testing' | undefined) {
  if (status === 'success') {
    return 'border-success-border bg-success-surface text-success hover:bg-success-surface';
  }
  if (status === 'error') {
    return 'border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/20';
  }
  if (status === 'testing') {
    return 'border-warning-border bg-warning-surface text-warning';
  }
  return '';
}

function taskBusy(props: SettingsPanelLayoutProps) { return props.busy || props.modelMutationBusy; }

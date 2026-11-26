import { useEffect, useMemo, useState } from 'react';
import {
  formatCacheTime,
  formatContextLength,
  mergeModelPresets,
  mergeRemoteModelPreset,
  normalizeBaseUrl,
  readModelCatalogCache,
  sameBaseUrl,
  writeModelCatalogCache
} from '../modelCatalog';
import {
  ADVANCED_ASSISTANT_SETTINGS_VISIBLE,
  readSettingsTab,
  rememberSettingsTab,
  visibleSettingsTab,
  type SettingsNavigationTarget,
  type SettingsTab
} from '../settingsCatalog';
import { useSettingsAutosave } from '../useSettingsAutosave';
import { useWorkspaceSelection, type WorkspaceChangeCallbacks } from '../useWorkspaceSelection';
import { formatPathForDisplay } from '../workspaceSelection';
import type { ModelCatalogCache } from '../modelCatalog';
import { WorkspaceSelectionDialog } from './WorkspaceSelectionDialog';

import { useToast } from '@/shared/hooks/useToast';
import {
  clearLlmSettings,
  deleteLlmProfile,
  getLlmSettings,
  loadAgentRuntimeSettings,
  openPathInFileManager,
  resolveLlmApiProtocol,
  saveAgentRuntimeSettings,
  saveLlmSettings,
  setTaskLlmProfile,
  type LlmApiProtocol,
  type LlmProfile,
  type LlmSettingsState
} from '@/shared/ipc/assistantApi';
import {
  forgetRecentWorkspace,
  getWorkspaceSettings,
  updateTranslationAutomationSettings,
  type TranslationAutomationSettings,
  type WorkspaceSettings
} from '@/shared/ipc/workspaceApi';
import {
  equalAgentRuntimeSettings,
  normalizeAgentRuntimeSettings,
  readAgentRuntimeSettings
} from '@/shared/lib/agentRuntimeSettings';
import { equalReaderPreferences, type ReaderPreferences } from '@/shared/lib/readerPreferences';
import type { AppThemePreset, AppThemePresetId } from '@/shared/lib/themePresets';
import type { UiScale } from '@/shared/lib/uiScale';
import type { AgentProfile, AgentRuntimeSettings } from '@/shared/types/agentRuntime';

import { listOpenAiCompatibleModels } from '../../assistant/sdk/provider';
import { ModelConnectionTestDialog } from './ModelConnectionTestDialog';
import { PROVIDER_PRESETS, type ModelPreset, type ProviderPreset } from './providerPresets';
import { SettingsPanelLayout, type SettingsPanelLayoutProps } from './SettingsPanelLayout';

type SettingsPanelProps = WorkspaceChangeCallbacks & {
  navigationTarget?: SettingsNavigationTarget;
  onBack?: () => void;
  onOpenMineruClientGuide: () => void;
  parserEndpoint: string;
  parserApiKey: string;
  readerPreferences: ReaderPreferences;
  themePreset: AppThemePresetId;
  themePresets: AppThemePreset[];
  uiScale: UiScale;
  onParserEndpointChange: (value: string) => void;
  onParserApiKeyChange: (value: string) => void;
  onReaderPreferencesChange: (preferences: ReaderPreferences) => void;
  onSettingsChanged?: (settings: LlmSettingsState) => void;
  onThemePresetChange: (value: AppThemePresetId) => void;
  onUiScaleChange: (value: UiScale) => void;
  workspaceRoot?: string | null;
};

type ProfileTestState = {
  message?: string;
  status: 'error' | 'idle' | 'success' | 'testing';
};


const DEFAULT_TRANSLATION_AUTOMATION: TranslationAutomationSettings = {
  auto_translate_pdf: false,
  segment_types: [
    'paragraph', 'heading', 'table', 'math', 'figure', 'code', 'list',
    'page_header', 'page_footer', 'page_number', 'aside_text', 'page_footnote'
  ]
};


export function SettingsPanel({
  navigationTarget,
  onBack,
  onOpenMineruClientGuide,
  parserEndpoint,
  parserApiKey,
  readerPreferences,
  themePreset,
  themePresets,
  uiScale,
  onParserEndpointChange,
  onParserApiKeyChange,
  onReaderPreferencesChange,
  onResetWorkspaceRoot,
  onBeforeWorkspaceChange,
  onCreateWorkspaceRoot,
  onSettingsChanged,
  onThemePresetChange,
  onUiScaleChange,
  onSwitchWorkspaceRoot,
  workspaceRoot
}: SettingsPanelProps) {
  const { notify } = useToast();
  const notifyFailure = (title: string, caught: unknown) => {
    notify({
      tone: 'danger',
      title,
      description: caught instanceof Error ? caught.message : String(caught)
    });
  };
  const sidebarMode = Boolean(onBack);
  const [settings, setSettings] = useState<LlmSettingsState>({
    assistant_profile: null,
    assistant_profile_id: null,
    image_summary_profile: null,
    image_summary_profile_id: null,
    profiles: [],
    translation_profile: null,
    translation_profile_id: null
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('http://localhost:11434/v1');
  const [apiProtocol, setApiProtocol] = useState<LlmApiProtocol>('openai_compatible');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [maxContextLength, setMaxContextLength] = useState('8192');
  const [temperature, setTemperature] = useState('0.2');
  const [topP, setTopP] = useState('');
  const [maxOutputTokens, setMaxOutputTokens] = useState('');
  const [busy, setBusy] = useState(false);
  const [modelCatalogCache, setModelCatalogCache] = useState<ModelCatalogCache>(() =>
    readModelCatalogCache()
  );
  const [customParserEndpoint, setCustomParserEndpoint] = useState(parserEndpoint);
  const [customParserApiKey, setCustomParserApiKey] = useState(parserApiKey);
  const [savedParserEndpoint, setSavedParserEndpoint] = useState(parserEndpoint);
  const [savedParserApiKey, setSavedParserApiKey] = useState(parserApiKey);
  const [draftReaderPreferences, setDraftReaderPreferences] = useState(readerPreferences);
  const [savedReaderPreferences, setSavedReaderPreferences] = useState(readerPreferences);
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings | null>(null);
  const {
    workspaceBusy, pendingWorkspaceAction, chooseWorkspaceFolder, inspectAndOpenRecentWorkspace,
    confirmWorkspaceAction, resetWorkspaceRoot, cancelWorkspaceAction
  } = useWorkspaceSelection({
    onBeforeWorkspaceChange, onSwitchWorkspaceRoot, onCreateWorkspaceRoot, onResetWorkspaceRoot,
    onWorkspaceSettingsChanged: setWorkspaceSettings,
    onFailure: notifyFailure
  });
  const [translationAutomation, setTranslationAutomation] = useState<TranslationAutomationSettings>(
    DEFAULT_TRANSLATION_AUTOMATION
  );
  const [profileTestStates, setProfileTestStates] = useState<Record<string, ProfileTestState>>({});
  const [connectionTestProfile, setConnectionTestProfile] = useState<LlmProfile | null>(null);

  const [modelsReady, setModelsReady] = useState(false);
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [runtimeReady, setRuntimeReady] = useState(false);
  const [loadErrors, setLoadErrors] = useState<Record<string, string>>({});
  const [reloadModels, setReloadModels] = useState(0);
  const [reloadWorkspace, setReloadWorkspace] = useState(0);
  const [reloadRuntime, setReloadRuntime] = useState(0);
  const loadFailed = (key: string, error: unknown) => setLoadErrors(current => ({ ...current, [key]: error instanceof Error ? error.message : String(error) }));
  const clearLoadError = (key: string) => setLoadErrors(current => { const next = { ...current }; delete next[key]; return next; });
  const [savedTranslationAutomation, setSavedTranslationAutomation] = useState(DEFAULT_TRANSLATION_AUTOMATION);
  const [draftAssistantProfileId, setDraftAssistantProfileId] = useState<string | null>(null);
  const [draftTranslationProfileId, setDraftTranslationProfileId] = useState<string | null>(null);
  const [draftImageSummaryProfileId, setDraftImageSummaryProfileId] = useState<string | null>(null);
  const [draftAgentRuntimeSettings, setDraftAgentRuntimeSettings] = useState<AgentRuntimeSettings>(() =>
    readAgentRuntimeSettings()
  );
  const [savedAgentRuntimeSettings, setSavedAgentRuntimeSettings] = useState<AgentRuntimeSettings>(() =>
    readAgentRuntimeSettings()
  );
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(
    draftAgentRuntimeSettings.subagents[0]?.id ?? null
  );
  const [activeSettingsTab, setActiveSettingsTab] = useState<SettingsTab>(readSettingsTab);
  useEffect(() => rememberSettingsTab(activeSettingsTab), [activeSettingsTab]);
  const editingProfile = useMemo(
    () => settings.profiles.find((profile) => profile.id === editingId) ?? null,
    [editingId, settings.profiles]
  );
  const providerPreset = useMemo(
    () => PROVIDER_PRESETS.find((preset) => sameBaseUrl(preset.baseUrl, baseUrl)) ?? null,
    [baseUrl]
  );
  const modelCatalogKey = normalizeBaseUrl(baseUrl);
  const cachedModelCatalog = modelCatalogCache[modelCatalogKey] ?? null;
  const modelPresets =
    cachedModelCatalog?.models.length ? cachedModelCatalog.models : providerPreset?.models ?? [];
  const effectiveParserEndpoint = customParserEndpoint.trim();

  useEffect(() => {
    let cancelled = false;
    setModelsReady(false);
    clearLoadError('models');
    void getLlmSettings().then(nextSettings => {
      if (cancelled) return;
      applySettings(nextSettings);
      const target = nextSettings.profiles[0];
      if (target) { fillForm(target); setEditingId(null); }
      setModelsReady(true);
    }).catch(error => { if (!cancelled) loadFailed('models', error); });
    return () => { cancelled = true; };
  }, [reloadModels]);

  useEffect(() => {
    let cancelled = false;
    setWorkspaceReady(false);
    clearLoadError('workspace');
    void getWorkspaceSettings().then(nextSettings => {
      if (cancelled) return;
      setWorkspaceSettings(nextSettings);
      const automation = nextSettings.translation_automation ?? DEFAULT_TRANSLATION_AUTOMATION;
      setTranslationAutomation(automation);
      setSavedTranslationAutomation(automation);
      setWorkspaceReady(true);
    }).catch(error => { if (!cancelled) loadFailed('workspace', error); });
    return () => { cancelled = true; };
  }, [reloadWorkspace]);

  useEffect(() => {
    const currentRoot = workspaceRoot ?? workspaceSettings?.root ?? '';
    setRuntimeReady(false);
    clearLoadError('runtime');
    if (!currentRoot || !ADVANCED_ASSISTANT_SETTINGS_VISIBLE) return;
    let cancelled = false;
    void loadAgentRuntimeSettings(currentRoot)
      .then((workspaceRuntimeSettings) => {
        if (cancelled) {
          return;
        }
        const nextSettings = normalizeAgentRuntimeSettings(workspaceRuntimeSettings ?? readAgentRuntimeSettings());
        setDraftAgentRuntimeSettings(nextSettings);
        setSavedAgentRuntimeSettings(nextSettings);
        setRuntimeReady(true);
      })
      .catch(error => { if (!cancelled) loadFailed('runtime', error); });
    return () => {
      cancelled = true;
    };
  }, [workspaceRoot, workspaceSettings?.root, reloadRuntime]);

  useEffect(() => {
    setCustomParserEndpoint(parserEndpoint);
    setSavedParserEndpoint(parserEndpoint);
  }, [parserEndpoint]);

  useEffect(() => {
    setCustomParserApiKey(parserApiKey);
    setSavedParserApiKey(parserApiKey);
  }, [parserApiKey]);

  const parserEndpointSave = useSettingsAutosave({
    recovery: { id: 'parser-endpoint', label: 'MinerU 解析地址', targetId: 'parser-service', restore: setCustomParserEndpoint },
    closeScope: 'settings',
    value: customParserEndpoint, savedValue: savedParserEndpoint, equal: Object.is, delay: 500,
    save: onParserEndpointChange, onSaved: setSavedParserEndpoint
  });
  const parserKeySave = useSettingsAutosave({
    recovery: { id: 'parser-key', label: 'MinerU 解析密钥', targetId: 'parser-service', secret: true, restore: setCustomParserApiKey },
    closeScope: 'settings',
    value: customParserApiKey, savedValue: savedParserApiKey, equal: Object.is, delay: 500,
    save: onParserApiKeyChange, onSaved: setSavedParserApiKey
  });

  useEffect(() => {
    setDraftReaderPreferences(readerPreferences);
    setSavedReaderPreferences(readerPreferences);
  }, [readerPreferences]);

  useEffect(() => {
    setSelectedAgentId((current) =>
      draftAgentRuntimeSettings.subagents.some((agent) => agent.id === current)
        ? current
        : draftAgentRuntimeSettings.subagents[0]?.id ?? null
    );
  }, [draftAgentRuntimeSettings]);

  const runtimeRoot = workspaceRoot ?? workspaceSettings?.root ?? '';
  const readerSave = useSettingsAutosave({
    recovery: { id: 'reader-preferences', label: '阅读偏好', targetId: 'reader-preview', restore: setDraftReaderPreferences },
    closeScope: 'settings', delay: 0,
    value: draftReaderPreferences, savedValue: savedReaderPreferences, equal: equalReaderPreferences,
    save: onReaderPreferencesChange, onSaved: setSavedReaderPreferences
  });
  const runtimeSave = useSettingsAutosave({
    recovery: { id: 'agent-runtime', label: '助手与工具配置', targetId: 'agent-main', restore: setDraftAgentRuntimeSettings },
    closeScope: 'settings',
    value: draftAgentRuntimeSettings, savedValue: savedAgentRuntimeSettings, equal: equalAgentRuntimeSettings,
    enabled: ADVANCED_ASSISTANT_SETTINGS_VISIBLE && runtimeReady && Boolean(runtimeRoot), scope: runtimeRoot,
    save: value => saveAgentRuntimeSettings(runtimeRoot, normalizeAgentRuntimeSettings(value)),
    onSaved: setSavedAgentRuntimeSettings
  });
  const translationSave = useSettingsAutosave({
    recovery: { id: 'translation-automation', label: '自动翻译设置', targetId: 'translation-auto', restore: setTranslationAutomation },
    closeScope: 'settings',
    value: translationAutomation, savedValue: savedTranslationAutomation, equal: equalJson, enabled: workspaceReady,
    save: value => updateTranslationAutomationSettings(value.auto_translate_pdf, value.segment_types),
    onSaved: setSavedTranslationAutomation
  });
  const taskAssignments = useMemo(
    () => ({
      assistant: draftAssistantProfileId,
      translation: draftTranslationProfileId,
      imageSummary: draftImageSummaryProfileId
    }),
    [draftAssistantProfileId, draftTranslationProfileId, draftImageSummaryProfileId]
  );
  const savedTaskAssignments = useMemo(
    () => ({
      assistant: settings.assistant_profile_id,
      translation: settings.translation_profile_id,
      imageSummary: settings.image_summary_profile_id ?? null
    }),
    [settings.assistant_profile_id, settings.translation_profile_id, settings.image_summary_profile_id]
  );
  const taskSave = useSettingsAutosave({
    recovery: {
      id: 'task-models',
      label: '任务模型分配',
      targetId: 'models-assistant',
      restore: value => {
        setDraftAssistantProfileId(value.assistant);
        setDraftTranslationProfileId(value.translation);
        setDraftImageSummaryProfileId(value.imageSummary ?? null);
      }
    },
    closeScope: 'settings',
    value: taskAssignments, savedValue: savedTaskAssignments, equal: equalJson, enabled: modelsReady && !busy,
    save: async value => {
      if (value.assistant && value.assistant !== savedTaskAssignments.assistant) await setTaskLlmProfile('assistant', value.assistant);
      if (value.translation && value.translation !== savedTaskAssignments.translation) await setTaskLlmProfile('translation', value.translation);
      if (value.imageSummary !== savedTaskAssignments.imageSummary) await setTaskLlmProfile('image_summary', value.imageSummary);
    },
    onSaved: value => {
      const next = {
        ...settings,
        assistant_profile_id: value.assistant,
        translation_profile_id: value.translation,
        image_summary_profile_id: value.imageSummary,
        assistant_profile: settings.profiles.find(profile => profile.id === value.assistant) ?? null,
        translation_profile: settings.profiles.find(profile => profile.id === value.translation) ?? null,
        image_summary_profile: value.imageSummary
          ? (settings.profiles.find(profile => profile.id === value.imageSummary) ?? null)
          : null
      };
      setSettings(next);
      onSettingsChanged?.(next);
    }
  });
  const feedback: Array<{ key: string; message: string; error?: boolean; retry?: () => void }> = [
    ...Object.entries(loadErrors).map(([key, error]) => ({ key, error: true,
      message: `${key === 'models' ? '模型' : key === 'workspace' ? '资料库' : '助手与工具'}配置加载失败：${error}`,
      retry: () => key === 'models' ? setReloadModels(n => n + 1) : key === 'workspace' ? setReloadWorkspace(n => n + 1) : setReloadRuntime(n => n + 1) })),
    ...([['阅读偏好', readerSave], ['解析地址', parserEndpointSave], ['解析凭据', parserKeySave], ['助手与工具', runtimeSave], ['自动翻译', translationSave], ['任务模型', taskSave]] as const)
      .filter(([, status]) => status.dirty || status.error || status.saving)
      .map(([key, status]) => ({ key, error: Boolean(status.error), message: `${key}：${status.error ? '保存失败，修改已保留' : status.saving ? '保存中…' : '未保存'}`, retry: status.error ? status.retry : undefined }))
  ];
  if (!feedback.length && (!modelsReady || !workspaceReady || (ADVANCED_ASSISTANT_SETTINGS_VISIBLE && Boolean(runtimeRoot) && !runtimeReady))) {
    feedback.push({ key: 'loading', message: '正在读取配置…' });
  }

  const applySettings = (nextSettings: LlmSettingsState) => {
    setSettings(nextSettings);
    setDraftAssistantProfileId(nextSettings.assistant_profile_id);
    setDraftTranslationProfileId(nextSettings.translation_profile_id);
    setDraftImageSummaryProfileId(nextSettings.image_summary_profile_id ?? null);
    onSettingsChanged?.(nextSettings);
  };

  const saveTranslationAutomation = (nextSettings: TranslationAutomationSettings) => setTranslationAutomation(nextSettings);

  const fillForm = (profile: LlmProfile) => {
    setEditingId(profile.id);
    setName(profile.name);
    setBaseUrl(profile.base_url);
    setApiProtocol(resolveLlmApiProtocol(profile.api_protocol));
    setModel(profile.model);
    setApiKey(profile.api_key ?? '');
    setMaxContextLength(profile.max_context_length == null ? '' : String(profile.max_context_length));
    setTemperature(profile.temperature == null ? '' : String(profile.temperature));
    setTopP(profile.top_p == null ? '' : String(profile.top_p));
    setMaxOutputTokens(profile.max_output_tokens == null ? '' : String(profile.max_output_tokens));
  };

  const updateAgentRuntimeSettings = (nextSettings: AgentRuntimeSettings) => {
    setDraftAgentRuntimeSettings(normalizeAgentRuntimeSettings(nextSettings));
  };

  const updateAgent = (nextAgent: AgentProfile) => {
    if (nextAgent.kind === 'main_assistant') {
      updateAgentRuntimeSettings({
        ...draftAgentRuntimeSettings,
        mainAssistant: nextAgent
      });
      return;
    }
    updateAgentRuntimeSettings({
      ...draftAgentRuntimeSettings,
      subagents: draftAgentRuntimeSettings.subagents.map((agent) =>
        agent.id === nextAgent.id ? nextAgent : agent
      )
    });
  };

  const newProfile = () => {
    setEditingId(null);
    setName('');
    setBaseUrl('');
    setApiProtocol('openai_compatible');
    setModel('');
    setApiKey('');
    setMaxContextLength('');
    setTemperature('');
    setTopP('');
    setMaxOutputTokens('');
  };

  const readProfileDraft = () => ({
    name: name || model,
    baseUrl,
    apiProtocol,
    model,
    apiKey,
    maxContextLength: Number(maxContextLength) || undefined,
    temperature: parseOptionalNumber(temperature),
    topP: parseOptionalNumber(topP),
    maxOutputTokens: Number(maxOutputTokens) || undefined
  });

  const createProfile = async () => {
    if (!baseUrl.trim() || !model.trim()) {
      notify({ tone: 'danger', title: '无法创建模型配置', description: '请先填写 Base URL 和模型 ID。' });
      return false;
    }
    setBusy(true);
    try {
      const previousProfileIds = new Set(settings.profiles.map((profile) => profile.id));
      const nextSettings = await saveLlmSettings(readProfileDraft());
      applySettings(nextSettings);
      const createdProfile = nextSettings.profiles.find((profile) => !previousProfileIds.has(profile.id));
      if (createdProfile) {
        fillForm(createdProfile);
      }
      notify({ tone: 'success', title: '模型配置已创建', description: name || model });
      return true;
    } catch (caught) {
      notify({
        tone: 'danger',
        title: '创建模型配置失败',
        description: caught instanceof Error ? caught.message : String(caught)
      });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveCurrentProfile = async () => {
    if (!editingId || !baseUrl.trim() || !model.trim()) {
      notify({ tone: 'danger', title: '无法保存模型配置', description: '请先填写 Base URL 和模型 ID。' });
      return false;
    }
    setBusy(true);
    try {
      const nextSettings = await saveLlmSettings({
        ...readProfileDraft(),
        profileId: editingId
      });
      applySettings(nextSettings);
      const savedProfile = nextSettings.profiles.find((profile) => profile.id === editingId);
      setProfileTestStates(current => ({ ...current, [editingId]: { status: 'idle' } }));
      if (savedProfile) {
        fillForm(savedProfile);
      }
      notify({ tone: 'success', title: '模型配置已保存', description: name || model });
      return true;
    } catch (caught) {
      notify({
        tone: 'danger',
        title: '保存模型配置失败',
        description: caught instanceof Error ? caught.message : String(caught)
      });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const applyProviderPreset = (preset: ProviderPreset) => {
    if (!sameBaseUrl(baseUrl, preset.baseUrl)) setApiKey('');
    setName(preset.label);
    setBaseUrl(preset.baseUrl);
    setApiProtocol(preset.protocol);
    const cachedModels = modelCatalogCache[normalizeBaseUrl(preset.baseUrl)]?.models ?? [];
    applyModelPreset(cachedModels[0] ?? preset.models[0] ?? { id: '' });
  };

  const applyModelPreset = (preset: ModelPreset) => {
    setModel(preset.id);
    setMaxContextLength(
      preset.maxContextLength == null ? '' : String(preset.maxContextLength)
    );
    // Published capability metadata is not a recommended sampling setting.
    if (preset.supportsTemperature === false) { setTemperature(''); setTopP(''); }
    setMaxOutputTokens(
      preset.maxOutputTokens == null ? '' : String(preset.maxOutputTokens)
    );
  };

  const refreshModels = async (signal: AbortSignal) => {
      const models = await listOpenAiCompatibleModels({ baseUrl: baseUrl.trim(), apiKey, apiProtocol, signal });
      signal.throwIfAborted();
      if (!models.length) throw new Error('模型列表为空');
      const nextModels = mergeModelPresets(
        models.map((model) => mergeRemoteModelPreset(model, providerPreset?.models ?? [])),
        providerPreset?.models ?? []
      );
      if (nextModels.length === 0) {
        throw new Error('模型列表为空');
      }
      const nextCache = {
        ...modelCatalogCache,
        [modelCatalogKey]: {
          models: nextModels,
          updatedAt: new Date().toISOString()
        }
      };
      setModelCatalogCache(nextCache);
      try { writeModelCatalogCache(nextCache); } catch { /* Current-window catalog remains available if storage is full. */ }
  };

  const test = () => {
    const number = (value: string) => value.trim() ? Number(value) : null;
    setConnectionTestProfile({ id: '__draft__', name: name || model, base_url: baseUrl.trim(), model: model.trim(),
      api_key: apiKey, api_protocol: apiProtocol, max_context_length: number(maxContextLength),
      max_output_tokens: number(maxOutputTokens), temperature: number(temperature), top_p: number(topP) });
  };

  const testProfile = (profile: Parameters<SettingsPanelLayoutProps['onTestProfile']>[0]) => {
    setProfileTestStates(current => ({ ...current, [profile.id]: { status: 'testing' } }));
    setConnectionTestProfile({ ...profile, api_key: profile.api_key ?? null,
      api_protocol: resolveLlmApiProtocol(profile.api_protocol), max_context_length: profile.max_context_length ?? null,
      max_output_tokens: profile.max_output_tokens ?? null, temperature: profile.temperature ?? null, top_p: profile.top_p ?? null });
  };

  const deleteProfile = async (profileId: string) => {
    setBusy(true);
    try {
      const nextSettings = await deleteLlmProfile(profileId);
      applySettings(nextSettings);
      const nextProfile = nextSettings.profiles[0] ?? null;
      if (nextProfile) {
        fillForm(nextProfile);
      } else {
        newProfile();
      }
      setProfileTestStates((current) => {
        const next = { ...current };
        delete next[profileId];
        return next;
      });
      notify({ tone: 'success', title: '模型配置已删除' });
    } catch (caught) {
      notify({
        tone: 'danger',
        title: '删除模型配置失败',
        description: caught instanceof Error ? caught.message : String(caught)
      });
    } finally {
      setBusy(false);
    }
  };

  const removeCurrent = async () => {
    if (!editingId) {
      return;
    }
    setBusy(true);
    try {
      const nextSettings = await deleteLlmProfile(editingId);
      applySettings(nextSettings);
      const target = nextSettings.profiles[0] ?? null;
      if (target) {
        fillForm(target);
      } else {
        newProfile();
      }
      notify({ tone: 'success', title: '模型配置已删除' });
    } catch (caught) {
      notifyFailure('删除模型配置失败', caught);
    } finally {
      setBusy(false);
    }
  };

  const clearAll = async () => {
    setBusy(true);
    try {
      await clearLlmSettings();
      const empty = {
        assistant_profile: null,
        assistant_profile_id: null,
        image_summary_profile: null,
        image_summary_profile_id: null,
        profiles: [],
        translation_profile: null,
        translation_profile_id: null
      };
      applySettings(empty);
      newProfile();
      notify({ tone: 'success', title: '所有模型配置已清除' });
    } catch (caught) {
      notifyFailure('清除模型配置失败', caught);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SettingsPanelLayout
        recoveryBlocked={[parserEndpointSave, parserKeySave, readerSave, runtimeSave, translationSave, taskSave].some(item => item.recovery.blocked)}
        recoveryNotices={<>{parserEndpointSave.notice}{parserKeySave.notice}{readerSave.notice}{runtimeSave.notice}{translationSave.notice}{taskSave.notice}</>}
      activeSettingsTab={activeSettingsTab}
      navigationTarget={navigationTarget}
      modelsUnavailable={!modelsReady}
      modelMutationBusy={taskSave.dirty || taskSave.saving}
      workspaceSettingsUnavailable={!workspaceReady}
      runtimeUnavailable={!runtimeReady}
      feedback={feedback}
      apiKey={apiKey}
      apiProtocol={apiProtocol}
      baseUrl={baseUrl}
      busy={busy}
      cachedModelCatalog={cachedModelCatalog}
      customParserEndpoint={customParserEndpoint}
      customParserApiKey={customParserApiKey}
      readerPreferences={draftReaderPreferences}
      draftAssistantProfileId={draftAssistantProfileId}
      draftTranslationProfileId={draftTranslationProfileId}
      draftImageSummaryProfileId={draftImageSummaryProfileId}
      editingId={editingId}
      editingProfile={editingProfile}
      effectiveParserEndpointLabel={formatEndpointForDisplay(effectiveParserEndpoint)}
      formatCacheTime={formatCacheTime}
      formatContextLength={formatContextLength}
      maxContextLength={maxContextLength}
      maxOutputTokens={maxOutputTokens}
      model={model}
      modelPresets={modelPresets}
      name={name}
      onApiKeyChange={setApiKey}
      onApiProtocolChange={setApiProtocol}
      onBack={onBack}
      onBaseUrlChange={value => { if (value !== baseUrl) setApiKey(''); setBaseUrl(value); }}
      onOpenWorkspace={() => void chooseWorkspaceFolder('switch')}
      onOpenMineruClientGuide={onOpenMineruClientGuide}
      onCreateWorkspace={() => void chooseWorkspaceFolder('create')}
      onOpenCurrentWorkspace={() => {
        const root = workspaceRoot ?? workspaceSettings?.root;
        if (root) {
          void openPathInFileManager(root);
        }
      }}
      onOpenRecentWorkspace={(root) => void inspectAndOpenRecentWorkspace(root)}
      onForgetRecentWorkspace={(root) => {
        void forgetRecentWorkspace(root)
          .then((nextSettings) => {
            setWorkspaceSettings(nextSettings);
            notify({ tone: 'success', title: '已从最近工作区中移除' });
          })
          .catch((caught) => notifyFailure('移除最近工作区失败', caught));
      }}
      onClearAll={() => void clearAll()}
      onCreateProfile={() => createProfile()}
      onMaxContextLengthChange={setMaxContextLength}
      onMaxOutputTokensChange={setMaxOutputTokens}
      onNameChange={setName}
      onModelMetadataSelect={applyModelPreset}
      onProviderMetadataSelect={applyProviderPreset}
      onNewProfile={newProfile}
      onParserEndpointChange={setCustomParserEndpoint}
      onParserApiKeyChange={setCustomParserApiKey}
      onReaderPreferencesChange={setDraftReaderPreferences}
      onProviderPresetSelect={(value) => {
        if (value === '__custom__') {
          setName(''); setBaseUrl(''); setApiKey(''); setApiProtocol('openai_compatible');
          applyModelPreset({ id: '' });
          return;
        }
        if (value.startsWith('__profile__')) {
          const profile = settings.profiles.find((item) => `__profile__${item.id}` === value);
          if (profile) {
            fillForm(profile);
          }
          return;
        }
        const preset = PROVIDER_PRESETS.find((item) => item.label === value);
        if (preset) {
          applyProviderPreset(preset);
        }
      }}
      onRefreshModels={refreshModels}
      onRemoveCurrent={() => void removeCurrent()}
      onDeleteProfile={(profileId) => deleteProfile(profileId)}
      onSaveProfile={() => saveCurrentProfile()}
      onResetWorkspaceRoot={() => void resetWorkspaceRoot()}
      onSetActiveSettingsTab={tab => setActiveSettingsTab(visibleSettingsTab(tab))}
      onAddAgent={() => {
        notify({
          title: '暂不支持新增子 Agent',
          description: '当前版本使用 4 个职责固定的内置子 Agent；可在子 Agent 页面配置模型、启用状态与权限。'
        });
        setActiveSettingsTab('subagents');
      }}
      onSetTaskProfile={(task, profileId) => {
        if (task === 'assistant') setDraftAssistantProfileId(profileId);
        else if (task === 'image_summary') setDraftImageSummaryProfileId(profileId);
        else setDraftTranslationProfileId(profileId);
      }}
      onTemperatureChange={setTemperature}
      onTest={() => void test()}
      onTestProfile={(profile) => void testProfile(profile)}
      profileTestStates={profileTestStates}
      onTopPChange={setTopP}
      onTranslationAutomationChange={saveTranslationAutomation}
      providerPreset={providerPreset}
      settings={settings}
      sidebarMode={sidebarMode}
      temperature={temperature}
      themePreset={themePreset}
      themePresets={themePresets}
      uiScale={uiScale}
      topP={topP}
      workspaceCurrentLabel={formatPathForDisplay(workspaceRoot ?? workspaceSettings?.root ?? '')}
      workspaceDefaultLabel={formatPathForDisplay(workspaceSettings?.default_root ?? '')}
      workspaceBusy={workspaceBusy}
      workspaceRoot={workspaceRoot}
      workspaceSettings={workspaceSettings}
      translationAutomation={translationAutomation}
      onThemePresetChange={onThemePresetChange}
      onUiScaleChange={onUiScaleChange}
      onRemoveAgent={(agentId) => {
        void agentId;
        notify({ title: '内置子 Agent 不能删除', description: '可以在 Agent 设置中将其停用。' });
      }}
      onSelectAgent={setSelectedAgentId}
      onUpdateAgent={updateAgent}
      onUpdateRuntimeSettings={updateAgentRuntimeSettings}
      runtimeSettings={draftAgentRuntimeSettings}
      selectedAgentId={selectedAgentId}
      />
      {connectionTestProfile && <ModelConnectionTestDialog profile={connectionTestProfile}
        onResult={result => { if (connectionTestProfile.id !== '__draft__') setProfileTestStates(current => ({ ...current, [connectionTestProfile.id]: result })); }}
        onClose={() => {
          setProfileTestStates(current => current[connectionTestProfile.id]?.status === 'testing'
            ? { ...current, [connectionTestProfile.id]: { status: 'idle' } } : current);
          setConnectionTestProfile(null);
        }} />}
      <WorkspaceSelectionDialog
        pendingWorkspaceAction={pendingWorkspaceAction}
        workspaceBusy={workspaceBusy}
        onCancel={cancelWorkspaceAction}
        onConfirm={confirmWorkspaceAction}
      />
    </>
  );

}

function parseOptionalNumber(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function formatEndpointForDisplay(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return '未填写解析服务 URL';
  }
  return trimmed;
}

function equalJson<T>(left: T, right: T) { return JSON.stringify(left) === JSON.stringify(right); }

// @vitest-environment jsdom
vi.mock('@/shared/ipc/selectionTranslationApi', () => ({ getTranslationServices: vi.fn(async () => []), saveTranslationService: vi.fn(), testSelectionTranslationService: vi.fn() }));
vi.mock('@/shared/ipc/translationRoutingApi', async original => { const mod = await original<typeof import('@/shared/ipc/translationRoutingApi')>(); return { ...mod, getTranslationRouting: vi.fn(async () => mod.DEFAULT_TRANSLATION_ROUTING), saveTranslationRouting: vi.fn(async (value: import('@/shared/ipc/translationRoutingApi').TranslationRouting) => value) }; });
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AGENT_RUNTIME_SETTINGS } from '@/shared/lib/agentRuntimeSettings';
import { readStoredReaderPreferences } from '@/shared/lib/readerPreferences';
import { APP_THEME_PRESETS } from '@/shared/lib/themePresets';
import { ToastContext } from '@/shared/hooks/useToast';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SETTINGS_CATALOG, type SettingsNavigationTarget } from '../settingsCatalog';
import { SettingsPanel } from './SettingsPanel';
import { loadPublicModelCatalog, readPublicModelCatalog } from '@/modules/assistant/sdk/modelCatalogStore';
import type { PublicModelCatalog } from '@/modules/assistant/sdk/modelCatalog';
import { listOpenAiCompatibleModels } from '@/modules/assistant/sdk/provider';
import { runModelDiagnostics } from '../modelConnectionDiagnostics';
import { deepResearchCommand } from '@/shared/ipc/deepResearchApi';
vi.mock('@/shared/ipc/deepResearchApi', () => ({ deepResearchCommand: vi.fn(async (_root: string, action: Record<string, unknown>) => action.kind === 'list' ? [] : { ready: false, active: null, error: null, pending_save: false }) }));
vi.mock('../modelConnectionDiagnostics', async original => ({ ...await original<typeof import('../modelConnectionDiagnostics')>(), runModelDiagnostics: vi.fn() }));
vi.mock('@/modules/assistant/sdk/provider', async original => ({ ...await original<typeof import('@/modules/assistant/sdk/provider')>(), listOpenAiCompatibleModels: vi.fn() }));
vi.mock('@/modules/assistant/sdk/modelCatalogStore', () => ({ loadPublicModelCatalog: vi.fn(), readPublicModelCatalog: vi.fn() }));
vi.mock('@/shared/ipc/researchApi', () => ({ getResearchSettings: vi.fn(async () => ({ papers_enabled: true, web_enabled: true, use_tavily: false, has_web_key: false })), saveResearchSettings: vi.fn() }));
vi.mock('@/modules/sciverse/api/sciverseApi', () => ({ getSciverseSettings: vi.fn(async () => ({ enabled: false, base_url: 'https://api.sciverse.space', has_api_token: false, token_source: null })), saveSciverseSettings: vi.fn(), revealSciverseApiToken: vi.fn(), testSciverseConnection: vi.fn() }));
const catalog: PublicModelCatalog = { version: 1, updatedAt: '2026-09-25T00:00:00Z', warnings: [], models: [
  { id: 'catalog-chat', label: 'Catalog Chat', providerId: 'local', providerName: 'Local', providerApi: 'http://localhost:11434/v1', maxContextLength: 128000, maxOutputTokens: 8192, supportsTemperature: false, metadataSource: 'models_dev' },
  { id: 'test-model', providerId: 'local', providerName: 'Local', providerApi: 'http://localhost:11434/v1', maxContextLength: 64000, maxOutputTokens: 4096, metadataSource: 'models_dev' }
] };

const mocks = vi.hoisted(() => ({ getLlmSettings: vi.fn(), getWorkspaceSettings: vi.fn(), saveLlmSettings: vi.fn(), saveAgentRuntimeSettings: vi.fn(), loadAgentRuntimeSettings: vi.fn(), updateTranslationAutomationSettings: vi.fn(), setTaskLlmProfile: vi.fn() }));
const openMineruClientGuide = vi.fn();
vi.mock('@/shared/ipc/assistantApi', async original => ({ ...await original<typeof import('@/shared/ipc/assistantApi')>(),
  getLlmSettings: mocks.getLlmSettings, saveLlmSettings: mocks.saveLlmSettings, saveAgentRuntimeSettings: mocks.saveAgentRuntimeSettings, setTaskLlmProfile: mocks.setTaskLlmProfile,
  loadAgentRuntimeSettings: mocks.loadAgentRuntimeSettings }));
vi.mock('@/shared/ipc/workspaceApi', async original => ({ ...await original<typeof import('@/shared/ipc/workspaceApi')>(),
  getWorkspaceSettings: mocks.getWorkspaceSettings, updateTranslationAutomationSettings: mocks.updateTranslationAutomationSettings }));
const llm = { profiles: [{ id: 'model', name: '测试连接', model: 'test-model', base_url: 'http://localhost:11434/v1' }], assistant_profile_id: 'model', translation_profile_id: 'model', assistant_profile: null, translation_profile: null };
beforeEach(() => {
  vi.clearAllMocks(); window.localStorage.clear();
  vi.mocked(listOpenAiCompatibleModels).mockReset().mockResolvedValue([{ id: 'synced-model' }]);
  vi.mocked(readPublicModelCatalog).mockReturnValue(undefined);
  vi.mocked(loadPublicModelCatalog).mockResolvedValue(catalog);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => window.setTimeout(callback, 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(256);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(416);
  mocks.getLlmSettings.mockResolvedValue(llm);
  mocks.getWorkspaceSettings.mockResolvedValue({ root: 'fixture', default_root: 'fixture', recent_workspaces: [], translation_automation: { auto_translate_pdf: false, segment_types: ['paragraph'] } });
  mocks.saveLlmSettings.mockResolvedValue(llm);
  mocks.loadAgentRuntimeSettings.mockResolvedValue(DEFAULT_AGENT_RUNTIME_SETTINGS);
  vi.mocked(runModelDiagnostics).mockImplementation(async (_profile, _signal, update) => {
    const steps = [{ label: '选中文字翻译', status: 'success' as const }, { label: '片段与批量翻译', status: 'success' as const }];
    update(steps); return steps;
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function Harness({ target }: { target?: SettingsNavigationTarget }) {
  const [reader, setReader] = useState(readStoredReaderPreferences);
  return <TooltipProvider><ToastContext.Provider value={{ notify: vi.fn(() => 'toast'), dismiss: vi.fn() }}><SettingsPanel
    onOpenMineruClientGuide={openMineruClientGuide}
    navigationTarget={target} parserEndpoint="neuink-account" readerPreferences={reader} onReaderPreferencesChange={setReader}
    themePreset="blue" themePresets={APP_THEME_PRESETS} uiScale={1} onThemePresetChange={vi.fn()} onUiScaleChange={vi.fn()}
    onParserEndpointChange={vi.fn()} workspaceRoot="fixture" />
  </ToastContext.Provider></TooltipProvider>;
}

describe('settings information architecture and navigation', () => {
  it('keeps a modified model open when dismissing its close warning, and discards only explicitly', async () => {
    render(<Harness target={{ id: 'models-connections', nonce: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑' }));
    const editor = screen.getByRole('dialog');
    fireEvent.change(within(editor).getByLabelText('名称'), { target: { value: 'unsaved model name' } });
    fireEvent.click(within(editor).getByRole('button', { name: '关闭对话框' }));
    const warning = await screen.findByRole('dialog', { name: '保存修改后再继续？' });
    fireEvent.click(within(warning).getByRole('button', { name: '取消' }));
    expect(within(editor).getByLabelText('名称')).toHaveProperty('value', 'unsaved model name');
    expect(mocks.saveLlmSettings).not.toHaveBeenCalled();
    fireEvent.click(within(editor).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
  it('opens the Research installation section from a chat navigation target without installing on navigation', async () => {
    vi.mocked(deepResearchCommand).mockClear();
    render(<Harness target={{ id: 'tools-deep-research', nonce: 1 }} />);
    const install = await screen.findByRole('button', { name: '安装并启用' });
    expect(install.closest('[data-setting-id]')?.getAttribute('data-setting-id')).toBe('tools-deep-research');
    const optionalServices = screen.getByRole('heading', { name: '可选服务' }).closest('section')!;
    expect(optionalServices.contains(screen.getByRole('region', { name: '深度研究 · Research' }))).toBe(true);
    expect(within(optionalServices).getByRole('button', { name: '安装并启用' })).toBe(install);
    expect(vi.mocked(deepResearchCommand).mock.calls.some(([, action]) => action.kind === 'install')).toBe(false);
    fireEvent.click(install);
    await waitFor(() => expect(deepResearchCommand).toHaveBeenCalledWith('fixture', { kind: 'install' }));
  });
  it('tests saved model and unsaved draft translations without saving the draft', async () => {
    render(<Harness target={{ id: 'models-connections', nonce: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: '测试连接' }));
    let dialog = await screen.findByRole('dialog', { name: '连接与翻译测试' });
    await waitFor(() => expect(runModelDiagnostics).toHaveBeenCalledOnce());
    expect(vi.mocked(runModelDiagnostics).mock.calls[0][0]).toMatchObject({ id: 'model', model: 'test-model', api_protocol: 'openai_compatible' });
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭' }));
    await screen.findByRole('button', { name: '测试通过' });
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    const editor = await screen.findByRole('dialog', { name: '模型配置：测试连接' });
    fireEvent.change(within(editor).getByLabelText('最大输出（Token）'), { target: { value: '1234' } });
    fireEvent.click(within(editor).getByRole('button', { name: '测试连接与翻译' }));
    dialog = await screen.findByRole('dialog', { name: '连接与翻译测试' });
    await waitFor(() => expect(runModelDiagnostics).toHaveBeenCalledTimes(2));
    expect(vi.mocked(runModelDiagnostics).mock.calls[1][0]).toMatchObject({ id: '__draft__', max_output_tokens: 1234 });
    expect(mocks.saveLlmSettings).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭' }));
    expect(within(editor).getByLabelText('最大输出（Token）')).toHaveProperty('value', '1234');
  });
  it('uses a swatch popover for accent colors and returns focus to its trigger', async () => {
    render(<Harness target={{ id: 'appearance-color', nonce: 1 }} />);
    const trigger = await screen.findByRole('button', { name: '强调色：蓝色' });
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(screen.queryByRole('combobox', { name: '强调色' })).toBeNull();
    fireEvent.click(trigger);
    const palette = screen.getByRole('dialog', { name: '强调色色板' });
    expect(within(palette).getAllByRole('button')).toHaveLength(APP_THEME_PRESETS.length);
    expect(within(palette).getByRole('button', { name: '蓝色' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(palette).getByRole('button', { name: '绿色' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '强调色色板' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('shares PDF controls and keeps highlight available in side-card mode without a popup', async () => {
    render(<Harness target={{ id: 'reader-mode', nonce: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: '侧卡精读' }));
    const preview = screen.getByRole('switch', { name: 'PDF 片段悬停' });
    expect(preview.closest('details')).toBeNull();
    expect(preview.getAttribute('aria-checked')).toBe('false');
    const highlight = screen.getByRole('switch', { name: '区域高亮' });
    expect(highlight.hasAttribute('disabled')).toBe(false);
    fireEvent.click(highlight);
    expect(highlight.getAttribute('aria-checked')).toBe('false');
    const sentence = screen.getByRole('switch', { name: '侧卡逐句译文' });
    expect(sentence.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(sentence);
    expect(sentence.getAttribute('aria-checked')).toBe('false');
    expect(preview.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(preview);
    expect(screen.getByRole('switch', { name: '译文逐句显示' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('switch', { name: '译文逐句显示' }).getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: '专注阅读' }));
    expect(screen.getByRole('switch', { name: '区域高亮' }).hasAttribute('disabled')).toBe(true);
  });

  it('keeps a custom plan unless deletion is explicitly confirmed', async () => {
    render(<Harness target={{ id: 'reader-mode', nonce: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: '新建方案' }));
    fireEvent.change(screen.getByLabelText('新方案名称'), { target: { value: '双语精读' } });
    fireEvent.click(screen.getByRole('button', { name: '创建并使用' }));
    fireEvent.click(screen.getByRole('button', { name: '删除当前方案' }));
    const dialog = await screen.findByRole('dialog', { name: '删除阅读方案' });
    expect(within(dialog).getByText('双语精读')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    expect(screen.getByRole('button', { name: '双语精读' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '删除当前方案' }));
    fireEvent.click(await screen.findByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '双语精读' })).toBeNull());
    expect(screen.getByRole('button', { name: '侧卡精读' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps reader-only preview sizes and reflow display out of settings', async () => {
    render(<Harness target={{ id: 'reader-preview', nonce: 1 }} />);
    await screen.findByRole('switch', { name: 'PDF 片段悬停' });
    expect(screen.queryByText('预览文字大小')).toBeNull();
    expect(screen.queryByText('预览卡片大小')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '翻译' }));
    expect(screen.queryByRole('heading', { name: '重排视图显示' })).toBeNull();
    expect(screen.getByRole('switch', { name: '选中文字后自动翻译' })).toBeTruthy();
  });

  it('shows parsing options and client import instructions without changing the selected service', async () => {
    render(<Harness target={{ id: 'parser-zip', nonce: 1 }} />);
    const tutorial = await screen.findByRole('button', { name: '查看客户端导入图文教程' });
    expect(screen.getByRole('heading', { name: '导入与来源' })).toBeTruthy();
    expect(tutorial.closest('.settings-form')?.querySelector('[data-setting-id="parser-default"]')).toBeNull();
    fireEvent.click(tutorial);
    expect(openMineruClientGuide).toHaveBeenCalledOnce();
  });
  it('focuses service, client import, and shared auto-parse search targets', async () => {
    const view = render(<Harness target={{ id: 'parser-mineru-official', nonce: 1 }} />);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('MinerU API Token')));
    view.rerender(<Harness target={{ id: 'parser-zip', nonce: 3 }} />);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: '查看客户端导入图文教程' })));
    fireEvent.change(screen.getByRole('textbox', { name: '搜索设置' }), { target: { value: '导入 PDF 后自动解析' } });
    fireEvent.click(screen.getByRole('button', { name: /导入 PDF 后自动解析/ }));
    await waitFor(() => expect(document.activeElement).toBe(view.container.querySelector('[data-setting-id="parser-auto"] [role="switch"]')));
  });
  it('opens new configurations without focusing inputs or opening suggestions, including after reopening', async () => {
    render(<Harness target={{ id: 'models-connections', nonce: 1 }} />);
    await screen.findByRole('button', { name: '编辑' });
    for (let attempt = 0; attempt < 2; attempt++) {
      fireEvent.click(screen.getByRole('button', { name: '新增配置' }));
      const dialog = await screen.findByRole('dialog', { name: '新增模型配置' });
      await waitFor(() => expect(document.activeElement).toBe(dialog));
      const provider = within(dialog).getByRole('combobox', { name: '搜索提供商' });
      expect(provider.getAttribute('aria-expanded')).toBe('false');
      expect(within(dialog).getByLabelText('模型 ID').getAttribute('aria-expanded')).toBe('false');
      expect(screen.queryByRole('listbox')).toBeNull();
      fireEvent.click(provider);
      expect(await screen.findByRole('listbox')).toBeTruthy();
      fireEvent.keyDown(provider, { key: 'Escape' });
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(screen.getByRole('dialog')).toBe(dialog);
      fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
    expect(mocks.saveLlmSettings).not.toHaveBeenCalled();
  });
  it('shares page and group layout and puts default model selection before connection management', async () => {
    const view = render(<Harness target={{ id: 'models-assistant', nonce: 1 }} />);
    await screen.findByRole('button', { name: '编辑' });
    const page = screen.getByRole('heading', { level: 2, name: '模型与助手' }).closest('.settings-form')!;
    expect(page).toBeTruthy();
    expect(within(page as HTMLElement).getAllByRole('heading', { level: 3 }).map(heading => heading.textContent)).toEqual(['默认模型', '自定义大模型配置']);
    expect(screen.queryByRole('heading', { name: '模型高级参数' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '设置翻译来源 →' }));
    expect(await screen.findByRole('combobox', { name: '默认翻译来源' })).toBeTruthy();
    const selectionGroup = screen.getByRole('heading', { name: '自动翻译' }).closest('section')!;
    const wholeGroup = screen.getByRole('heading', { name: '自动翻译' }).closest('section')!;
    expect(selectionGroup.contains(screen.getByRole('switch', { name: '选中文字后自动翻译' }))).toBe(true);
    expect(wholeGroup.contains(screen.getByRole('switch', { name: '解析后自动翻译 PDF' }))).toBe(true);
    const behaviors = screen.getByRole('combobox', { name: '默认翻译来源' });
    const configuration = within(behaviors.closest<HTMLElement>('.settings-form')!).getByRole('heading', { name: '服务连接' });
    expect(behaviors.compareDocumentPosition(configuration) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    view.rerender(<Harness target={{ id: 'tools-services', nonce: 2 }} />);
    const service = view.container.querySelector<HTMLElement>('[data-setting-id="tools-services"]')!;
    await waitFor(() => expect(service.contains(document.activeElement) || service === document.activeElement).toBe(true));
    expect(service.querySelector('summary')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: '搜索与研究' }).closest('.settings-form')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '基础检索' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '可选服务' })).toBeTruthy();
    const retrievalPage = screen.getByRole('heading', { name: '基础检索' }).closest('[role=tabpanel]');
    const sections = Array.from(retrievalPage!.querySelectorAll('.settings-service'), item => item.getAttribute('aria-label'));
    expect(sections).toEqual(['Tavily', '刊会评级', 'Sciverse', '深度研究 · Research']);
  });
  it('selects incomplete providers, shows their models, and requires an explicit protocol before syncing or saving', async () => {
    vi.mocked(loadPublicModelCatalog).mockResolvedValue({ ...catalog, models: [{ id: 'remote-chat', providerId: 'remote-demo', providerName: 'Remote Demo' }] });
    render(<Harness target={{ id: 'models-connections', nonce: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑' }));
    await waitFor(() => expect(loadPublicModelCatalog).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: '搜索模型提供商' }));
    fireEvent.change(screen.getByRole('combobox', { name: '搜索提供商' }), { target: { value: 'Remote Demo' } });
    fireEvent.click(await screen.findByRole('option', { name: /Remote Demo/ }));
    expect((screen.getByRole('combobox', { name: '搜索提供商' }) as HTMLInputElement).value).toBe('Remote Demo');
    expect((screen.getByLabelText('名称') as HTMLInputElement).value).toBe('Remote Demo');
    fireEvent.click(screen.getByRole('button', { name: '从模型列表选择' }));
    fireEvent.click(screen.getByRole('option', { name: /remote-chat/ }));
    fireEvent.change(screen.getByLabelText('Base URL'), { target: { value: 'https://remote.example/v1' } });
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'synthetic-key' } });
    expect((screen.getByRole('button', { name: '保存' }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 900)); });
    expect(listOpenAiCompatibleModels).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('combobox', { name: '接口类型' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'OpenAI 兼容' }));
    await screen.findByText('接口模型已同步', {}, { timeout: 2000 });
    expect((screen.getByRole('button', { name: '保存' }) as HTMLButtonElement).disabled).toBe(false);
    const fields = document.querySelector('[data-ui="model-connection-fields"]')!;
    expect(fields.contains(document.getElementById('model-protocol-help'))).toBe(false);
    expect(mocks.saveLlmSettings).not.toHaveBeenCalled();
  }, 15000); // Exercises the real debounce twice alongside full-suite UI rendering.
  it('syncs automatically after key entry, preserves the selected model, and exposes retry only on failure', async () => {
    render(<Harness target={{ id: 'models-connections', nonce: 1 }} />);
    await screen.findByRole('button', { name: '编辑' });
    expect(listOpenAiCompatibleModels).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    fireEvent.change(screen.getByLabelText('Base URL'), { target: { value: 'https://provider.example/v1' } });
    expect(screen.queryByRole('button', { name: '同步接口模型' })).toBeNull();
    expect(screen.getByText(/填写 API Key 后自动同步/)).toBeTruthy();
    vi.mocked(listOpenAiCompatibleModels).mockRejectedValueOnce(new Error('模型列表拉取失败：HTTP 403'));
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'synthetic-key' } });
    const retry = await screen.findByRole('button', { name: '重试同步' }, { timeout: 2000 });
    expect(screen.getByText(/同步失败（HTTP 403）/)).toBeTruthy();
    fireEvent.click(retry);
    await screen.findByText('接口模型已同步', {}, { timeout: 2000 });
    expect((screen.getByLabelText('模型 ID') as HTMLInputElement).value).toBe('test-model');
    expect(screen.queryByRole('button', { name: '重试同步' })).toBeNull();
    expect(mocks.saveLlmSettings).not.toHaveBeenCalled();
    expect(listOpenAiCompatibleModels).toHaveBeenCalledTimes(2);
  }, 15000); // Exercises the real debounce + retry alongside full-suite UI rendering.
  it('keeps editing identity and clears the old key when switching providers, without saving automatically', async () => {
    render(<Harness target={{ id: 'models-connections', nonce: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('API Key'), { target: { value: 'synthetic-old-key' } });
    fireEvent.click(dialog.getByRole('button', { name: '搜索模型提供商' }));
    fireEvent.change(screen.getByRole('combobox', { name: '搜索提供商' }), { target: { value: 'deepseek' } });
    fireEvent.click(screen.getByRole('option', { name: /DeepSeek/ }));
    expect((dialog.getByLabelText('API Key') as HTMLInputElement).value).toBe('');
    expect((dialog.getByLabelText('Base URL') as HTMLInputElement).value).toBe('https://api.deepseek.com');
    expect(mocks.saveLlmSettings).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(mocks.saveLlmSettings).toHaveBeenCalledWith(expect.objectContaining({ profileId: 'model' })));
  });
  it('does not mount hidden editors, read their configuration, or show an idle saved footer', async () => {
    const { container, rerender } = render(<Harness target={{ id: 'models-connections', nonce: 1 }} />);
    await screen.findByRole('button', { name: '编辑' });
    await waitFor(() => expect(screen.queryByText('正在读取配置…')).toBeNull());
    expect(container.querySelector('.settings-feedback')).toBeNull();
    for (const id of ['agent-main', 'agent-subagents', 'tools-mcp']) {
      expect(container.querySelector(`[data-setting-id="${id}"]`)).toBeNull();
    }
    rerender(<Harness target={{ id: 'agent-main', nonce: 2 }} />);
    expect(screen.getByRole('heading', { name: '自定义大模型配置' })).toBeTruthy();
    expect(mocks.loadAgentRuntimeSettings).not.toHaveBeenCalled();
    expect(mocks.saveAgentRuntimeSettings).not.toHaveBeenCalled();
  });
  it('hides the onboarding settings and keeps every visible target at a stable address', async () => {
    const { container } = render(<Harness />);
    expect(within(screen.getByRole('navigation', { name: '设置分类' })).getAllByRole('button')).toHaveLength(11);
    expect(screen.queryByRole('heading', { level: 2, name: '入门与教程' })).toBeNull();
    expect(container.querySelector('[data-setting-id="data-onboarding"]')).toBeNull();
    for (const item of SETTINGS_CATALOG) expect(container.querySelectorAll(`[data-setting-id="${item.id}"]`).length, item.id).toBe(1);
    await waitFor(() => expect(screen.queryByText('正在读取配置…')).toBeNull());
  });
  it('locates flat settings, including repeated requests', async () => {
    const { rerender, container } = render(<Harness target={{ id: 'reader-preview-content', nonce: 1 }} />);
    await waitFor(() => expect(container.querySelector('section[data-setting-id="reader-preview-content"]')?.getAttribute('data-setting-highlight')).toBe('true'));
    expect(container.querySelector('details[data-setting-id="reader-preview-content"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '翻译' }));
    rerender(<Harness target={{ id: 'reader-preview-content', nonce: 2 }} />);
    await waitFor(() => expect(screen.getByRole('heading', { name: '阅读与批注' })).toBeTruthy());
    expect(container.querySelector('[data-setting-highlight="true"]')).toBeTruthy();
  });
  it('searches settings even if application settings failed to load', async () => {
    mocks.getLlmSettings.mockRejectedValue(new Error('offline'));
    mocks.getWorkspaceSettings.mockRejectedValue(new Error('offline'));
    render(<Harness />);
    fireEvent.change(screen.getByRole('textbox', { name: '搜索设置' }), { target: { value: '字体太小' } });
    fireEvent.click(screen.getByRole('button', { name: /界面缩放 设置/ }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: '界面缩放' })).toBe(document.activeElement));
    expect(await screen.findByText(/模型配置加载失败/)).toBeTruthy();
  });
  it('keeps PDF preview content disabled independently of reflow', async () => {
    render(<Harness target={{ id: 'reader-preview', nonce: 1 }} />);
    const pdf = await screen.findByRole('switch', { name: 'PDF 片段悬停' });
    if (pdf.getAttribute('aria-checked') === 'true') fireEvent.click(pdf);
    const reflow = screen.getByRole('switch', { name: '重排悬停预览' });
    if (reflow.getAttribute('aria-checked') !== 'true') fireEvent.click(reflow);
    const original = screen.getByRole('switch', { name: '解析后原文' });
    expect(original.hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('switch', { name: '重排悬停预览' }));
    expect(original.hasAttribute('disabled')).toBe(true);
    expect(original.getAttribute('aria-checked')).toBe('true');
  });
  it('finds and changes the entry PDF preference without changing other reader settings', async () => {
    render(<Harness />);
    fireEvent.change(screen.getByRole('textbox', { name: '搜索设置' }), { target: { value: '默认打开PDF' } });
    fireEvent.click(screen.getByRole('button', { name: /打开条目时直接阅读 设置/ }));
    const toggle = await screen.findByRole('switch', { name: '打开条目时直接阅读' });
    await waitFor(() => expect(document.activeElement).toBe(toggle));
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('button', { name: '侧卡精读' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '翻译' }));
    fireEvent.click(screen.getByRole('button', { name: '阅读与批注' }));
    expect(screen.getByRole('switch', { name: '打开条目时直接阅读' }).getAttribute('aria-checked')).toBe('false');
  });
  it('never saves a model on cancel, and keeps failed edits open for retry', async () => {
    render(<Harness target={{ id: 'models-connections', nonce: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑' }));
    let dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('名称'), { target: { value: '未保存的名称' } });
    fireEvent.click(dialog.getByRole('button', { name: '取消' }));
    expect(mocks.saveLlmSettings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    dialog = within(screen.getByRole('dialog'));
    expect((dialog.getByLabelText('名称') as HTMLInputElement).value).toBe('测试连接');
    mocks.saveLlmSettings.mockRejectedValueOnce(new Error('save failed'));
    fireEvent.change(dialog.getByLabelText('名称'), { target: { value: '保留草稿' } });
    fireEvent.click(dialog.getByRole('button', { name: '保存' }));
    expect(await dialog.findByRole('alert')).toBeTruthy();
    expect((dialog.getByLabelText('名称') as HTMLInputElement).value).toBe('保留草稿');
    fireEvent.click(dialog.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
  it('fills public model limits only on selection, preserves credentials and requires explicit save', async () => {
    render(<Harness target={{ id: 'models-connections', nonce: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑' }));
    await screen.findByText(/2 条记录/);
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('heading', { name: '高级参数' })).toBeTruthy();
    expect(dialog.getByLabelText('Temperature').closest('details')).toBeNull();
    fireEvent.change(dialog.getByLabelText('API Key'), { target: { value: 'test-secret-do-not-send' } });
    fireEvent.change(dialog.getByLabelText('Temperature'), { target: { value: '0.5' } });
    fireEvent.change(dialog.getByLabelText('Top P'), { target: { value: '0.8' } });
    fireEvent.change(dialog.getByLabelText('模型 ID'), { target: { value: 'Catalog Chat' } });
    fireEvent.click(await screen.findByRole('option', { name: /^Catalog Chat/ }));
    expect((dialog.getByLabelText('上下文窗口（Token）') as HTMLInputElement).value).toBe('128000');
    expect((dialog.getByLabelText('最大输出（Token）') as HTMLInputElement).value).toBe('8192');
    expect((dialog.getByLabelText('Temperature') as HTMLInputElement).value).toBe('');
    expect((dialog.getByLabelText('Top P') as HTMLInputElement).value).toBe('');
    expect((dialog.getByLabelText('Base URL') as HTMLInputElement).value).toBe('http://localhost:11434/v1');
    expect((dialog.getByLabelText('API Key') as HTMLInputElement).value).toBe('test-secret-do-not-send');
    expect(mocks.saveLlmSettings).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(mocks.saveLlmSettings).toHaveBeenCalledWith(expect.objectContaining({ model: 'catalog-chat', maxContextLength: 128000, maxOutputTokens: 8192, temperature: undefined, topP: undefined })));
  });
  it('never overwrites a draft when the catalog arrives, but offers an explicit apply button', async () => {
    let resolve!: (value: PublicModelCatalog) => void;
    vi.mocked(loadPublicModelCatalog).mockReturnValue(new Promise(done => { resolve = done; }));
    render(<Harness target={{ id: 'models-connections', nonce: 1 }} />);
    fireEvent.click(await screen.findByRole('button', { name: '编辑' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByLabelText('上下文窗口（Token）').closest('details')).toBeNull();
    fireEvent.change(dialog.getByLabelText('上下文窗口（Token）'), { target: { value: '12000' } });
    await act(async () => resolve(catalog));
    expect((dialog.getByLabelText('上下文窗口（Token）') as HTMLInputElement).value).toBe('12000');
    fireEvent.click(dialog.getByRole('button', { name: '使用以上参考参数' }));
    expect((dialog.getByLabelText('上下文窗口（Token）') as HTMLInputElement).value).toBe('64000');
    fireEvent.change(dialog.getByLabelText('模型 ID'), { target: { value: 'unknown-model' } });
    expect((dialog.getByLabelText('上下文窗口（Token）') as HTMLInputElement).value).toBe('');
    expect((dialog.getByLabelText('最大输出（Token）') as HTMLInputElement).value).toBe('');
    expect(dialog.getByText(/暂无精确匹配/)).toBeTruthy();
  });
  it('loads only inside the editor, cancels on close and keeps the form usable offline', async () => {
    vi.mocked(loadPublicModelCatalog).mockRejectedValue(new Error('offline'));
    render(<Harness target={{ id: 'models-connections', nonce: 1 }} />);
    const edit = await screen.findByRole('button', { name: '编辑' });
    expect(loadPublicModelCatalog).not.toHaveBeenCalled();
    fireEvent.click(edit);
    expect(await screen.findByRole('alert')).toBeTruthy();
    const dialog = within(screen.getByRole('dialog'));
    expect((dialog.getByLabelText('模型 ID') as HTMLInputElement).disabled).toBe(false);
    fireEvent.click(dialog.getByRole('button', { name: '取消' }));
    expect(vi.mocked(loadPublicModelCatalog).mock.calls[0][0]?.aborted).toBe(true);
    expect(mocks.saveLlmSettings).not.toHaveBeenCalled();
  });
});

it('separates storage from account and opens reset only through the full command result', async () => {
  const { ADMIN_PASSWORD_RESET_COMMAND } = await import('../settingsCatalog');
  render(<Harness />);
  expect(screen.queryByRole('button', { name: '资料与存储' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '存储与恢复' }));
  expect(screen.getByText('本机资料与存储')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '使用管理员重置凭据' })).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: '搜索设置' }), { target: { value: ADMIN_PASSWORD_RESET_COMMAND } });
  expect(screen.queryByRole('dialog', { name: '重置当前管理员密码' })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: /重置当前管理员密码/ }));
  expect(await screen.findByRole('dialog', { name: '重置当前管理员密码' })).toBeTruthy();
});

it('omits the removed image summary model selector from default model settings', async () => {
  render(<Harness target={{ id: 'models-assistant', nonce: 1 }} />);
  await screen.findByText('助手对话与资料问答');
  expect(screen.queryByText('图片目录索引模型')).toBeNull();
  expect(screen.queryByText('图片索引')).toBeNull();
});

it('resets only visible task models and preserves assignments belonging to other versions', async () => {
  const hidden = { cards: 'complex', plan: 'simple', methods: 'global', relations: 'complex' };
  mocks.getLlmSettings.mockResolvedValueOnce({ ...llm, model_routing: {
    simple: null, complex: null, overrides: { ...hidden, title: 'global' }
  } });
  render(<Harness target={{ id: 'models-task-title', nonce: 1 }} />);
  await screen.findByRole('combobox', { name: '论文标题核对' });
  for (const name of ['论文卡片生成', '研究方案生成', '研究方法推荐', '卡片关系建议']) {
    expect(screen.queryByText(name)).toBeNull();
  }
  fireEvent.click(screen.getByRole('button', { name: '恢复按分类分配' }));
  await waitFor(() => expect(mocks.setTaskLlmProfile).toHaveBeenLastCalledWith('assistant', 'model',
    { simple: null, complex: null, overrides: hidden }));
});

it('saves global, category and explicit model choices without modifying the translation profile', async () => {
  mocks.getLlmSettings.mockResolvedValueOnce({ ...llm, profiles: [...llm.profiles, { ...llm.profiles[0], id: 'fast', name: '轻量连接' }] });
  render(<Harness target={{ id: 'models-task-title', nonce: 1 }} />);
  const title = await screen.findByRole('combobox', { name: '论文标题核对' });
  expect(title.closest('details')).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(title));
  const change = async (name: string, option: string) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: option }));
  };
  await change('全局默认模型', '轻量连接 · test-model');
  await change('简单任务模型', '测试连接 · test-model');
  await change('论文标题核对', '轻量连接 · test-model');
  await waitFor(() => expect(mocks.setTaskLlmProfile).toHaveBeenLastCalledWith('assistant', 'fast',
    { simple: 'model', complex: null, overrides: { title: 'profile:fast' } }));
  fireEvent.click(screen.getByRole('button', { name: '恢复按分类分配' }));
  await waitFor(() => expect(mocks.setTaskLlmProfile).toHaveBeenLastCalledWith('assistant', 'fast',
    { simple: 'model', complex: null, overrides: {} }));
});

it('shows the resolved automatic processing path, including a document override', async () => {
  const { getTranslationRouting, DEFAULT_TRANSLATION_ROUTING } = await import('@/shared/ipc/translationRoutingApi');
  vi.mocked(getTranslationRouting).mockResolvedValueOnce({ ...DEFAULT_TRANSLATION_ROUTING,
    document: { kind: 'tier', tier: 'simple' } });
  mocks.getWorkspaceSettings.mockResolvedValueOnce({ root: 'fixture', translation_automation: {
    auto_translate_pdf: true, segment_types: ['paragraph'] } });
  render(<Harness target={{ id: 'parser-auto', nonce: 1 }} />);
  fireEvent.click(await screen.findByRole('switch', { name: '导入 PDF 后自动解析' }));
  await screen.findByText('导入 PDF → NeuInk 账号解析 → 测试连接 翻译');
});

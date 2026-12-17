import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { mockIPC } from '@tauri-apps/api/mocks';
import { SettingsPanel } from '@/modules/settings/components/SettingsPanel';
import type { SettingsNavigationTarget } from '@/modules/settings/settingsCatalog';
import { SearchDialog } from '@/modules/search/components/SearchDialog';
import { SearchPanel } from '@/modules/search/components/SearchPanel';
import { AppearanceProvider } from '@/shared/components/AppearanceProvider';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { ToastContext } from '@/shared/hooks/useToast';
import { DEFAULT_AGENT_RUNTIME_SETTINGS } from '@/shared/lib/agentRuntimeSettings';
import { readStoredReaderPreferences } from '@/shared/lib/readerPreferences';
import { APP_THEME_PRESETS, type AppThemePresetId } from '@/shared/lib/themePresets';
import type { UiScale } from '@/shared/lib/uiScale';
import type { AccountRequest } from '@/shared/ipc/cloudAccountApi';
import type { LlmSettingsState } from '@/shared/ipc/assistantApi';
import type { SelectionTranslationSettings } from '@/shared/ipc/selectionTranslationApi';
import { DEFAULT_TRANSLATION_ROUTING } from '@/shared/ipc/translationRoutingApi';
import '../styles/globals.css';

const params = new URLSearchParams(location.search);
const state = params.get('state');
let textReady = state === 'ready';
let llm: LlmSettingsState = { profiles: [{ id: 'example', name: '本地模型（示例）', model: 'example-model', base_url: 'http://localhost:11434/v1', api_key: null, api_protocol: 'openai_compatible', max_context_length: 8192, temperature: 0.2, top_p: null, max_output_tokens: null }],
  assistant_profile: null, assistant_profile_id: 'example', translation_profile: null, translation_profile_id: 'example' };
if (params.has('longModels')) llm.profiles.push(
  { ...llm.profiles[0], id: 'long', name: '论文阅读与复杂研究问题分析专用模型（长名称测试）', model: 'research-model-with-an-extremely-long-version-name-2026-09-19', base_url: 'https://example.invalid/research/compatible/endpoint/v1', max_context_length: 131072, max_output_tokens: 32768 },
  { ...llm.profiles[0], id: 'other', name: '备用模型', model: 'example-reasoning', api_protocol: 'anthropic', max_context_length: 200000 },
);
if (state === 'empty') llm = { ...llm, profiles: [], assistant_profile_id: null, translation_profile_id: null };
let workspace = { data_root: 'E:\\Neuink\\data', root: 'settings-showcase', default_root: 'settings-showcase', recent_workspaces: [], translation_automation: { auto_translate_pdf: false, segment_types: ['paragraph', 'heading'] } };
let research = { papers_enabled: true, web_enabled: true, use_tavily: false, has_web_key: false, has_jcr_key: false };
let sciverse = { enabled: false, base_url: 'https://api.sciverse.space', has_api_token: false, token_source: 'none' };
let translationRouting: import('@/shared/ipc/translationRoutingApi').TranslationRouting = { ...structuredClone(DEFAULT_TRANSLATION_ROUTING), word: { kind: 'default_model' as const }, selection: { kind: 'default_model' as const } };
// Explicit type preserves service routes when the mock is changed through the UI.
let services: SelectionTranslationSettings[] = [
  { provider: 'niutrans', endpoint: 'https://api.niutrans.com/NiuTransServer/translation', model: '', region: '', has_key: false },
  { provider: 'deepl', endpoint: 'https://api-free.deepl.com/v2/translate', model: '', region: '', has_key: true },
  { provider: 'azure', endpoint: 'https://api.cognitive.microsofttranslator.com/translate', model: '', region: '', has_key: false },
  { provider: 'qwen_mt', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-mt-flash', region: '', has_key: false },
];
let loggedIn = !params.has('login') && state !== 'empty';
let server = state === 'empty' ? '' : 'https://campus.example.org:18793/';
let profile = { username: 'demo', nickname: '林知远', affiliation: '东北大学', full_name: '', email: '', bio: '', profile_revision: 1, admin: false };
let devices = [{ id: 'pc', name: '研究室电脑', current: true }, { id: 'laptop', name: '笔记本电脑', current: false }];
let paused = false;
let bound = !params.has('unbound');
const gib = 1024 ** 3;
const demoConflict = {
  base: { title: '检索实验记录' }, local: { title: '检索实验记录' },
  remote: { object_id: 'note:demo', content: { title: '检索实验记录' }, deleted: false, revision: 18 },
  notes: [
    '检索策略待定。\n评估指标\n记录检索耗时。',
    '保留关键词检索，加入中文摘要。\n评估指标\n记录前 10 条结果的准确率。',
    '改用混合检索，同时匹配标题和摘要。\n评估指标\n记录召回率和平均耗时。',
  ]
    .map(markdown => ({ title: '检索实验记录', markdown })),
  token: 'preview',
};
const result = { pending: 0, published: 3, received: 2, applied: 2, conflicts: params.has('conflict') ? 1 : 0, failures: [] };
const task = { running: false, cancelled: false, error: null, result };
async function previewAccount(request: AccountRequest) {
  if (state === 'loading') return new Promise(() => undefined);
  if (state === 'error') throw new Error('读取失败');
  switch (request.action) {
    case 'status': return { endpoint: server, server_id: server ? 'demo' : '', account_id: loggedIn ? 'demo' : null, username: loggedIn ? 'demo' : null };
    case 'connect': server = request.endpoint; return;
    case 'login': loggedIn = true; return;
    case 'logout': loggedIn = false; return;
    case 'password': return;
    case 'parse_availability': return { available: loggedIn };
    case 'profile': return structuredClone(profile);
    case 'save_profile': profile = { ...request.profile, profile_revision: profile.profile_revision + 1 }; return profile;
    case 'devices': return structuredClone(devices);
    case 'revoke': devices = devices.filter(item => item.id !== request.id); return;
    case 'storage': return { quota: 10*gib, used_bytes: 3.5*gib, available_bytes: 6.5*gib, file_bytes: 3*gib, metadata_bytes: gib/2, reserved_bytes: 0 };
    case 'storage_cleanup_preview': return { versions: 0, grace_days: 7, history_days: 30 };
    case 'sync_status': return { root: workspace.data_root, binding: bound ? { library_id: 'demo' } : null, control: { paused }, task: structuredClone(task), conflict_count: result.conflicts };
    case 'sync_conflicts': return result.conflicts ? ['note:demo'] : [];
    case 'sync_conflict': case 'sync_conflict_notes': return demoConflict;
    case 'sync_merge_note': case 'sync_resolve':
      if (task.running) throw '请等待同步结束';
      result.conflicts = 0;
      return;
    case 'sync_pause': paused = request.paused; if (paused && task.running) task.cancelled = true; return;
    case 'sync_cancel': task.cancelled = true; return;
    case 'sync_run':
      task.running = true; task.cancelled = false;
      await new Promise(resolve => setTimeout(resolve, 3000));
      task.running = false; return structuredClone(task);
    case 'sync_cloud_contents': return { revision: 1, items: [], attachment_bytes: 0, attachment_count: 0 };
    case 'sync_rebaseline': return { token: 'demo', remote_objects: 2, conflicts: 0, local_retained: 1, remote_applied: 1, epoch_changed: false };
    case 'default_library': return { id: 'demo', name: '我的资料库' };
    case 'sync_preview': return { validated_entities: 3, validated_attachment_bytes: 0, entries: [] };
    case 'sync_cloud_preview': return { token: 'demo', entities: 3, new_attachment_bytes: 0, existing_attachment_bytes: 0, metadata_estimate_bytes: 100, overlapping_objects: 0, available_bytes: 6.5*gib, issues: [], omitted_scope: [] };
    case 'sync_bind': bound = true; return;
    default: throw '此操作在示例中不可用。';
  }
}

let officialMineruReady = false;
// Every IPC is intercepted. This page cannot read or write an actual library.
mockIPC(async (command, payload) => {
  if (command === 'mineru') {
    const { action } = (payload as { request: { action: string } }).request;
    if (action === 'official_configured') return officialMineruReady;
    if (action === 'forget_official') { officialMineruReady = false; return false; }
    if (action === 'verify_official') {
      await new Promise(resolve => setTimeout(resolve, 500));
      if (state === 'service-error') throw '示例：MinerU Token 无效或已过期';
      officialMineruReady = true;
      return { pages: 2, segments: 14 };
    }
  }
  if (state === 'loading' && command.startsWith('get_')) return new Promise(() => undefined);
  if (state === 'error' && (command.startsWith('get_') || command.startsWith('save_') || command.startsWith('update_'))) throw new Error('示例：暂时无法读取或保存配置');
  if (command === 'cloud_account') return previewAccount((payload as { request: AccountRequest }).request);
  if (command === 'get_translation_services') return structuredClone(services);
  if (command === 'reveal_service_api_key') return 'example-only-key';
  if (command === 'test_selection_translation_service') { if (state === 'service-error') throw '小牛翻译：API Key 无效或未授权，请检查密钥。'; return '实验成功了。（隔离示例）'; }
  if (command === 'save_translation_service') {
    const { api_key: _, ...request } = (payload as { request: SelectionTranslationSettings & { api_key?: string } }).request;
    const saved = { ...request, has_key: true };
    services = services.map(value => value.provider === saved.provider ? saved : value);
    return saved;
  }
  if (command === 'get_llm_settings') return structuredClone(llm);
  if (command === 'get_translation_routing') return structuredClone(translationRouting);
  if (command === 'save_translation_routing') {
    translationRouting = (payload as { request: typeof translationRouting }).request;
    return structuredClone(translationRouting);
  }
  if (command === 'get_workspace_settings') return structuredClone(workspace);
  if (command === 'load_agent_runtime_settings') return structuredClone(DEFAULT_AGENT_RUNTIME_SETTINGS);
  if (command === 'save_agent_runtime_settings') return null;
  if (command === 'update_translation_automation_settings') {
    workspace = { ...workspace, translation_automation: (payload as { request: typeof workspace.translation_automation }).request };
    return structuredClone(workspace);
  }
  if (command === 'get_sciverse_settings') return structuredClone(sciverse);
  if (command === 'get_research_settings') return structuredClone(research);
  if (command === 'save_research_settings') {
    const request = (payload as { request: typeof research & { web_key?: string; jcr_key?: string } }).request;
    research = { papers_enabled: request.papers_enabled, web_enabled: request.web_enabled, use_tavily: request.use_tavily,
      has_web_key: research.has_web_key || Boolean(request.web_key),
      has_jcr_key: request.jcr_key === undefined ? research.has_jcr_key : Boolean(request.jcr_key) };
    return structuredClone(research);
  }
  if (command === 'save_sciverse_settings') {
    const request = (payload as { request: { enabled: boolean; api_token?: string; clear_api_token?: boolean } }).request;
    sciverse = { ...sciverse, enabled: request.enabled, has_api_token: request.clear_api_token ? false : sciverse.has_api_token || Boolean(request.api_token), token_source: request.clear_api_token ? 'none' : 'credential_store' };
    return structuredClone(sciverse);
  }
  if (command === 'test_sciverse_connection') return { ok: true, field_count: 12, base_url: sciverse.base_url };
  if (command === 'get_embedding_status') return { available: false, provider: 'showcase' };
  if (command === 'get_search_index_status') return {
    semantic_document_count: state === 'empty' ? 0 : 218, document_count: state === 'empty' ? 0 : 218,
    semantic_status: textReady ? 'ready_disk' : 'needs_build'
  };
  if (command === 'get_visual_index_status') return { built: false };
  if (command === 'rebuild_search_index') {
    await new Promise(resolve => setTimeout(resolve, 350));
    if (state === 'index-error') throw new Error('本地模型暂时不可用');
    textReady = true;
    return { status: { semantic_status: 'ready_disk' }, rebuilt_vector_count: 218 };
  }
  if (command === 'run_retrieval_self_check') return [{ name: 'text_model', ok: true, ms: 23, detail: '本地模型可用' }];
  if (command === 'list_recommended_visual_models' && state === 'setup') {
    return [{ current_default: true, id: 'image', weights_megabytes: 4255, display_name: 'Qwen3-VL', install_commands: [] }];
  }
  if (command === 'list_recommended_text_models' && state === 'setup') {
    return [{ installed: false, model: { id: 'multilingual-e5-small-qs', display_name: 'E5 Small', onnx_megabytes: 118,
      pooling: 'mean', directly_installable: true, languages: '多语言' } }];
  }
  if (command === 'install_recommended_text_model') return { installed_dir: 'sample/e5' };
  if (command === 'save_text_model_settings') return { available: true };
  if (command.startsWith('list_')) return [];
  if (command === 'get_text_model_settings') return { provider: 'local_onnx', available: state !== 'setup' || textReady,
    resolved_dir: 'E:/Neuink/embedding-models/default', loaded_model_name: 'BAAI/bge-m3', loaded_dimensions: 1024, timeout_ms: 60000 };
  if (command === 'get_visual_service_status') return { running: false };
  if (command === 'get_visual_embedding_settings') return { provider: 'qwen_local', startup: 'on_demand',
    endpoint: 'http://127.0.0.1:8765', timeout_ms: 60000, fusion: { mode: 'append_gated', text_weight: 1,
      visual_weight: 0.5, rrf_k: 60, gate: { min_head_entries: 3, max_snippet_overlap: 2 } } };
  if (command === 'get_rerank_settings') return { mode: 'off', max_candidates: 20, fallback_heuristic: true, transport: 'local' };
  if (command === 'set_task_llm_profile') {
    const { request } = payload as { request: { profile_id: string; routing?: LlmSettingsState['model_routing'] } };
    llm = { ...llm, assistant_profile_id: request.profile_id, model_routing: request.routing };
    return structuredClone(llm);
  }
  if (command === 'save_llm_settings') return structuredClone(llm);
  return null;
}, { shouldMockEvents: true });

function SettingsShowcase() {
  const [reader, setReader] = useState(readStoredReaderPreferences);
  const [theme, setTheme] = useState<AppThemePresetId>('blue');
  const [scale, setScale] = useState<UiScale>(Number(params.get('scale') ?? 1) as UiScale);
  const [endpoint, setEndpoint] = useState('neuink-account');
  const [search, setSearch] = useState(false);
  const [sidebar, setSidebar] = useState(false);
  const [target, setTarget] = useState<SettingsNavigationTarget | undefined>(() => {
    const sections = { index: 'index-quick', account: 'data-cloud-account', models: 'models-global', official: 'parser-mineru-official', parser: 'parser-mineru-official', translation: 'translation-service', data: 'data-workspace', tools: 'tools-research' };
    const entry = Object.entries(sections).find(([key]) => params.has(key));
    return entry && { id: entry[1], nonce: 1 };
  });
  const nonce = useRef(1);
  const navigate = (id: string) => setTarget({ id, nonce: ++nonce.current });
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  return <TooltipProvider><ToastContext.Provider value={{ notify: () => 'showcase', dismiss: () => undefined }}><AppearanceProvider>
    <div className="flex flex-wrap items-center gap-2 border-b bg-card p-2"><span className="text-xs">设置预览 · 示例数据，修改不影响资料库</span>
      <Button size="xs" variant="outline" onClick={() => setSearch(true)}>全局搜索</Button>
      <Button size="xs" variant="outline" onClick={() => setSidebar(value => !value)}>侧栏搜索</Button></div>
    <div style={{ display: 'flex', width: '100%', height: 'calc(100vh - 42px)' }}>
      {sidebar && <div style={{ width: 300, minWidth: 220 }}><SearchPanel root={null} status="ready" onOpenResult={() => undefined} onOpenSetting={navigate} /></div>}
      <div style={{ minWidth: 0, width: params.has('width') ? `min(100%, ${Number(params.get('width'))}px)` : '100%', height: `calc((100vh - 42px) / ${scale})`, zoom: scale }}>
        <SettingsPanel navigationTarget={target} onOpenMineruClientGuide={() => undefined} parserEndpoint={endpoint} readerPreferences={reader} themePreset={theme} themePresets={APP_THEME_PRESETS} uiScale={scale}
          onParserEndpointChange={setEndpoint} onReaderPreferencesChange={setReader} onThemePresetChange={setTheme} onUiScaleChange={setScale} workspaceRoot="settings-showcase" />
      </div>
    </div>
    <SearchDialog open={search} root={null} status="ready" onOpenChange={setSearch} onOpenResult={() => undefined} onOpenSetting={navigate} />
  </AppearanceProvider></ToastContext.Provider></TooltipProvider>;
}
createRoot(document.getElementById('root')!).render(<SettingsShowcase />);

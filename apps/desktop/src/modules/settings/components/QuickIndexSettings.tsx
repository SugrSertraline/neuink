import { useContext, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { LoadingStatus } from '@/components/ui/loading-status';
import { useActionNotice } from '@/shared/hooks/useActionNotice';
import { Progress } from '@/components/ui/progress';
import { useSearchIndexStatus, WorkspaceIndexContext } from '@/modules/search/hooks/useSearchIndexStatus';
import { buildSearchIndexes, useIndexJob } from '@/modules/search/indexJobs';
import {
  getRerankSettings, getTextModelSettings, getVisualEmbeddingSettings, getVisualIndexStatus,
  getVisualRuntimeState, installRecommendedTextModel, listRecommendedTextModels,
  downloadVisualWeights, installVisualRuntime, listRecommendedVisualModels,
  runRetrievalSelfCheck, saveTextModelSettings, type RecommendedTextModelState, type RetrievalCheck,
  type TextModelSettingsState
} from '@/shared/ipc/workspaceApi';
import type { SettingsTab } from '../settingsCatalog';
import { SettingsGroup, SettingRow } from './SettingsPrimitives';

const CHECK_LABEL: Record<RetrievalCheck['name'], string> = {
  text_model: '语义搜索', library: '资料库', visual_model: '图片与图表', rerank: '结果重排'
};

type QuickProps = { root: string; onConfigure: (tab: SettingsTab) => void };

// Respect existing API and custom directory choices, even when they're temporarily unavailable.
async function readTextSetup() {
  const model = await getTextModelSettings();
  if (model.available || model.provider !== 'local_onnx' || model.model_dir) return { model, candidate: null };
  const options = await listRecommendedTextModels();
  const candidate = options.find(item => item.installed && item.installed_dir)
    ?? options.find(item => item.model.id === 'multilingual-e5-small-qs' && item.model.directly_installable);
  return { model, candidate };
}

async function activateLocalModel(candidate: RecommendedTextModelState) {
  const installed = candidate.installed ? candidate : await installRecommendedTextModel(candidate.model.id);
  if (!installed.installed_dir) throw new Error('没有找到已安装的模型，请在文本模型中检查安装目录。');
  // A download can outlive the settings panel. Never overwrite a subsequent manual selection.
  const current = await getTextModelSettings();
  if (current.provider !== 'local_onnx' || current.model_dir) {
    throw new Error('文本模型已更改，请确认当前模型后重新构建。');
  }
  const saved = await saveTextModelSettings({
    provider: 'local_onnx', model_dir: installed.installed_dir, timeout_ms: current.timeout_ms,
    endpoint: current.endpoint, model: current.model, dimensions: current.dimensions
  });
  if (!saved.available) throw new Error(saved.message || '本地模型无法使用，请检查文本模型设置。');
}

async function readVisualSetup(root: string) {
  const [model, index] = await Promise.all([getVisualEmbeddingSettings(), root ? getVisualIndexStatus(root) : null]);
  const remote = model.provider === 'qwen_api';
  // Only offer the bundled service workflow for the default local, on-demand endpoint.
  const automatic = model.provider === 'qwen_local' && model.startup === 'on_demand'
    && (!model.endpoint || model.endpoint.replace(/\/+$/, '') === 'http://127.0.0.1:8765');
  const local = !index?.built && automatic
    ? (await listRecommendedVisualModels()).find(entry => entry.current_default) : undefined;
  const runtime = local ? await getVisualRuntimeState(local.id) : null;
  const usable = remote ? !!model.endpoint && model.has_api_key : !!runtime?.dependencies_installed && runtime.model_present;
  const install = local && !usable ? { id: local.id, size: local.weights_megabytes, weightsOnly: !!runtime?.dependencies_installed } : null;
  return { built: !!index?.built, usable, remote, install, endpoint: model.endpoint };
}

async function activateVisualModel(setup: Awaited<ReturnType<typeof readVisualSetup>>) {
  if (!setup.install) return;
  const { id, weightsOnly } = setup.install;
  const runtime = weightsOnly ? await downloadVisualWeights(id) : await installVisualRuntime(id);
  if (!runtime.dependencies_installed || !runtime.model_present) {
    throw new Error(runtime.model_error || '图像模型安装未完成，请到图像模型页检查。');
  }
  const current = await getVisualEmbeddingSettings();
  if (current.provider !== 'qwen_local' || current.startup !== 'on_demand' || current.endpoint !== setup.endpoint) {
    throw new Error('图像服务已更改，请确认当前配置后重新构建。');
  }
}

function textDescription(model: TextModelSettingsState, candidate?: RecommendedTextModelState | null) {
  if (candidate) {
    const name = candidate.model.id === 'multilingual-e5-small-qs' ? '多语言 E5 Small' : candidate.model.display_name;
    return candidate.installed ? `使用已安装的 ${name} 在本机建立索引。`
      : `下载 ${name}（权重约 ${candidate.model.onnx_megabytes} MB），自动在本机建立索引。`;
  }
  if (!model.available) return '当前模型不可用。请检查已选的模型或服务连接。';
  return model.provider === 'api'
    ? `构建时会将文本发送到已配置的 ${model.model || '远程'} API，可能产生费用。`
    : `${model.loaded_model_name || '本地模型'} · 文本在本机处理`;
}

export function QuickIndexSettings({ root, onConfigure }: QuickProps) {
  const job = useIndexJob(root);
  const shared = useContext(WorkspaceIndexContext);
  const [retry, setRetry] = useState(0);
  const fallback = !shared || (!!shared.error && retry > 0);
  const local = useSearchIndexStatus({ root, enabled: fallback, refreshKey: retry });
  const status = fallback ? local.searchIndexStatus : shared.root === root ? shared.status : null;
  const statusError = !fallback ? shared.error : local.searchIndexError;
  const build = shared?.build?.root === root ? shared.build : null;
  const running = build?.state === 'running' || build?.state === 'queued';
  const active = job.active ?? (running ? 'text' : null);
  const percent = running && build.total > 0 ? Math.min(100, Math.round(100 * build.completed / build.total)) : null;
  const [text, setText] = useState<Awaited<ReturnType<typeof readTextSetup>> | null>();
  const [visual, setVisual] = useState<Awaited<ReturnType<typeof readVisualSetup>> | null>();
  const [rerank, setRerank] = useState<Awaited<ReturnType<typeof getRerankSettings>> | null>();
  const [checking, setChecking] = useState(false);
  const [checks, setChecks] = useState<RetrievalCheck[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const announce = useActionNotice(setNotice);

  useEffect(() => {
    let current = true;
    void readTextSetup().catch(() => null).then(next => { if (current) setText(next); });
    void readVisualSetup(root).catch(() => null).then(next => { if (current) setVisual(next); });
    void getRerankSettings().catch(() => null).then(next => { if (current) setRerank(next); });
    return () => { current = false; };
  }, [root, job.revision, retry]);

  const check = async () => {
    setChecking(true);
    setError('');
    setChecks([]);
    try {
      setChecks(await runRetrievalSelfCheck(root));
      setRetry(value => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause) || '自检失败。');
    } finally {
      setChecking(false);
    }
  };

  const start = async (kind: 'text' | 'visual') => {
    if (!root || active || checking) return;
    setNotice('');
    setChecks([]);
    const candidate = text?.candidate;
    const result = await buildSearchIndexes(root, { text: kind === 'text', visual: kind === 'visual' }, {
      text: candidate ? () => activateLocalModel(candidate) : undefined,
      visual: visual?.install ? () => activateVisualModel(visual) : undefined
    });
    if (!result) return;
    if (result.errors[kind]) return;
    if (result.text?.status.semantic_status === 'needs_build') announce('构建期间资料有变化，请继续更新文本索引。', 'info');
    else if (result.visual?.document_count === 0) announce('未找到可建立索引的 PDF 页面或图表。', 'info');
    else announce(kind === 'text' ? '文本索引已更新' : '图像索引已更新');
  };

  const ready = text?.model.available && (status?.semantic_status === 'ready_disk' || status?.semantic_status === 'ready_memory');
  const empty = status?.semantic_document_count === 0;
  const failed = job.errors.text || (build?.state === 'failed' && !ready && build.error);
  const textAction = text?.candidate ? text.candidate.installed ? '启用并构建' : '下载并构建'
    : failed ? '重试构建' : status?.semantic_disk_cache_record_count ? '更新文本索引' : '构建文本索引';
  const disabled = !!active || checking;
  const textHint = active === 'text' && job.preparing ? '正在准备本地模型，完成后会自动构建索引。' : !root ? '打开资料库后即可构建文本索引。' : statusError ? '暂时无法读取资料库索引。'
    : empty ? '导入论文或添加笔记后即可构建索引。' : text === null ? '暂时无法读取文本模型。'
    : text && status ? ready && text.model.provider === 'api'
      ? `使用远程模型 ${text.model.model || 'API'}` : textDescription(text.model, text.candidate) : '正在读取当前资料库。';
  const visualHint = visual?.built ? '已建立索引，可按内容查找 PDF 页面和图表。'
    : visual?.install && !!status?.document_count
      ? `按内容查找 PDF 页面和图表。需下载约 ${(visual.install.size / 1000).toFixed(1)} GB 的模型${visual.install.weightsOnly ? '' : '并安装本地依赖'}。`
    : visual?.usable && visual.remote ? '构建时会将页面与图表发送到已配置的 API，可能产生费用。'
    : visual === null ? '无法读取图像服务状态，请检查图像模型。' : '按内容查找 PDF 页面和图表。';
  const rerankLabel = !rerank ? '状态未知' : rerank.mode !== 'cross_encoder' ? '未启用'
    : rerank.transport === 'api' ? (rerank.api_endpoint && rerank.api_model ? '远程 API' : '待配置')
    : rerank.model_present ? '本地模型' : '待配置';

  return <>
    <SettingsGroup>
      <SettingRow className="settings-index-row" label="语义搜索" description={textHint}>
        {active === 'text' ? <LoadingStatus label={job.preparing ? '正在准备模型…' : percent === null ? '正在构建…' : `正在构建 ${percent}%`} />
          : !root || empty ? <span className="text-muted-foreground">暂无内容</span>
          : statusError || text === null ? <Button size="sm" variant="outline" onClick={() => setRetry(value => value + 1)}>重试</Button>
          : !text || !status ? <LoadingStatus label="检查中" />
          : ready && !failed ? <span className="text-success">已就绪 · {status.semantic_document_count} 条</span>
          : text.model.available || text.candidate ? <Button size="sm" disabled={disabled} onClick={() => void start('text')}>{textAction}</Button>
          : <Button size="sm" variant="outline" onClick={() => onConfigure('index-text')}>检查文本模型</Button>}
      </SettingRow>
      {active === 'text' && percent !== null && <Progress className="mt-1 h-1" value={percent} aria-label="文本索引构建进度" />}
      {failed && active !== 'text' && <p role="alert" className="break-words text-xs text-destructive">{failed}</p>}
      {notice && <p role="status" className="text-xs text-muted-foreground">{notice}</p>}
    </SettingsGroup>
    <SettingsGroup title="可选增强">
      <SettingRow className="settings-index-row" label="图片与图表" description={visualHint}>
        {active === 'visual' ? <LoadingStatus label={job.preparing ? '正在安装图像模型…' : '正在构建…'} />
          : visual === undefined ? <LoadingStatus label="检查中" />
          : (visual?.usable || visual?.install) && !visual.built && root && !!status?.document_count
            ? <Button size="sm" variant="outline" disabled={disabled} onClick={() => void start('visual')}>{visual.install ? '安装并构建' : '构建图像索引'}</Button>
            : <Button size="sm" variant="outline" onClick={() => onConfigure('index-visual')}>{visual?.built ? '管理图像索引' : '设置图像模型'}</Button>}
      </SettingRow>
      {job.errors.visual && active !== 'visual' && <p role="alert" className="break-words text-xs text-destructive">
        {job.errors.visual.includes('uv_missing') ? '未找到 uv，请先安装 uv 或在图像模型中选择其他服务。' : job.errors.visual}
      </p>}
      <SettingRow className="settings-index-row" label="结果重排" description={`${rerankLabel} · 将更相关的段落排在前面。`}>
        <Button size="sm" variant="outline" onClick={() => onConfigure('index-rerank')}>设置结果重排</Button>
      </SettingRow>
    </SettingsGroup>
    <SettingsGroup title="搜索诊断" description="找不到预期结果时，检查资料库和已配置的服务。自检可能调用远程 API。"
      action={<Button size="sm" variant="outline" disabled={disabled || !root} onClick={() => void check()}>
        {checking ? <LoadingStatus label="检查中…" /> : '一键自检'}
      </Button>}>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {!!checks.length && <ul className="space-y-2 text-xs leading-5" data-testid="self-check-results" aria-live="polite">
        {checks.map(item => <li key={item.name}>
          <span className={item.ok ? 'text-success' : 'text-destructive'}>{CHECK_LABEL[item.name]} · {item.ok ? '通过' : '未通过'}</span>
          <span className="ml-2 text-muted-foreground">{item.ms} ms</span>
          <p className="break-words text-muted-foreground">{item.detail}</p>
        </li>)}
      </ul>}
    </SettingsGroup>
  </>;
}

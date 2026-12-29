import { useActionNotice } from '@/shared/hooks/useActionNotice';
import { useEffect, useState } from 'react';
import {
  downloadVisualWeights,
  getVisualEmbeddingSettings,
  getVisualRuntimeState,
  getVisualServiceStatus,
  installVisualRuntime,
  listRecommendedVisualModels,
  resetHdSoftorTracker,
  saveVisualEmbeddingSettings,
  startVisualService,
  type HdSoftorSettings,
  type RecommendedVisualModel,
  type VisualEmbeddingProviderKind,
  type VisualEmbeddingSettingsState,
  type VisualFusionSettings,
  type VisualRuntimeState,
  type VisualServiceStatus
} from '@/shared/ipc/workspaceApi';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ServiceKeyInput } from './ServiceKeyInput';
import { buildSearchIndexes, indexModelChanged, useIndexJob } from '@/modules/search/indexJobs';
import { SettingsGroup, SettingRow, SettingSelect, SettingSwitch } from './SettingsPrimitives';

const PROVIDER_OPTIONS: ReadonlyArray<{ value: VisualEmbeddingProviderKind; label: string }> = [
  { value: 'qwen_local', label: '本地服务（Qwen2B）' },
  { value: 'qwen_api', label: '远程 API（https）' }
];

type FusionChoice = 'hd_softor_safe' | 'hd_softor_base' | 'append_gated' | 'weighted';

const FUSION_OPTIONS: ReadonlyArray<{ value: FusionChoice; label: string }> = [
  { value: 'hd_softor_safe', label: '自适应融合 HD-SoftOR (Safe)' },
  { value: 'hd_softor_base', label: '自适应融合 HD-SoftOR (Base)' },
  { value: 'append_gated', label: '门控追加' },
  { value: 'weighted', label: '固定加权 RRF' }
];

const DEFAULT_HD_SOFTOR: HdSoftorSettings = {
  variant: 'safe',
  candidate_gate: 'poisson_d2',
  score_map: 'softplus',
  alpha: 0,
  ema_alpha: 0.03,
  ema_window: 100
};

function withHd(fusion: VisualFusionSettings): HdSoftorSettings {
  return { ...DEFAULT_HD_SOFTOR, ...(fusion.hd_softor ?? {}) };
}

function choiceFrom(fusion: VisualFusionSettings): FusionChoice {
  if (fusion.mode === 'weighted') return 'weighted';
  if (fusion.mode === 'append_gated') return 'append_gated';
  return withHd(fusion).variant === 'base' ? 'hd_softor_base' : 'hd_softor_safe';
}

function applyChoice(fusion: VisualFusionSettings, choice: FusionChoice): VisualFusionSettings {
  const hdSoftor = withHd(fusion);
  if (choice === 'weighted') return { ...fusion, mode: 'weighted', hd_softor: hdSoftor };
  if (choice === 'append_gated') return { ...fusion, mode: 'append_gated', hd_softor: hdSoftor };
  return {
    ...fusion,
    mode: 'hd_softor',
    hd_softor: { ...hdSoftor, variant: choice === 'hd_softor_base' ? 'base' : 'safe' }
  };
}

/**
 * Unified Visual Encoding Service section: connection settings, local model/runtime
 * installation, visual index preparation, and the fusion strategy.
 * Weights, timeout, gate and startup stay hidden.
 */
export function VisualSettingsSection({ active, root }: { active: boolean; root: string }) {
  const indexJob = useIndexJob(root);
  const settingUp = indexJob.active === 'visual' && !!indexJob.preparing;
  const [saved, setSaved] = useState<VisualEmbeddingSettingsState | null>(null);
  const [provider, setProvider] = useState<VisualEmbeddingProviderKind>('qwen_local');
  const [fusionChoice, setFusionChoice] = useState<FusionChoice>('hd_softor_safe');
  const [endpoint, setEndpoint] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [rerankEnabled, setRerankEnabled] = useState(false);
  const [rerankEndpoint, setRerankEndpoint] = useState('');
  const [rerankModel, setRerankModel] = useState('Qwen/Qwen3-VL-Reranker-8B');
  const [rerankTop, setRerankTop] = useState(10);
  const [rerankTimeout, setRerankTimeout] = useState(12000);
  const [rerankApiKey, setRerankApiKey] = useState('');
  const [clearRerankKey, setClearRerankKey] = useState(false);
  const [visualModels, setVisualModels] = useState<RecommendedVisualModel[]>([]);
  const [runtimes, setRuntimes] = useState<Record<string, VisualRuntimeState | null>>({});
  const [serviceStatus, setServiceStatus] = useState<VisualServiceStatus | null>(null);
  const [manualModel, setManualModel] = useState<string | null>(null);
  const [reuseDirs, setReuseDirs] = useState<Record<string, string>>({});
  const [installing, setInstalling] = useState<string | null>(null);
  const [startingService, setStartingService] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const announce = useActionNotice(setNotice);
  const [prepared, setPrepared] = useState<string | null>(null);

  const loadAll = async () => {
    const [settings, models, status] = await Promise.all([
      getVisualEmbeddingSettings(),
      listRecommendedVisualModels().catch(() => [] as RecommendedVisualModel[]),
      getVisualServiceStatus().catch(() => null)
    ]);
    const runtimePairs = await Promise.all(
      models.map(async (model) => [model.id, await getVisualRuntimeState(model.id).catch(() => null)] as const)
    );
    setSaved(settings);
    setProvider(settings.provider === 'qwen_api' ? 'qwen_api' : 'qwen_local');
    setFusionChoice(choiceFrom(settings.fusion));
    setEndpoint(settings.endpoint ?? '');
    setApiKey('');
    setRerankEnabled(settings.rerank.enabled);
    setRerankEndpoint(settings.rerank.endpoint ?? '');
    setRerankModel(settings.rerank.model);
    setRerankTop(settings.rerank.top_candidates);
    setRerankTimeout(settings.rerank.timeout_ms);
    setRerankApiKey('');
    setClearRerankKey(false);
    setVisualModels(models);
    setRuntimes(Object.fromEntries(runtimePairs));
    setServiceStatus(status);
  };

  useEffect(() => {
    if (!active || settingUp) return;
    let cancelled = false;
    void loadAll().catch(() => {
      if (!cancelled) setError('未能读取视觉编码设置。');
    });
    return () => {
      cancelled = true;
    };
  }, [active, settingUp]);

  const persist = async () => {
    if (!saved) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await saveVisualEmbeddingSettings({
        provider,
        endpoint: endpoint.trim() ? endpoint.trim() : null,
        // Preserve untouched engineering settings on save.
        timeout_ms: saved.timeout_ms,
        startup: saved.startup ?? 'on_demand',
        fusion: applyChoice(saved.fusion, fusionChoice),
        ...(apiKey ? { api_key: apiKey } : {}),
        rerank: {
          enabled: rerankEnabled,
          endpoint: rerankEndpoint.trim() ? rerankEndpoint.trim() : null,
          model: rerankModel.trim(),
          top_candidates: rerankTop,
          timeout_ms: rerankTimeout,
          ...(rerankApiKey
            ? { api_key: rerankApiKey }
            : clearRerankKey
              ? { api_key: '' }
              : {})
        }
      });
      setSaved(result);
      indexModelChanged(root, 'visual');
      setProvider(result.provider === 'qwen_api' ? 'qwen_api' : 'qwen_local');
      setFusionChoice(choiceFrom(result.fusion));
      setEndpoint(result.endpoint ?? '');
      setApiKey('');
      setRerankEnabled(result.rerank.enabled);
      setRerankEndpoint(result.rerank.endpoint ?? '');
      setRerankModel(result.rerank.model);
      setRerankTop(result.rerank.top_candidates);
      setRerankTimeout(result.rerank.timeout_ms);
      setRerankApiKey('');
      setClearRerankKey(false);
      announce('视觉编码服务设置已保存。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause) || '未能保存视觉编码设置。');
    } finally {
      setBusy(false);
    }
  };

  const resetHistory = async () => {
    if (!root) return;
    setResetting(true);
    setError(null);
    setNotice(null);
    try {
      await resetHdSoftorTracker(root);
      announce('已重置自适应历史。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause) || '未能重置自适应历史。');
    } finally {
      setResetting(false);
    }
  };

  const prepare = async () => {
    setPreparing(true);
    setError(null);
    setPrepared(null);
    try {
      const job = await buildSearchIndexes(root, { text: false, visual: true });
      if (!job) return;
      if (!job.visual) throw new Error(job.errors.visual);
      const result = job.visual;
      setPrepared(
        result.document_count === 0
          ? '当前资料库还没有可编码的图片或页面，未生成索引。'
          : `已写入索引：${result.entry_count} 篇 / ${result.asset_count} 个图表资产 / ${result.document_count} 个向量源（本次用到 ${result.embedded_count} 个）。`
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause) || '未能准备视觉索引。');
    } finally {
      setPreparing(false);
    }
  };

  const installRuntime = async (id: string) => {
    setInstalling(id);
    setError(null);
    setNotice(null);
    try {
      const reuse = reuseDirs[id]?.trim();
      const state = await installVisualRuntime(id, reuse ? reuse : null);
      setRuntimes((prev) => ({ ...prev, [id]: state }));
      if (state.dependencies_installed && state.model_present) {
        announce('视觉服务已就绪，点击“启动服务”即可。');
      } else setNotice(`依赖已安装，但权重缺失${state.model_error ? `：${state.model_error}` : ''}。`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(
        message.includes('uv_missing')
          ? '未找到 uv（Python 环境管理器），请先安装 uv 后重试。'
          : `安装失败：${message}`
      );
    } finally {
      setInstalling(null);
    }
  };

  const downloadWeights = async (id: string) => {
    setInstalling(id);
    setError(null);
    setNotice(null);
    try {
      const reuse = reuseDirs[id]?.trim();
      const state = await downloadVisualWeights(id, reuse ? reuse : null);
      setRuntimes((prev) => ({ ...prev, [id]: state }));
      announce('视觉模型权重已下载，点击“启动服务”即可。');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(`权重下载失败：${message}`);
      const fresh = await getVisualRuntimeState(id).catch(() => null);
      if (fresh) setRuntimes((prev) => ({ ...prev, [id]: fresh }));
    } finally {
      setInstalling(null);
    }
  };

  const startService = async (id: string) => {
    setError(null);
    setNotice(null);
    setStartingService(true);
    try {
      const pid = await startVisualService(id);
      const status = await getVisualServiceStatus().catch(() => null);
      if (status) setServiceStatus(status);
      announce(
        status?.running
          ? `视觉服务运行中${status.dimensions ? `（${status.dimensions} 维）` : ''}。`
          : pid === 0
            ? '视觉服务已在运行。'
            : `视觉服务已启动（进程 ${pid}）。`
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause) || '未能启动视觉服务。');
    } finally {
      setStartingService(false);
    }
  };

  const isApi = provider === 'qwen_api';

  return (
    <SettingsGroup id="tools-visual">
      {error && <p role="alert" className="mt-2 text-xs leading-5 text-destructive">{error}</p>}
      <SettingSelect
        id="tools-visual-provider"
        label="编码方式"
        description="选择本机 Qwen 视觉服务，或兼容的远程 HTTPS 接口。"
        disabled={!saved || busy || indexJob.active === 'visual'}
        value={provider}
        options={PROVIDER_OPTIONS}
        onValueChange={(value) => setProvider(value as VisualEmbeddingProviderKind)}
      />
      <SettingSelect
        id="tools-visual-fusion"
        label="融合策略"
        description="按资料库里未标注的检索历史调整文本与视觉通道的权重。"
        disabled={!saved || busy || indexJob.active === 'visual'}
        value={fusionChoice}
        options={FUSION_OPTIONS}
        onValueChange={(value) => setFusionChoice(value as FusionChoice)}
      />
      <SettingRow
        id="tools-visual-endpoint"
        label="服务地址"
        description={isApi ? '远程端点，例如 https://example.com/v1' : '本地服务默认 http://127.0.0.1:8765'}
      >
        <Input
          aria-label="视觉服务地址"
          className="w-full min-w-0 font-mono text-xs"
          disabled={!saved || busy || indexJob.active === 'visual'}
          value={endpoint}
          onChange={(event) => setEndpoint(event.target.value)}
        />
      </SettingRow>
      {isApi && (
        <SettingRow
          id="tools-visual-key"
          label="访问密钥"
          description="留空沿用已保存的密钥。"
        >
          <ServiceKeyInput
            aria-label="视觉服务密钥"
            serviceName="视觉服务"
            stored={saved?.has_api_key && endpoint.trim() === (saved.endpoint ?? '').trim()
              ? { service: 'visual', endpoint } : undefined}
            className="w-full min-w-0 font-mono text-xs"
            disabled={!saved || busy || indexJob.active === 'visual'}
            placeholder="输入 API 密钥"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
          />
        </SettingRow>
      )}

      <SettingSwitch
        id="tools-visual-rerank-enabled"
        label="视觉重排（实验性）"
        description="默认关闭。开启后，带视觉意图的文本查询会把前若干视觉候选图片与问题发送到所配置的重排服务；实测每次增加约 1.7–8.8 秒延迟，失败时保持原相似度顺序。"
        disabled={!saved || busy || indexJob.active === 'visual'}
        checked={rerankEnabled}
        onCheckedChange={setRerankEnabled}
      />
      {rerankEnabled && (
        <div className="mt-2 space-y-1 border-l border-border pl-3">
          <SettingRow
            id="tools-visual-rerank-endpoint"
            label="重排服务地址"
            description="例如 https://api.siliconflow.cn/v1/rerank；候选图片与查询文本会发送到该地址。"
          >
            <Input
              aria-label="视觉重排服务地址"
              className="w-full min-w-0 font-mono text-xs"
              disabled={!saved || busy || indexJob.active === 'visual'}
              value={rerankEndpoint}
              onChange={(event) => setRerankEndpoint(event.target.value)}
            />
          </SettingRow>
          <SettingRow id="tools-visual-rerank-model" label="重排模型">
            <Input
              aria-label="视觉重排模型"
              className="w-full min-w-0 font-mono text-xs"
              disabled={!saved || busy || indexJob.active === 'visual'}
              value={rerankModel}
              onChange={(event) => setRerankModel(event.target.value)}
            />
          </SettingRow>
          <SettingRow id="tools-visual-rerank-top" label="重排候选数" description="1–20，仅对得分最高的这些候选重排。">
            <Input
              aria-label="视觉重排候选数"
              type="number"
              min={1}
              max={20}
              className="w-full min-w-0 font-mono text-xs"
              disabled={!saved || busy || indexJob.active === 'visual'}
              value={rerankTop}
              onChange={(event) => setRerankTop(Number(event.target.value))}
            />
          </SettingRow>
          <SettingRow id="tools-visual-rerank-timeout" label="重排超时（毫秒）" description="500–30000。">
            <Input
              aria-label="视觉重排超时"
              type="number"
              min={500}
              max={30000}
              className="w-full min-w-0 font-mono text-xs"
              disabled={!saved || busy || indexJob.active === 'visual'}
              value={rerankTimeout}
              onChange={(event) => setRerankTimeout(Number(event.target.value))}
            />
          </SettingRow>
          <SettingRow id="tools-visual-rerank-key" label="重排访问密钥" description="只写字段：不填则保留已保存的密钥。">
            <div className="flex w-full items-center gap-2">
              <Input
                aria-label="视觉重排密钥"
                type="password"
                className="w-full min-w-0 font-mono text-xs"
                disabled={!saved || busy || indexJob.active === 'visual'}
                placeholder={
                  clearRerankKey
                    ? '保存后清除'
                    : saved?.rerank.has_api_key
                      ? '已保存（留空不修改）'
                      : '尚未设置'
                }
                value={rerankApiKey}
                onChange={(event) => {
                  setRerankApiKey(event.target.value);
                  if (event.target.value) setClearRerankKey(false);
                }}
              />
              {saved?.rerank.has_api_key && !clearRerankKey && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!saved || busy || indexJob.active === 'visual'}
                  onClick={() => {
                    setRerankApiKey('');
                    setClearRerankKey(true);
                  }}
                >
                  清除重排密钥
                </Button>
              )}
            </div>
          </SettingRow>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!saved || busy || indexJob.active === 'visual'} onClick={() => void persist()}>
          保存视觉设置
        </Button>
        <Button size="sm" variant="outline" disabled={preparing || !root || !!indexJob.active || !!installing || busy || startingService} onClick={() => void prepare()}>
          {settingUp ? '正在安装图像模型…' : preparing || indexJob.active === 'visual' ? '正在编码…' : '准备视觉索引'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!root || busy || resetting}
          onClick={() => void resetHistory()}
        >
          {resetting ? '正在重置…' : '重置自适应历史'}
        </Button>
      </div>

      {saved && (
        <p className="mt-2 text-xs leading-5 text-muted-foreground" data-testid="visual-status">
          {saved.provider === 'retired'
            ? '当前视觉编码方式已停用，请改选本地服务或远程 API。'
            : `当前：${saved.provider === 'qwen_api' ? '远程 API' : '本地服务'}${saved.has_api_key ? '（已保存密钥）' : ''}。`}
        </p>
      )}
      {notice && (
        <p className="mt-1 text-xs leading-5 text-muted-foreground" data-testid="visual-notice">
          {notice}
        </p>
      )}
      {prepared && (
        <p className="mt-1 text-xs leading-5 text-muted-foreground" data-testid="visual-prepare-result">
          {prepared}
        </p>
      )}

      {!isApi && visualModels.length > 0 && (
        <div className="mt-3 overflow-hidden rounded-md border border-border">
          <div className="bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground">
            本机视觉模型与服务
          </div>
          <ul className="divide-y divide-border">
            {visualModels.map((model) => {
              const runtime = runtimes[model.id];
              const isInstalled = Boolean(runtime?.dependencies_installed && runtime?.model_present);
              const needsWeightsOnly = Boolean(runtime?.dependencies_installed && !runtime?.model_present);
              const isDefaultRunning = model.id === 'qwen3-vl-embedding-2b' && Boolean(serviceStatus?.running);
              return (
                <li
                  key={model.id}
                  className="px-3 py-2.5 text-xs leading-5"
                  data-testid={`recommended-visual-${model.id}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-[13px] font-medium text-foreground">{model.display_name}</span>
                      <span className="text-muted-foreground">
                        {model.dimensions} 维 · {model.weights_megabytes} MB
                      </span>
                      <a
                        className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
                        href={model.homepage}
                        target="_blank"
                        rel="noreferrer"
                      >
                        模型页
                      </a>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge
                        variant={isDefaultRunning || isInstalled ? 'secondary' : 'outline'}
                        data-testid={model.id === 'qwen3-vl-embedding-2b' ? 'visual-service-status' : `visual-runtime-${model.id}`}
                      >
                        {startingService && model.id === 'qwen3-vl-embedding-2b'
                          ? '服务启动中…'
                          : isDefaultRunning
                            ? `服务运行中${serviceStatus?.dimensions ? ` · ${serviceStatus.dimensions} 维` : ''}`
                            : isInstalled
                              ? '已就绪'
                              : needsWeightsOnly
                                ? '缺少权重'
                                : '未安装'}
                      </Badge>
                      {isInstalled ? (
                        <Button
                          size="sm"
                          variant={isDefaultRunning ? 'outline' : 'default'}
                          disabled={startingService || isDefaultRunning || indexJob.active === 'visual'}
                          onClick={() => void startService(model.id)}
                        >
                          {startingService ? '启动中…' : isDefaultRunning ? '服务运行中' : '启动服务'}
                        </Button>
                      ) : needsWeightsOnly ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={installing !== null || indexJob.active === 'visual'}
                          onClick={() => void downloadWeights(model.id)}
                        >
                          {installing === model.id ? '下载中…' : '下载权重'}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={installing !== null || indexJob.active === 'visual'}
                          onClick={() => void installRuntime(model.id)}
                        >
                          {installing === model.id ? '安装中…' : '一键安装'}
                        </Button>
                      )}
                    </div>
                  </div>
                  <p className="mt-1 text-muted-foreground">{model.note}</p>
                  {needsWeightsOnly && runtime?.model_error && (
                    <p className="mt-1 text-destructive">{runtime.model_error}</p>
                  )}
                  <section className="mt-1.5 text-muted-foreground">
                    <Button size="xs" variant="ghost" aria-expanded={manualModel === model.id}
                      onClick={() => setManualModel(manualModel === model.id ? null : model.id)}>
                      {manualModel === model.id ? '收起安装说明' : '复用本地权重或手动安装'}
                    </Button>
                    {manualModel === model.id && <div className="mt-2 space-y-2 rounded bg-muted/40 p-2.5">
                      <p className="text-[11px] leading-4">
                        建议安装路径：<code className="select-all break-all font-mono text-foreground">{model.install_path}</code>
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          aria-label={`${model.display_name} 本地模型目录（可选）`}
                          className="h-7 min-w-0 flex-1 font-mono text-[11px]"
                          placeholder="已有权重目录（留空则自动下载）"
                          value={reuseDirs[model.id] ?? ''}
                          onChange={(event) =>
                            setReuseDirs({ ...reuseDirs, [model.id]: event.target.value })
                          }
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={installing !== null || indexJob.active === 'visual'}
                          onClick={() => void installRuntime(model.id)}
                        >
                          {installing === model.id ? '安装中…' : isInstalled ? '重新安装' : '使用此目录安装'}
                        </Button>
                      </div>
                      {model.install_commands.length > 0 && (
                        <code className="block select-all whitespace-pre-wrap break-all rounded bg-muted px-2 py-1.5 font-mono text-[11px] leading-4 text-foreground">
                          {model.install_commands.join('\n')}
                        </code>
                      )}
                    </div>}
                  </section>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </SettingsGroup>
  );
}

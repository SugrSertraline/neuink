import { useEffect, useState } from 'react';
import { Database, Images, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/shared/hooks/useToast';
import { getVisualIndexStatus, type SearchIndexBuildStatus, type SearchIndexStatus, type VisualIndexStatus } from '@/shared/ipc/workspaceApi';
import { useEmbeddingStatus } from '../hooks/useEmbeddingStatus';
import { useSearchIndexStatus } from '../hooks/useSearchIndexStatus';
import { buildSearchIndexes, useIndexJob } from '../indexJobs';

export type IndexProps = {
  index?: { status: SearchIndexStatus | null; error: string | null };
  buildStatus?: SearchIndexBuildStatus | null;
  onOpenSetting?: (id: string) => void;
};

export function SearchIndexControl({ root, index, buildStatus, onOpenSetting, returnFocus }: IndexProps & {
  root: string; returnFocus: () => void;
}) {
  const { notify } = useToast();
  const job = useIndexJob(root);
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<{ text: boolean; visual: boolean } | null>(null);
  const [snapshot, setSnapshot] = useState<VisualIndexStatus | null>(null);
  const [visualError, setVisualError] = useState(false);
  const { embeddingStatus, embeddingError } = useEmbeddingStatus(true, job.revision);
  const local = useSearchIndexStatus({ root, enabled: !index });
  const text = index ? index.status : local.searchIndexStatus;
  const statusError = index ? index.error : local.searchIndexError;
  const build = buildStatus?.root === root ? buildStatus : null;
  const running = build?.state === 'running' || build?.state === 'queued';
  const active = job.active ?? (running ? 'text' : null);
  const percent = active === 'text' && running && build.total > 0
    ? Math.min(100, Math.round(100 * build.completed / build.total)) : null;
  useEffect(() => {
    let cancelled = false;
    void getVisualIndexStatus(root).then(next => {
      if (!cancelled) { setSnapshot(next); setVisualError(false); }
    }).catch(() => { if (!cancelled) setVisualError(true); });
    return () => { cancelled = true; };
  }, [root, job.revision]);

  const hasText = Boolean(text?.semantic_document_count);
  const textReady = text?.semantic_status === 'ready_memory' || text?.semantic_status === 'ready_disk';
  const cached = text?.semantic_disk_cache_record_count ?? 0;
  const modelMissing = embeddingStatus?.available === false;
  const canBuildText = hasText && !modelMissing;
  const textError = job.errors.text || (build?.state === 'failed' ? build.error || build.message : null);
  const visualIssue = job.errors.visual;
  const textState = modelMissing ? '待配置' : textError ? '失败' : statusError || embeddingError ? '待检查'
    : !text ? '检查中' : !hasText ? '无内容' : textReady ? '就绪' : cached ? '待更新' : '待构建';
  const visualState = visualIssue ? '失败' : visualError ? '待检查' : !snapshot ? '检查中' : snapshot.built ? '已构建' : '待构建';
  const needsText = canBuildText && (!textReady || !!textError);
  const needsVisual = !!visualIssue || (!!snapshot && !snapshot.built && text?.document_count !== 0);
  const ready = !needsText && !needsVisual;
  const selection = choices ?? { text: needsText, visual: needsVisual };
  const openManager = (next: boolean) => {
    if (next) setChoices(null);
    setOpen(next);
  };
  const prepare = async () => {
    if (active) return;
    setOpen(false);
    const result = await buildSearchIndexes(root, { text: canBuildText && selection.text, visual: selection.visual });
    if (!result) return;
    const failed = [result.errors.text && '文本', result.errors.visual && '视觉'].filter(Boolean);
    const incomplete = result.text?.status.semantic_status === 'needs_build';
    const empty = result.visual?.document_count === 0;
    const details = [
      result.text && `文本 ${result.text.rebuilt_vector_count} 条`,
      result.visual && (empty ? '暂无可编码的页面或图表' : `视觉 ${result.visual.document_count} 条`),
      failed.length > 0 && '可在搜索的索引设置中重试'
    ].filter(Boolean);
    notify({
      tone: failed.length ? 'danger' : incomplete || empty ? 'info' : 'success',
      title: failed.length ? `${failed.join('、')}索引构建失败` : incomplete ? '资料库在构建期间有新变更'
        : empty ? '视觉索引暂无可用内容' : '搜索索引已更新',
      description: details.join(' · ')
    });
  };
  const progress = job.preparing ? active === 'visual' ? '正在准备图像模型…' : '正在准备文本模型…' : active === 'visual' ? '正在构建视觉索引' : `正在构建文本索引${percent === null ? '…' : ' ' + percent + '%'}`;
  const configuration = (id: string, label: string) => onOpenSetting &&
    <Button type="button" size="xs" variant="outline" aria-label={label} onClick={() => { setOpen(false); onOpenSetting(id); }}>配置</Button>;
  return <div className="w-full min-w-0 @min-[600px]/search:ml-auto @min-[600px]/search:w-auto">
    <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground @min-[600px]/search:gap-3">
      {active ? <span role="status" className="flex min-w-0 items-center gap-1.5 text-primary" title={running ? build.message : undefined}>
        <Loader2 className="size-3.5 shrink-0 motion-safe:animate-spin" />{progress}
      </span> : <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 @max-[270px]/search:gap-x-2 @max-[270px]/search:[&_svg]:hidden" role="status">
        <span className="inline-flex items-center gap-1" title={textError || statusError || embeddingError || text?.message || undefined}>
          <Database className="size-3.5" />文本<span className={textError ? 'text-destructive' : textReady ? 'text-success' : undefined}>{textState}</span>
        </span>
        <span className="inline-flex items-center gap-1" title={visualIssue}>
          <Images className="size-3.5" />视觉<span className={visualIssue ? 'text-destructive' : snapshot?.built ? 'text-success' : undefined}>{visualState}</span>
        </span>
      </div>}
      <Dialog open={open} onOpenChange={openManager}>
        <DialogTrigger asChild>
          <Button type="button" size="xs" variant={ready || active ? 'ghost' : 'outline'} className="ml-auto shrink-0"
            disabled={!!active} aria-label="管理搜索索引">
            {active ? '构建中' : ready ? '管理索引' : textError || visualIssue ? '重试索引' : '准备索引'}
          </Button>
        </DialogTrigger>
        <DialogContent layout="bounded" className="h-auto max-h-[calc(100%-2rem)] sm:max-w-[30rem]"
          onCloseAutoFocus={event => { if (active) { event.preventDefault(); returnFocus(); } }}
          onKeyDown={event => { if (event.key !== 'Escape') event.stopPropagation(); }}>
          <DialogHeader>
            <DialogTitle>搜索索引</DialogTitle>
            <DialogDescription>默认选中待构建或待更新的索引。构建期间可继续用关键词搜索。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="divide-y border-y">
              <div className="flex items-start gap-3 py-3">
                <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                  <Checkbox className="mt-0.5" aria-label="文本索引" checked={canBuildText && selection.text}
                    disabled={!canBuildText || !!active} onCheckedChange={value => setChoices({ ...selection, text: value === true })} />
                  <span className="min-w-0 space-y-1">
                    <span className="block font-medium">文本索引 <span className="text-xs text-muted-foreground">· {textState}</span></span>
                    <span className="block text-xs leading-5 text-muted-foreground">用语义匹配条目、笔记和原文片段。{hasText && `共 ${text?.semantic_document_count} 条，${cached ? `复用已有缓存（${cached} 条），` : ''}只计算新增或改动的内容。`}</span>
                    {embeddingStatus?.model_name && <span className="block truncate text-xs text-muted-foreground">{embeddingStatus.model_name}</span>}
                    {(textError || statusError || embeddingError || modelMissing) && <span className="block text-xs text-destructive [overflow-wrap:anywhere]">
                      {textError || statusError || embeddingError || embeddingStatus?.message || '请先配置文本嵌入模型。'}
                    </span>}
                  </span>
                </label>
                {configuration(modelMissing ? 'index-quick' : 'tools-model-access', '配置文本嵌入模型')}
              </div>
              <div className="flex items-start gap-3 py-3">
                <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                  <Checkbox className="mt-0.5" aria-label="视觉索引" checked={selection.visual}
                    disabled={!!active} onCheckedChange={value => setChoices({ ...selection, visual: value === true })} />
                  <span className="min-w-0 space-y-1">
                    <span className="block font-medium">视觉索引 <span className="text-xs text-muted-foreground">· {visualState}</span></span>
                    <span className="block text-xs leading-5 text-muted-foreground">为 PDF 页面、图表和区域生成视觉向量。{snapshot?.built && `已有 ${snapshot.snapshot_count} 个快照，勾选后重新构建。`}</span>
                    {(visualIssue || visualError) && <span className="block text-xs text-destructive [overflow-wrap:anywhere]">{visualIssue || '暂时无法读取视觉索引状态。'}</span>}
                  </span>
                </label>
                {configuration('tools-visual', '配置视觉编码服务')}
              </div>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">两项会依次执行。本地构建会占用计算资源，首次可能需要几分钟。使用远程模型时，所选内容会发送给对应服务，可能产生费用。</p>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>取消</Button>
            <Button disabled={!!active || (!selection.visual && !(canBuildText && selection.text))} onClick={() => void prepare()}>
              {selection.visual && selection.text && canBuildText ? '依次构建两项' : selection.visual ? '构建视觉索引' : selection.text && canBuildText ? cached ? '更新文本索引' : '构建文本索引' : '开始构建'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
    {percent !== null && <Progress aria-label="文本索引构建进度" className="mt-1 h-1" value={percent} />}
  </div>;
}

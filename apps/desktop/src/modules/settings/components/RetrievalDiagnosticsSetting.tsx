import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { clearSearchFeedback } from '@/shared/ipc/workspaceApi';
import type { RetrievalSettingsState } from '@/shared/ipc/workspaceApi';
import { readRetrievalSettings, writeRetrievalSettings } from '@/shared/lib/retrievalMode';
import { SettingsGroup, SettingSwitch } from './SettingsPrimitives';

/**
 * Local retrieval diagnostics and feedback controls. Both logs stay under the
 * workspace cache and never leave the machine.
 */
export function RetrievalDiagnosticsSetting({
  active,
  root
}: {
  active: boolean;
  root: string;
}) {
  const [saved, setSaved] = useState<RetrievalSettingsState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void readRetrievalSettings()
      .then((settings) => {
        if (!cancelled) setSaved(settings);
      })
      .catch(() => {
        if (!cancelled) setError('未能读取检索诊断设置。');
      });
    return () => {
      cancelled = true;
    };
  }, [active]);

  const persist = (patch: Partial<RetrievalSettingsState>) => {
    if (!saved) return;
    const next = { ...saved, ...patch };
    setSaved(next);
    setBusy(true);
    setError(null);
    setNotice(null);
    void writeRetrievalSettings(next)
      .then((result) => {
        setSaved(result);
        setNotice('检索诊断设置已保存。');
      })
      .catch(() => {
        setSaved(saved);
        setError('未能保存检索诊断设置。');
      })
      .finally(() => setBusy(false));
  };

  const clearLocalFeedback = () => {
    if (!root) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    void clearSearchFeedback(root)
      .then(() => setNotice('已清除本地检索反馈记录。'))
      .catch(() => setError('未能清除本地检索反馈记录。'))
      .finally(() => setBusy(false));
  };

  return (
    <SettingsGroup
      id="tools-retrieval-diagnostics"
      title="检索诊断与本地反馈"
      description="可选记录检索过程与隐式反馈，用于后续定位问题和评测；只写入当前资料库的本地缓存。"
    >
      {error && (
        <p role="alert" className="mt-2 text-xs leading-5 text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-2 text-xs leading-5 text-muted-foreground" data-testid="retrieval-diagnostics-notice">
          {notice}
        </p>
      )}
      <SettingSwitch
        id="tools-retrieval-query-replay"
        label="保存检索诊断记录（本地）"
        description="默认关闭。开启后每次组合检索会在资料库 .neuink-cache/search/query-replay.jsonl 追加路由、融合权重、重排与降级记录；不包含密钥、片段正文或图像字节。"
        disabled={!saved || busy}
        checked={saved?.query_replay === true}
        onCheckedChange={(value) => persist({ query_replay: value })}
      />
      <SettingSwitch
        id="tools-retrieval-local-feedback"
        label="记录本地检索反馈（隐式）"
        description="默认开启，只保存在本机。来源打开、引用点击、复制回答、切换论文和“结果不好”会作为评测与 reranker 的候选信号；不发送网络请求。"
        disabled={!saved || busy}
        checked={saved?.local_feedback !== false}
        onCheckedChange={(value) => persist({ local_feedback: value })}
      />
      <div className="mt-3">
        <Button
          size="sm"
          variant="outline"
          type="button"
          disabled={!root || busy}
          onClick={clearLocalFeedback}
        >
          清除本地检索反馈
        </Button>
      </div>
    </SettingsGroup>
  );
}

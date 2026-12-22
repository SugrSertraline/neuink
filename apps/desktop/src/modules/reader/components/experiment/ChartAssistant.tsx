import { useEffect, useId, useRef, useState } from 'react';
import { LoaderCircle, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { ExperimentMetric } from './experimentData';
import type { ChartChoice } from './plotModel';

export function ChartAssistant({ metrics, choice, change }: {
  metrics: ExperimentMetric[]; choice?: ChartChoice; change: (value?: ChartChoice) => void;
}) {
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    const cancel = () => { controller.current?.abort(); controller.current = null; };
    const dismiss = () => { cancel(); setBusy(false); setOpen(false); };
    setBusy(false);
    window.addEventListener('neuink:reader-surface-change', dismiss);
    return () => { cancel(); window.removeEventListener('neuink:reader-surface-change', dismiss); };
  }, [metrics, choice]);
  function close() {
    controller.current?.abort();
    controller.current = null;
    setBusy(false); setOpen(false); setError('');
    trigger.current?.focus({ preventScroll: true });
  }
  async function generate() {
    if (controller.current) return;
    const active = new AbortController();
    controller.current = active;
    setBusy(true); setError('');
    try {
      const { recommendChart } = await import('./chartRecommendation');
      const result = await recommendChart(metrics, request, active.signal);
      if (active.signal.aborted) return;
      if (typeof result === 'string') setError(result);
      else { close(); change(result); }
    } catch {
      if (!active.signal.aborted) setError('未能生成图表，已保留当前视图。请检查模型设置或重试。');
    } finally {
      if (controller.current === active) { controller.current = null; setBusy(false); }
    }
  }
  return <>
    <div className="ml-auto flex shrink-0 items-center gap-1">
      {choice && !open && <Button type="button" size="xs" variant="ghost" onClick={() => change()}>恢复推荐</Button>}
      <Button ref={trigger} type="button" size="xs" variant="outline" aria-expanded={open}
        aria-controls={open ? id : undefined} onClick={() => open ? close() : setOpen(true)}>
        <Sparkles aria-hidden />AI 制图
      </Button>
    </div>
    {open && <div id={id} className="flex min-w-0 basis-full flex-wrap items-center gap-2 rounded-md bg-muted/50 p-2 text-xs">
      <Input autoFocus aria-label="图表要求" disabled={busy} maxLength={300} className="h-7 min-w-0 flex-[1_1_16rem] bg-background md:text-xs"
        placeholder="输入想比较的内容，留空自动推荐" value={request} onChange={event => setRequest(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault(); event.stopPropagation(); void generate();
          }
        }} />
      <div className="ml-auto flex items-center gap-1">
        <Button type="button" size="xs" variant="ghost" onClick={close}>取消</Button>
        <Button type="button" size="xs" disabled={busy} onClick={() => void generate()}>
          {busy && <LoaderCircle className="motion-safe:animate-spin" aria-hidden />}{busy ? '生成中' : '生成'}
        </Button>
      </div>
      <span className="basis-full text-muted-foreground">仅向默认助手模型发送候选列名、统计信息和你的要求，不发送表格数据行。</span>
      {error && <span role="alert" className="basis-full text-destructive">{error}</span>}
    </div>}
  </>;
}

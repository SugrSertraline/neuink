import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { getTranslationServices, type SelectionTranslationSettings as Settings } from '@/shared/ipc/selectionTranslationApi';
import { SettingsGroup } from './SettingsPrimitives';
import { TranslationServiceForm } from './TranslationServiceForm';

/** Each mounted service form retains its own unsaved draft; settings viewport owns scrolling. */
export function SelectionTranslationSettings({ active, modelConnections, onServices }: { active: boolean; modelConnections?: ReactNode; onServices?: (values: Settings[]) => void }) {
  const [services, setServices] = useState<Settings[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!active || services) return;
    let cancelled = false;
    setLoading(true); setError('');
    void getTranslationServices().then(values => { if (!cancelled) { setServices(values); } })
      .catch(() => { if (!cancelled) setError('读取翻译服务配置失败，请重试。'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [active, services, attempt, onServices]);
  useEffect(() => { if (services) onServices?.(services); }, [services, onServices]);
  return <SettingsGroup id="translation-service" title="服务连接" description="验证并保存后即可选择。默认来源和各场景的选择会保留。">
      {!services && <div className="mb-2 flex flex-wrap items-center gap-2">{loading ? <p role="status" className="text-xs">正在读取翻译服务…</p> : <>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        <Button size="sm" variant="outline" onClick={() => setAttempt(n => n + 1)}>重新读取配置</Button>
      </>}</div>}
    {(services || modelConnections) && <div className="settings-connections">
      {services?.map(service => <TranslationServiceForm key={service.provider} initial={service} onSaved={next => {
        setServices(previous => previous?.map(item => item.provider === next.provider ? next : item) ?? null);
      }} />)}
      {services?.length === 0 && <div className="p-3 text-xs text-muted-foreground"><p>暂无翻译服务配置。</p>
        <Button size="xs" variant="outline" className="mt-2" onClick={() => { setServices(null); setAttempt(n => n + 1); }}>重新读取配置</Button></div>}
      {modelConnections}
    </div>}
    <p className="mt-3 text-xs leading-5 text-muted-foreground">当前翻译目标为简体中文；服务按各自账户额度计费。收起配置不会丢失未保存的修改。</p>
  </SettingsGroup>;
}

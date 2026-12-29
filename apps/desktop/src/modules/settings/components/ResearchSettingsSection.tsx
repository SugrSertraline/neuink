import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ServiceKeyInput } from './ServiceKeyInput';
import { Label } from '@/components/ui/label';
import { getResearchSettings, saveResearchSettings, type ResearchSettings } from '@/shared/ipc/researchApi';
import { registerSegmentEditorCloseHandler, setSegmentEditorDirty } from '@/modules/reader/components/segmentEditorDirtyRegistry';
import { SettingsServiceSection, SettingsGroup, SettingSwitch } from './SettingsPrimitives';
import { useFormRecovery } from '@/shared/hooks/useFormRecovery';
import { setPaperDownloadConfirmation, usePaperDownloadConfirmation } from '@/shared/lib/paperDownloadPreferences';

/** Settings owns draft/status; settings-viewport owns scrolling. No new drag or key interception. */
export function ResearchSettingsSection({ active, children }: { active: boolean; children?: ReactNode }) {
  const owner = useId();
  const confirmationRequired = usePaperDownloadConfirmation();
  const [preferenceError, setPreferenceError] = useState('');
  const [settings, setSettings] = useState<ResearchSettings | null>(null);
  const [key, setKey] = useState('');
  const [journals, setJournals] = useState('');
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const mounted = useRef(true);
  const pending = useRef(false);
  const latest = useRef({ key, journals });
  latest.current = { key, journals };
  const recovery = useFormRecovery({ id: 'research-key', label: '检索服务密钥', targetId: 'tools-research', value: { key, journals },
    secretFields: ['key','journals'], dirty: Boolean(key || journals), ready: Boolean(settings),
    restore: value => { setKey(value.key); setJournals(value.journals || ''); },
    reveal: () => document.getElementById(`${owner}-${latest.current.journals ? 'jcr' : 'key'}`)?.focus() });
  const recoveryRef = useRef(recovery); recoveryRef.current = recovery;
  useEffect(() => {
    mounted.current = true;
    const unregister = registerSegmentEditorCloseHandler('settings', owner, {
      ...recovery.handlers, settingsTargetId: 'tools-research', isBusy: () => pending.current,
      isDirty: () => Boolean(latest.current.key || latest.current.journals || pending.current),
      save: async () => {
        if (!latest.current.key && !latest.current.journals && !pending.current) return true;
        setError('请先保存或放弃检索密钥，再关闭设置。');
        return false;
      },
      discard: () => { recoveryRef.current.discard(); setKey(''); setJournals(''); latest.current = { key: '', journals: '' }; }
    });
    return () => { mounted.current = false; unregister(); setSegmentEditorDirty('settings', owner, false); };
  }, [owner]);
  useEffect(() => { setSegmentEditorDirty('settings', owner, Boolean(key || journals || (busy && settings))); }, [owner, key, journals, busy, settings]);
  useEffect(() => {
    if (!active || settings) return;
    let cancelled = false;
    setBusy(true); setError('');
    void getResearchSettings().then(value => { if (!cancelled) setSettings(value); })
      .catch(caught => { if (!cancelled) setError(String(caught)); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [active, attempt]);
  const save = async (change: Partial<ResearchSettings>, webKey?: string, jcrKey?: string) => {
    if (!settings || pending.current) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const next = await saveResearchSettings({ papers_enabled: change.papers_enabled ?? settings.papers_enabled,
        web_enabled: change.web_enabled ?? settings.web_enabled,
        use_tavily: change.use_tavily ?? settings.use_tavily, ...(webKey ? { web_key: webKey } : {}),
        ...(jcrKey !== undefined ? { jcr_key: jcrKey } : {}) });
      if (mounted.current && jcrKey !== undefined) { setJournals(''); setRemoving(false); latest.current.journals = ''; }
      if (mounted.current) { setSettings(next); if (webKey) { setKey(''); latest.current.key = ''; } }
    } catch (caught) { if (mounted.current) setError(String(caught)); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  };
  return <><SettingsGroup id="tools-research" title="基础检索" description="免费检索，无需密钥。">
    {recovery.notice}
    {!settings ? <div className="grid gap-2 text-sm">
      {busy ? <p role="status">正在读取检索设置…</p> : <Button variant="outline" size="sm" onClick={() => setAttempt(n => n + 1)}>重新读取检索设置</Button>}
    </div> : <div>
      <SettingSwitch label="论文检索与 PDF 导入" checked={settings.papers_enabled} disabled={busy}
        description="搜索 arXiv、Crossref 等来源，整理资料并导入公开 PDF。"
        onCheckedChange={value => void save({ papers_enabled: value })} />
      <SettingSwitch label="网页搜索与正文提取" checked={settings.web_enabled} disabled={busy}
        description={settings.use_tavily ? '当前使用 Tavily 搜索，并读取公开网页正文。' : '使用 DuckDuckGo / Bing 搜索，并读取公开网页正文。'}
        onCheckedChange={value => void save({ web_enabled: value })} />
    </div>}
    <SettingSwitch id="tools-download-confirmation" label="下载论文前确认" checked={confirmationRequired}
      description="主动点击添加论文时，先确认再下载；模型发起的下载仍需授权确认。"
      onCheckedChange={value => setPreferenceError(setPaperDownloadConfirmation(value) ? '' : '下载确认偏好未能保存，请重试。')} />
    {preferenceError && <p role="alert" className="mt-2 text-xs text-destructive">{preferenceError}</p>}
    {busy && settings && !key && <p role="status" className="mt-2 text-xs text-muted-foreground">保存中…</p>}
    {error && !key && !journals && <p role="alert" className="mt-2 text-sm text-destructive [overflow-wrap:anywhere]">{error}</p>}
  </SettingsGroup>
  <SettingsGroup title="可选服务" description="按需配置，分别启用。">
      <SettingsServiceSection title="Tavily" description="替代免费网页搜索，需独立密钥，可能产生费用。"
        status={key ? '未保存' : busy ? (settings ? '保存中…' : '读取中…') : !settings ? '未就绪' : settings.use_tavily ? '已启用' : settings.has_web_key ? '未启用' : '未配置'}>
        {settings ? <>
        <div className="grid min-w-0 gap-2">
        <SettingSwitch label="使用 Tavily 替代免费网页服务" checked={settings.use_tavily} disabled={busy || (!settings.has_web_key && !settings.use_tavily)}
          description={settings.has_web_key ? '关闭后恢复免费搜索。' : '保存密钥后可启用。'}
          onCheckedChange={value => void save({ use_tavily: value })} />
        <Label htmlFor={`${owner}-key`}>Tavily API Key</Label>
        <ServiceKeyInput id={`${owner}-key`} serviceName="Tavily" value={key} maxLength={4096}
          stored={settings.has_web_key ? { service: 'tavily' } : undefined}
          disabled={busy || recovery.blocked} placeholder="输入检索服务密钥" onChange={event => setKey(event.target.value)} />
        {key && <div className="flex flex-wrap justify-end gap-2">
          <span role="status" className="mr-auto text-xs text-muted-foreground">{busy ? '保存中…' : '未保存'}</span>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setKey('')}>放弃输入</Button>
          <Button size="sm" disabled={busy || !key.trim()} onClick={() => void save({}, key.trim())}>保存密钥</Button>
        </div>}
        {error && key && <p role="alert" className="text-sm text-destructive [overflow-wrap:anywhere]">{error}</p>}
        </div>
        </> : <p className="text-xs text-muted-foreground">检索设置尚未就绪，请在上方重试。</p>}
      </SettingsServiceSection>
      <SettingsServiceSection id="tools-venues" title="刊会评级" description="CCF 正式目录免费更新，JCR 需要 Clarivate Journals API 授权。"
        status={journals ? '未保存' : !settings ? '未就绪' : !settings.web_enabled ? '联网已关闭' : settings.has_jcr_key ? 'CCF 与 JCR' : '仅 CCF'}>
        {settings && <div className="grid min-w-0 gap-2">
          <p className="text-xs leading-5 text-muted-foreground">开启网页搜索后，按需更新 CCF 目录。保存密钥后自动按 ISSN 或期刊名查询最新 JCR 报告，消耗机构接口额度。密钥保存在本机系统凭据库。</p>
          <Label htmlFor={`${owner}-jcr`}>Clarivate Journals API Key</Label>
          <ServiceKeyInput id={`${owner}-jcr`} serviceName="Clarivate" value={journals} maxLength={4096}
            stored={settings.has_jcr_key ? { service: 'clarivate' } : undefined}
            disabled={busy || recovery.blocked} placeholder="输入 Journals API 密钥"
            onChange={event => { setRemoving(false); setJournals(event.target.value); }} />
          <div className="flex flex-wrap justify-end gap-2">
            {journals ? <>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setJournals('')}>放弃输入</Button>
              <Button size="sm" disabled={busy || !journals.trim()} onClick={() => void save({}, undefined, journals.trim())}>保存 JCR 密钥</Button>
            </> : settings.has_jcr_key && <>
              {removing && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRemoving(false)}>取消</Button>}
              <Button size="sm" variant="outline" disabled={busy} onClick={() => removing ? void save({}, undefined, '') : setRemoving(true)}>
                {removing ? '确认移除 JCR 密钥' : '移除密钥'}</Button>
            </>}
          </div>
          {error && journals && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>}
      </SettingsServiceSection>
      {children}
  </SettingsGroup></>;
}

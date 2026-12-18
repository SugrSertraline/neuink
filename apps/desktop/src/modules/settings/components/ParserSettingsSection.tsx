import { useActionNotice } from '@/shared/hooks/useActionNotice';
import { Loader2 } from 'lucide-react';
import { forgetOfficialMineru, officialMineruConfigured, verifyOfficialMineru } from '@/shared/ipc/mineruApi';
import { useEffect, useId, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ServiceKeyInput } from './ServiceKeyInput';
import { Label } from '@/components/ui/label';
import { getTranslationRouting, resolvedTranslationSource } from '@/shared/ipc/translationRoutingApi';
import { getTranslationServices } from '@/shared/ipc/selectionTranslationApi';
import { tierId } from '@/shared/lib/modelRouting';
import { translationServices } from '../translationServices';
import { cloudAccount } from '@/shared/ipc/cloudAccountApi';
import { registerSegmentEditorCloseHandler, setSegmentEditorDirty } from '@/modules/reader/components/segmentEditorDirtyRegistry';
import { useFormRecovery } from '@/shared/hooks/useFormRecovery';
import { OFFICIAL_MINERU_ENDPOINT, OXR_PARSER_ENDPOINT, SOMARK_PARSER_ENDPOINT, persistAutoParseOnPdfImport, persistOxrParserApiKey,
  readAutoParseOnPdfImport, readOxrParserApiKey } from '@/shared/lib/parserSettings';
import type { SettingsPanelLayoutProps } from './SettingsPanelLayout';
import { SettingsServiceSection, SettingsGroup, SettingsPage, SettingSelect, SettingSwitch } from './SettingsPrimitives';

type ParserProps = Pick<SettingsPanelLayoutProps, 'parserEndpoint'
  | 'activeSettingsTab' | 'settings' | 'translationAutomation' | 'workspaceSettingsUnavailable'
  | 'onParserEndpointChange' | 'onSetActiveSettingsTab'>;

const endpoints = {
  official: OFFICIAL_MINERU_ENDPOINT,
  account: 'neuink-account',
  oxr: OXR_PARSER_ENDPOINT,
  somark: SOMARK_PARSER_ENDPOINT
} as const;

export function ParserSettingsSection({ props }: { props: ParserProps }) {
  const target = props.parserEndpoint.trim().replace(/\/+$/, '');
  const active = Object.entries(endpoints).find(([, endpoint]) => endpoint === target)?.[0] ?? '';
  const [savedOxr, setSavedOxr] = useState(readOxrParserApiKey);
  const [oxr, setOxr] = useState(savedOxr);
  const [officialReady, setOfficialReady] = useState<boolean | null>(null);
  const [token, setToken] = useState('');
  const [testing, setTesting] = useState(false);
  const [officialError, setOfficialError] = useState('');
  const official = useRef<HTMLElement>(null);
  const officialBusy = useRef(false);
  useEffect(() => {
    if (props.activeSettingsTab !== 'parser') return;
    let current = true;
    officialMineruConfigured().then(ready => {
      if (current && !officialBusy.current) setOfficialReady(ready);
    }).catch(() => {
      if (current) { setOfficialReady(false); setOfficialError('未能读取系统凭据状态。'); }
    });
    return () => { current = false; };
  }, [props.activeSettingsTab]);
  const defaultService = useRef<HTMLDivElement>(null);
  const [confirmPublic, setConfirmPublic] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const announce = useActionNotice(setMessage);
  const unsaved = oxr !== savedOxr || Boolean(token);
  const owner = useId();
  const somark = useRef<HTMLElement>(null);
  const reveal = () => {
    const panel = token ? official.current : somark.current;
    const details = panel?.querySelector('details');
    if (details) details.open = true;
    panel?.querySelector('input')?.focus();
  };
  const recovery = useFormRecovery({ id: 'parser-connections', label: '解析服务连接', targetId: 'parser-default',
    value: { oxr }, secretFields: ['oxr'], dirty: oxr !== savedOxr, reveal,
    restore: draft => setOxr(draft.oxr)
  });
  const latest = useRef({ unsaved, checking: checking || testing, reveal, recovery, savedOxr });
  latest.current = { unsaved, checking: checking || testing, reveal, recovery, savedOxr };
  useEffect(() => {
    const off = registerSegmentEditorCloseHandler('settings', owner, {
      ...recovery.handlers, settingsTargetId: 'parser-default', label: () => '解析服务连接',
      isDirty: () => latest.current.unsaved, isBusy: () => latest.current.checking,
      reveal: () => latest.current.reveal(),
      save: async () => {
        if (!latest.current.unsaved) return true;
        setError('请先保存或取消解析服务的修改。');
        return false;
      },
      discard: () => {
        const state = latest.current;
        state.recovery.discard();
        setToken('');
        setOxr(state.savedOxr);
      }
    });
    return () => { off(); setSegmentEditorDirty('settings', owner, false); };
  }, [owner]);
  useEffect(() => { setSegmentEditorDirty('settings', owner, unsaved); }, [owner, unsaved]);
  const reset = () => { setError(''); setMessage(''); };
  const changeOfficial = async (remove = false) => {
    if (officialBusy.current || (remove ? active === 'official' : !token.trim())) return;
    officialBusy.current = true;
    setTesting(true);
    reset();
    setOfficialError('');
    try {
      if (remove) {
        await forgetOfficialMineru();
        setOfficialReady(false);
        announce('已清除 MinerU 官方 Token。');
      } else {
        const result = await verifyOfficialMineru(token.trim());
        setOfficialReady(true);
        setToken('');
        announce(`测试通过，已回读 ${result.pages} 页、${result.segments} 个片段及图表。Token 已保存，默认服务未切换。`);
      }
    } catch (cause) {
      setOfficialError(typeof cause === 'string' ? cause : 'MinerU 连接操作失败，请重试。');
    } finally {
      officialBusy.current = false;
      setTesting(false);
    }
  };
  const choose = async (value: string) => {
    reset();
    try {
      if (value === 'account') {
        setChecking(true);
        const result = await cloudAccount<{ available: boolean }>({ action: 'parse_availability' });
        if (!result.available) { setError('服务器尚未启用账号解析，当前服务未改变。'); return; }
      }
      const endpoint = endpoints[value as keyof typeof endpoints];
      if (!endpoint || (value === 'official' && !officialReady)) return;
      props.onParserEndpointChange(endpoint);
      announce('默认解析服务已更新。');
    } catch { setError('未能切换解析服务，请检查登录状态和本机存储。'); }
    finally { setChecking(false); }
  };
  const options = [
    ...(officialReady ? [{ value: 'official', label: 'MinerU 官方服务' }] : []),
    { value: 'account', label: 'NeuInk 账号解析' },
    { value: 'oxr', label: 'OXR 公共服务' },
    ...(savedOxr ? [{ value: 'somark', label: 'SoMark 官方服务' }] : [])
  ];
  const selected = options.find(item => item.value === active);
  const serviceHint = active === 'oxr' ? '文件将上传至 free-oxr.somark.cn，请勿提交敏感文档。'
    : active === 'official' ? '使用 mineru.net 精准解析。单个 PDF 最多 200 MB、600 页。'
    : active === 'somark' ? '使用已保存的密钥向 somark.cn 提交文档。'
    : active === 'account' ? '使用已登录的 NeuInk 服务器解析文档。'
    : 'MinerU 官方服务通过样稿测试后可选。';
  return <SettingsPage tab="parser" title="PDF 解析" description="配置服务后选择默认来源。解析时，PDF 将发送至所选服务。">
    <SettingsGroup>
      <div ref={defaultService}>
        <SettingSelect id="parser-default" label="默认解析服务" value={selected?.value ?? ''} options={options}
          disabled={checking || testing || recovery.blocked} placeholder="尚未配置"
          description={checking ? '正在检查账号权限…' : serviceHint}
          onValueChange={value => value === 'oxr' ? setConfirmPublic(true) : void choose(value)} />
      </div>
      <Dialog open={confirmPublic} onOpenChange={setConfirmPublic}>
        <DialogContent layout="bounded" className="max-w-md sm:max-w-md" onCloseAutoFocus={event => {
          event.preventDefault();
          defaultService.current?.querySelector<HTMLButtonElement>('[role="combobox"]')?.focus();
        }}>
          <DialogHeader>
            <DialogTitle>使用 OXR 公共服务？</DialogTitle>
            <DialogDescription>解析时会将 PDF 上传到 free-oxr.somark.cn。请勿提交敏感文档。
              {readAutoParseOnPdfImport() && '已开启导入后自动解析，新导入的 PDF 也会自动上传。'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmPublic(false)}>取消</Button>
            <Button onClick={() => { setConfirmPublic(false); void choose('oxr'); }}>设为默认解析服务</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {active && !selected && !(active === 'official' && officialReady === null) && <p role="alert" className="text-xs text-warning">当前连接配置不完整，请补全后再解析。</p>}
    </SettingsGroup>
    <SettingsGroup title="服务连接">
      {recovery.notice}
      <fieldset disabled={checking || testing || recovery.blocked} className="settings-connections min-w-0">
        <SettingsServiceSection collapsible ref={official} id="parser-mineru-official" title="MinerU 官方服务"
          description="精准解析 · VLM" attention={Boolean(token || officialError)}
          status={testing ? '处理中' : active === 'official' && officialReady ? '默认' : officialReady ? '已验证' : '待验证'}>
          <div className="grid gap-2">
            <Label htmlFor="mineru-official-token">MinerU API Token</Label>
            <ServiceKeyInput id="mineru-official-token" serviceName="MinerU 官方" value={token} disabled={testing}
              stored={officialReady && !token ? { service: 'official_mineru' } : undefined}
              placeholder="在 MinerU 官网的 API 管理中创建"
              onChange={event => { reset(); setOfficialError(''); setToken(event.target.value); }} />
            <p className="text-xs leading-5 text-muted-foreground">测试仅上传内置的两页样稿至 mineru.net，使用 2 页解析额度。验证成功后将 Token 存入系统凭据库，默认服务保持不变。</p>
            {officialError && <p role="alert" className="text-xs text-destructive">{officialError}</p>}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {token && <Button size="sm" variant="outline" onClick={() => { setToken(''); setOfficialError(''); }}>取消</Button>}
              {officialReady && !token && active !== 'official' &&
                <Button size="sm" variant="outline" onClick={() => void changeOfficial(true)}>清除 Token</Button>}
              <Button size="sm" disabled={!token.trim() || testing} onClick={() => void changeOfficial()}>
                {testing && <Loader2 className="size-3.5 motion-safe:animate-spin" />}
                {testing && token ? '正在验证样稿…' : '测试并保存'}
              </Button>
            </div>
          </div>
        </SettingsServiceSection>
        <SettingsServiceSection collapsible id="parser-account" title="NeuInk 账号解析" status={active === 'account' ? '默认' : '切换时检查权限'}>
          <p className="mb-2 text-xs text-muted-foreground">使用已登录的服务器解析论文。选择账号解析时会检查服务权限。</p>
          <Button size="xs" variant="outline" onClick={() => props.onSetActiveSettingsTab('account')}>账户与同步</Button>
        </SettingsServiceSection>
        <SettingsServiceSection collapsible id="parser-oxr" title="OXR 公共服务" description="免费 · 无需密钥" status={active === 'oxr' ? '默认' : '可选'}>
          <p className="text-xs leading-5 text-muted-foreground">由 SoMark 团队提供的开源模型体验服务。PDF 会上传至 free-oxr.somark.cn，繁忙时需要排队。不会使用你的 SoMark 密钥。</p>
        </SettingsServiceSection>
        <SettingsServiceSection collapsible ref={somark} id="parser-somark" title="SoMark 官方服务" description="使用 API Key" attention={oxr !== savedOxr}
          status={oxr !== savedOxr ? '未保存' : !savedOxr ? '未配置' : active === 'somark' ? '默认' : '已配置'}>
          <div className="grid gap-2">
            <Label htmlFor="oxr-api-key">SoMark API Key</Label>
            <ServiceKeyInput id="oxr-api-key" serviceName="SoMark" value={oxr} placeholder="必填" onChange={e => { reset(); setOxr(e.target.value); }} />
            <p className="text-xs text-muted-foreground">{active === 'somark' && !oxr.trim() ? '请先切换默认解析服务，再清除密钥。' : '密钥仅用于 somark.cn，首次提交解析时验证。'}</p>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" disabled={oxr === savedOxr} onClick={() => { reset(); setOxr(savedOxr); }}>取消</Button>
              <Button size="sm" disabled={oxr === savedOxr || (!oxr.trim() && active === 'somark')} onClick={() => {
                reset();
                try {
                  persistOxrParserApiKey(oxr.trim()); setSavedOxr(oxr.trim()); setOxr(oxr.trim());
                  announce(oxr.trim() ? 'SoMark 密钥已保存。' : 'SoMark 密钥已清除。');
                } catch { setError('未能保存 SoMark 密钥，请重试。'); }
              }}>{oxr.trim() ? '保存配置' : '清除密钥'}</Button>
            </div>
          </div>
        </SettingsServiceSection>
      </fieldset>
      {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
      {message && <p role="status" className="mt-2 text-xs text-muted-foreground">{message}</p>}
    </SettingsGroup>
    <SettingsGroup title="自动执行">
      <AutoParseOnImportSetting source={selected?.label} props={props} />
      <Button size="xs" variant="ghost" onClick={() => props.onSetActiveSettingsTab('translation')}>设置解析后的自动翻译 →</Button>
    </SettingsGroup>
  </SettingsPage>;
}

function AutoParseOnImportSetting({ source, props }: { source?: string; props: ParserProps }) {
  const [enabled, setEnabled] = useState(readAutoParseOnPdfImport);
  const [error, setError] = useState(false);
  const [translator, setTranslator] = useState('');
  const autoTranslate = props.translationAutomation.auto_translate_pdf;
  const settings = props.settings;
  useEffect(() => {
    const refresh = () => setEnabled(readAutoParseOnPdfImport());
    window.addEventListener('neuink-parser-auto-changed', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('neuink-parser-auto-changed', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  useEffect(() => {
    if (props.activeSettingsTab !== 'parser' || !autoTranslate) return;
    let current = true;
    setTranslator('正在读取翻译来源…');
    void getTranslationRouting().then(async routing => {
      const route = resolvedTranslationSource(routing, 'document');
      if (route.kind === 'service') {
        const services = await getTranslationServices();
        return services.some(item => item.provider === route.provider && item.has_key)
          ? translationServices[route.provider].label : null;
      }
      const id = route.kind === 'tier' ? tierId(settings, route.tier)
        : route.kind === 'profile' ? route.profile_id : settings.translation_profile_id;
      return settings.profiles.find(item => item.id === id)?.name;
    }).then(name => { if (current) setTranslator(name ? name + ' 翻译' : '请配置整篇翻译来源'); })
      .catch(() => { if (current) setTranslator('无法读取翻译来源'); });
    return () => { current = false; };
  }, [autoTranslate, props.activeSettingsTab, settings]);
  const next = props.workspaceSettingsUnavailable ? '翻译设置尚未就绪'
    : !autoTranslate ? '完成' : !props.translationAutomation.segment_types.length ? '请设置翻译范围' : translator;
  return <>
    <SettingSwitch id="parser-auto" label="导入 PDF 后自动解析" disabled={!enabled && !source}
      description={!source ? '请先选择默认解析服务。' : !enabled ? '关闭时只导入 PDF，之后可手动解析。' : '导入 PDF → ' + source + ' → ' + next}
      checked={enabled} onCheckedChange={checked => {
        try { persistAutoParseOnPdfImport(checked); setEnabled(checked); setError(false); }
        catch { setError(true); }
      }} />
    {error && <p role="alert" className="text-xs text-destructive">未能保存导入偏好，请重新操作以重试。</p>}
  </>;
}

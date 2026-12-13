import { useEffect, useId, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getTranslationRouting, resolvedTranslationSource } from '@/shared/ipc/translationRoutingApi';
import { getTranslationServices } from '@/shared/ipc/selectionTranslationApi';
import { tierId } from '@/shared/lib/modelRouting';
import { translationServices } from '../translationServices';
import { cloudAccount } from '@/shared/ipc/cloudAccountApi';
import { registerSegmentEditorCloseHandler, setSegmentEditorDirty } from '@/modules/reader/components/segmentEditorDirtyRegistry';
import { useFormRecovery } from '@/shared/hooks/useFormRecovery';
import { isOxrParserEndpoint, OXR_PARSER_ENDPOINT, SOMARK_PARSER_ENDPOINT, persistAutoParseOnPdfImport, persistOxrParserApiKey,
  readAutoParseOnPdfImport, readOxrParserApiKey } from '@/shared/lib/parserSettings';
import type { SettingsPanelLayoutProps } from './SettingsPanelLayout';
import { SettingsDisclosure, SettingsGroup, SettingsPage, SettingSelect, SettingSwitch } from './SettingsPrimitives';

type ParserProps = Pick<SettingsPanelLayoutProps, 'customParserEndpoint' | 'customParserApiKey'
  | 'activeSettingsTab' | 'settings' | 'translationAutomation' | 'workspaceSettingsUnavailable'
  | 'onParserEndpointChange' | 'onParserApiKeyChange' | 'onSetActiveSettingsTab'>;

const customKey = 'neuink.parser.customEndpoint';
const account = 'neuink-account';

function validEndpoint(value: string) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !isOxrParserEndpoint(value);
  } catch { return false; }
}

export function ParserSettingsSection({ props }: { props: ParserProps }) {
  const endpoint = props.customParserEndpoint;
  const target = endpoint.trim().replace(/\/+$/, '');
  const active = !target ? '' : target === account ? 'account'
    : target === SOMARK_PARSER_ENDPOINT ? 'somark' : target === OXR_PARSER_ENDPOINT ? 'oxr'
    : isOxrParserEndpoint(target) ? 'unknown' : 'service';
  const [savedUrl, setSavedUrl] = useState(() => active === 'service' ? endpoint : localStorage.getItem(customKey) ?? '');
  const [savedOxr, setSavedOxr] = useState(readOxrParserApiKey);
  const [url, setUrl] = useState(savedUrl);
  const [key, setKey] = useState(props.customParserApiKey);
  const [oxr, setOxr] = useState(savedOxr);
  const defaultService = useRef<HTMLDivElement>(null);
  const [confirmPublic, setConfirmPublic] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const dirty = url !== savedUrl || key !== props.customParserApiKey;
  const unsaved = dirty || oxr !== savedOxr;
  const owner = useId();
  const mineru = useRef<HTMLDetailsElement>(null);
  const somark = useRef<HTMLDetailsElement>(null);
  const reveal = () => {
    const panel = dirty ? mineru.current : somark.current;
    if (panel) { panel.open = true; panel.querySelector('input')?.focus(); }
  };
  const recovery = useFormRecovery({ id: 'parser-connections', label: '解析服务连接', targetId: 'parser-default',
    value: { url, key, oxr }, secretFields: ['key', 'oxr'], dirty: unsaved, reveal,
    restore: draft => { setUrl(draft.url); setKey(draft.key); setOxr(draft.oxr); }
  });
  const latest = useRef({ unsaved, dirty, checking, reveal, recovery, savedUrl, savedOxr, props });
  latest.current = { unsaved, dirty, checking, reveal, recovery, savedUrl, savedOxr, props };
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
        setUrl(state.savedUrl); setKey(state.props.customParserApiKey); setOxr(state.savedOxr);
      }
    });
    return () => { off(); setSegmentEditorDirty('settings', owner, false); };
  }, [owner]);
  useEffect(() => { setSegmentEditorDirty('settings', owner, unsaved); }, [owner, unsaved]);
  const reset = () => { setError(''); setMessage(''); };
  const choose = async (value: string) => {
    reset();
    try {
      if (value === 'account') {
        setChecking(true);
        const result = await cloudAccount<{ available: boolean }>({ action: 'parse_availability' });
        if (!result.available) { setError('服务器尚未启用账号解析，当前服务未改变。'); return; }
      }
      if (active === 'service') localStorage.setItem(customKey, endpoint);
      props.onParserEndpointChange(value === 'account' ? account : value === 'oxr' ? OXR_PARSER_ENDPOINT : value === 'somark' ? SOMARK_PARSER_ENDPOINT : savedUrl);
      setMessage('默认解析服务已更新。');
    } catch { setError('未能切换解析服务，请检查登录状态和本机存储。'); }
    finally { setChecking(false); }
  };
  const saveMineru = () => {
    reset();
    const next = url.trim();
    if (!validEndpoint(next)) { setError('请输入有效的 HTTP 或 HTTPS MinerU 地址。'); return; }
    try {
      localStorage.setItem(customKey, next);
      props.onParserApiKeyChange(key.trim());
      if (active === 'service') props.onParserEndpointChange(next);
      setSavedUrl(next); setUrl(next); setKey(key.trim());
      setMessage('MinerU 配置已保存，未发送测试文件。');
    } catch { setError('未能保存 MinerU 配置，请重试。'); }
  };
  const options = [
    { value: 'account', label: 'NeuInk 账号解析' },
    ...(validEndpoint(savedUrl) ? [{ value: 'service', label: '自建 MinerU' }] : []),
    { value: 'oxr', label: 'OXR 公共服务' },
    ...(savedOxr ? [{ value: 'somark', label: 'SoMark 官方服务' }] : [])
  ];
  const selected = options.find(item => item.value === active);
  const serviceHint = active === 'oxr' ? '文件将上传至 free-oxr.somark.cn，请勿提交敏感文档。'
    : active === 'somark' ? '使用已保存的密钥向 somark.cn 提交文档。'
    : active === 'account' ? '使用已登录的 NeuInk 服务器解析文档。'
    : '账号解析需登录。自建 MinerU 和 SoMark 保存配置后可选。';
  return <SettingsPage tab="parser" title="PDF 解析" description="配置服务后选择默认来源。解析时，PDF 将发送至所选服务。">
    <SettingsGroup>
      <div ref={defaultService}>
        <SettingSelect id="parser-default" label="默认解析服务" value={selected?.value ?? ''} options={options}
          disabled={checking || recovery.blocked} placeholder="尚未配置"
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
      {active && !selected && <p role="alert" className="text-xs text-warning">当前连接配置不完整，请补全后再解析。</p>}
    </SettingsGroup>
    <SettingsGroup title="服务连接">
      {recovery.notice}
      <fieldset disabled={checking || recovery.blocked} className="settings-connections min-w-0">
        <SettingsDisclosure id="parser-account" title="NeuInk 账号解析" status={active === 'account' ? '默认' : '切换时检查权限'}>
          <p className="mb-2 text-xs text-muted-foreground">使用已登录的服务器解析论文。选择账号解析时会检查服务权限。</p>
          <Button size="xs" variant="outline" onClick={() => props.onSetActiveSettingsTab('account')}>账户与同步</Button>
        </SettingsDisclosure>
        <SettingsDisclosure ref={mineru} id="parser-service" title="自建 MinerU" attention={dirty}
          status={dirty ? '未保存' : active === 'service' ? '默认' : savedUrl ? '已配置' : '未配置'}>
          <div className="grid gap-2">
            <Label htmlFor="parser-endpoint">MinerU URL</Label>
            <Input id="parser-endpoint" placeholder="http://127.0.0.1:18000" value={url}
              onChange={e => { reset(); setUrl(e.target.value); if (e.target.value.trim() !== savedUrl) setKey(''); }} />
            <Label htmlFor="parser-api-key">服务 API Key</Label>
            <Input id="parser-api-key" type="password" placeholder="可选" value={key} onChange={e => { reset(); setKey(e.target.value); }} />
            <p className="text-xs text-muted-foreground">更换地址后需重新填写密钥。保存仅检查地址格式。</p>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" disabled={!dirty} onClick={() => { reset(); setUrl(savedUrl); setKey(props.customParserApiKey); }}>取消</Button>
              <Button size="sm" disabled={!dirty} onClick={saveMineru}>保存配置</Button>
            </div>
          </div>
        </SettingsDisclosure>
        <SettingsDisclosure id="parser-oxr" title="OXR 公共服务" description="免费 · 无需密钥" status={active === 'oxr' ? '默认' : '可选'}>
          <p className="text-xs leading-5 text-muted-foreground">由 SoMark 团队提供的开源模型体验服务。PDF 会上传至 free-oxr.somark.cn，繁忙时需要排队。不会使用你的 SoMark 密钥。</p>
        </SettingsDisclosure>
        <SettingsDisclosure ref={somark} id="parser-somark" title="SoMark 官方服务" description="使用 API Key" attention={oxr !== savedOxr}
          status={oxr !== savedOxr ? '未保存' : !savedOxr ? '未配置' : active === 'somark' ? '默认' : '已配置'}>
          <div className="grid gap-2">
            <Label htmlFor="oxr-api-key">SoMark API Key</Label>
            <Input id="oxr-api-key" type="password" value={oxr} placeholder="必填" onChange={e => { reset(); setOxr(e.target.value); }} />
            <p className="text-xs text-muted-foreground">{active === 'somark' && !oxr.trim() ? '请先切换默认解析服务，再清除密钥。' : '密钥仅用于 somark.cn，首次提交解析时验证。'}</p>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" disabled={oxr === savedOxr} onClick={() => { reset(); setOxr(savedOxr); }}>取消</Button>
              <Button size="sm" disabled={oxr === savedOxr || (!oxr.trim() && active === 'somark')} onClick={() => {
                reset();
                try {
                  persistOxrParserApiKey(oxr.trim()); setSavedOxr(oxr.trim()); setOxr(oxr.trim());
                  setMessage(oxr.trim() ? 'SoMark 密钥已保存。' : 'SoMark 密钥已清除。');
                } catch { setError('未能保存 SoMark 密钥，请重试。'); }
              }}>{oxr.trim() ? '保存配置' : '清除密钥'}</Button>
            </div>
          </div>
        </SettingsDisclosure>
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

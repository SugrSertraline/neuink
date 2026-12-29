import { useActionNotice } from '@/shared/hooks/useActionNotice';
import type { SettingsNavigationTarget } from '../settingsCatalog';
import { CloudAdminPasswordReset } from './CloudAdminPasswordReset';
import { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { CloudDevices } from './CloudDevices';
import { cloudAccount, type CloudAccount } from '@/shared/ipc/cloudAccountApi';
import { SettingsGroup } from './SettingsPrimitives';
import { CloudServerSettings } from './CloudServerSettings';
import { CloudPasswordSettings } from './CloudPasswordSettings';
import { CloudProfileSettings } from './CloudProfileSettings';
import { CloudSyncControls } from './CloudSyncControls';
import { cloudServerAddress } from './cloudServerAddress';

/** This component owns form state; the existing settings page owns scrolling and focus. */
export function CloudAccountSettings({ active, navigationTarget }: { active: boolean; navigationTarget?: SettingsNavigationTarget | null }) {
  const [account, setAccount] = useState<CloudAccount | null>(null);
  const [endpoint, setEndpoint] = useState('');
  const [storageRevision, setStorageRevision] = useState(0);
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const [readFailed, setReadFailed] = useState(false);
  const [connected, setConnected] = useState(false);
  const [editingServer, setEditingServer] = useState(false);
  const [httpConfirmed, setHttpConfirmed] = useState(false);
  const isHttp = /^http:\/\//i.test(endpoint.trim());
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const announce = useActionNotice(setMessage);
  const [failed, setFailed] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!active || !('__TAURI_INTERNALS__' in window)) return;
    let closed = false;
    const subscription = listen('cloud-account-session-expired', () => {
      if (closed) return;
      setPassword('');
      setLogoutOpen(false);
      setAccount(null);
      setReloadAttempt(value => value + 1);
    }).catch(() => undefined);
    return () => { closed = true; void subscription.then(stop => stop?.()); };
  }, [active]);
  async function reload() {
    const value = await cloudAccount<CloudAccount>({ action: 'status' });
    if (mounted.current) {
      setAccount(value); setEndpoint(value.endpoint);
      if (!value.account_id) { setConnected(false); setPassword(''); }
    }
  }
  useEffect(() => {
    if (!active) return;
    setConnected(false); setPassword(''); setHttpConfirmed(false);
    setFailed(false); setMessage(''); setReadFailed(false);
    setBusy(false);
    let valid = true;
    void cloudAccount<CloudAccount>({ action: 'status' }).then(async value => {
      if (!valid) return;
      setAccount(value); setEndpoint(value.endpoint); setUsername(value.username ?? '');
      if (!value.endpoint || !value.server_id) { setEditingServer(true); return; }
      setEditingServer(false);
      if (value.account_id) return;
      setBusy(true);
      try {
        await cloudAccount({ action: 'connect', endpoint: value.endpoint });
        if (valid) { setConnected(true); setFailed(false); setMessage(''); }
      } catch { if (valid) { setFailed(true); setMessage('无法连接已保存的服务器，请重试或更改地址。'); } }
      finally { if (valid) setBusy(false); }
    }).catch(() => { if (valid) { setAccount(null); setEditingServer(false); setReadFailed(true); } });
    return () => { valid = false; };
  }, [active, reloadAttempt]);
  async function run(task: () => Promise<void>, success: string) {
    if (busy) return;
    setBusy(true); setFailed(false); setMessage('');
    try { await task(); if (mounted.current) announce(success); }
    catch (error) { if (mounted.current) { setFailed(true); setMessage(typeof error === 'string' ? error : '操作未完成，请检查网络后重试。'); } }
    finally { if (mounted.current) setBusy(false); }
  }
  const connect = () => void run(async () => {
    if (editingServer && isHttp && !httpConfirmed) return;
    setConnected(false);
    const address = cloudServerAddress(endpoint);
    await cloudAccount({ action: 'connect', endpoint: address });
    await reload();
    if (mounted.current) { setConnected(true); setEditingServer(false); }
  }, '');
  const submitAccount = () => {
    if (!connected) return;
    void run(async () => {
      await cloudAccount({ action: 'login', username: username.trim(), password, device_name: 'NeuInk 桌面端' });
      await reload();
      setPassword('');
    }, '');
  };
  const feedback = message && <p role={failed ? 'alert' : 'status'} className={`text-xs leading-5 ${failed ? 'text-destructive' : 'text-muted-foreground'}`}>{message}</p>;
  return <>
    <CloudAdminPasswordReset navigationTarget={navigationTarget} account={account} onChanged={reload} />
    <SettingsGroup id="data-cloud-account" title={account?.account_id ? undefined : !connected ? '连接云端服务器' : '登录账户'}>
      {!account ? readFailed ? <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-destructive">
        账号配置暂时无法读取。
        <Button variant="outline" size="xs" onClick={() => setReloadAttempt(value => value + 1)}>重新读取账户</Button>
      </div> : <p role="status" className="text-xs text-muted-foreground">正在读取账户配置…</p>
        : account.account_id ? <CloudProfileSettings storageRevision={storageRevision} key={account.server_id + account.account_id} account={account} />
        : <div className="space-y-3">
        {account.username && !editingServer && <p role="status" className="text-xs text-muted-foreground">登录已失效，请重新登录以继续云同步。</p>}
        {editingServer ? <form className="max-w-md space-y-2" onSubmit={event => { event.preventDefault(); if (!busy && account && endpoint.trim() && (!isHttp || httpConfirmed)) connect(); }}>
          <label className="block space-y-2 text-xs">服务器 IP 或地址<Input autoComplete="off" placeholder="IP 或 IP:端口" value={endpoint} disabled={busy || !account} onChange={event => { setEndpoint(event.target.value); setHttpConfirmed(false); setConnected(false); setPassword(''); setMessage(''); }} /></label>
          {isHttp && <label className="flex items-start gap-2 text-xs text-muted-foreground"><Checkbox checked={httpConfirmed} disabled={busy} onCheckedChange={value => setHttpConfirmed(value === true)} /><span>HTTP 连接不会加密账号密码和论文内容，我已了解并仍要连接。</span></label>}
          <p className="text-xs text-muted-foreground">仅填写 IP 时使用 HTTPS 和端口 18793。其他端口请填写 IP:端口，也可填写完整 HTTPS 地址。</p>
          <div className="flex flex-wrap items-center gap-2"><Button type="submit" size="sm" disabled={busy || !account || !endpoint.trim() || (isHttp && !httpConfirmed)}>{busy && !connected ? '正在连接…' : '连接服务器'}</Button>
          </div>
        </form> : <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="min-w-0 break-all text-muted-foreground">{connected ? '已连接' : '服务器'} · {account.endpoint}</span>
          <CloudServerSettings endpoint={account.endpoint} disabled={busy} triggerLabel="更改"
            onChanged={async () => {
              setPassword(''); setConnected(false); await reload(); setConnected(true); setFailed(false); setMessage('');
            }} />
          {!connected && <Button type="button" size="sm" disabled={busy} onClick={connect}>{busy ? '正在连接…' : failed ? '重试连接' : '连接服务器'}</Button>}
        </div>}
        {connected && <form className="max-w-sm space-y-3" onSubmit={event => {
          event.preventDefault();
          if (!busy && username.trim() && password) submitAccount();
        }}>
          <label className="block space-y-2 text-xs">用户名<Input autoComplete="username" value={username} disabled={busy} onChange={e => setUsername(e.target.value)} /></label>
          <label className="block space-y-2 text-xs">密码<Input type="password" autoComplete="current-password" value={password} disabled={busy} onChange={e => setPassword(e.target.value)} /></label>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="sm" disabled={busy || !username.trim() || !password}>{busy ? '正在登录…' : '登录'}</Button>
            <p className="text-xs text-muted-foreground">需要账户？请联系管理员开通。</p>
          </div>
        </form>}
        {feedback}
      </div>}
    </SettingsGroup>
    {account?.account_id ? <>
      <SettingsGroup id="data-cloud-sync">
        <CloudSyncControls onStorageChanged={() => setStorageRevision(value => value + 1)} key={account.server_id + account.account_id} active={active} />
      </SettingsGroup>
      <SettingsGroup title="账户安全" description={`服务器 · ${account.endpoint}　退出后可更换服务器。`}>
        <div className="flex flex-wrap items-center gap-2">
          <CloudDevices key={account.server_id + account.account_id} />
          <CloudPasswordSettings loggedIn endpoint={endpoint} onChanged={async () => {
            await reload(); setFailed(false); announce('密码已更新，请重新连接并登录。');
          }} />
          <Dialog open={logoutOpen} onOpenChange={open => { if (!busy) { setLogoutOpen(open); setMessage(''); } }}>
            <DialogTrigger asChild><Button size="sm" variant="ghost" className="ml-auto text-destructive">退出账号</Button></DialogTrigger>
            <DialogContent layout="bounded" className="max-w-sm sm:max-w-sm">
              <DialogHeader><DialogTitle>退出当前账号？</DialogTitle>
                <DialogDescription>退出 {account.username} 后，本机将停止同步。已下载的论文和笔记会保留。</DialogDescription>
              </DialogHeader>
              {feedback}
              <DialogFooter>
                <Button variant="outline" disabled={busy} onClick={() => setLogoutOpen(false)}>取消</Button>
                <Button variant="destructive" disabled={busy} onClick={() => void run(async () => {
                  await cloudAccount({ action: 'logout' });
                  setConnected(false); setPassword(''); setLogoutOpen(false);
                  setAccount({ ...account, account_id: null, username: null });
                  await reload();
                }, '已退出，本机资料保留。')}>{busy ? '正在退出…' : '确认退出'}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
        {!logoutOpen && feedback}
      </SettingsGroup>
    </> : <div data-setting-id="data-cloud-sync" tabIndex={-1} className="text-xs text-muted-foreground">
      登录后可预览同步范围，确认开启后才会传输资料。
    </div>}
  </>;
}

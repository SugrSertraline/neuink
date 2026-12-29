import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { cloudAccount, type CloudDevice } from '@/shared/ipc/cloudAccountApi';

export function CloudDevices() {
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<CloudDevice[] | null>(null);
  const [selected, setSelected] = useState<CloudDevice | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let valid = true;
    setDevices(null); setError(''); setSelected(null);
    void cloudAccount<CloudDevice[]>({ action: 'devices' })
      .then(list => { if (valid) setDevices(list); })
      .catch(() => { if (valid) setError('无法读取登录设备，请检查网络。'); });
    return () => { valid = false; };
  }, [open, attempt]);
  async function revoke() {
    if (!selected || selected.current || busy) return;
    setBusy(true); setError('');
    try {
      await cloudAccount({ action: 'revoke', id: selected.id });
      setDevices(list => list && list.filter(item => item.id !== selected.id));
      setSelected(null);
    } catch { setError('撤销失败，请重试。'); }
    finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={value => { if (!busy) setOpen(value); }}>
    <DialogTrigger asChild><Button variant="outline" size="sm">登录设备</Button></DialogTrigger>
    <DialogContent layout="bounded" className="max-w-md sm:max-w-md">
      <DialogHeader><DialogTitle>登录设备</DialogTitle>
        <DialogDescription>撤销登录后，该设备需要重新登录才能访问云端资料。</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-2 text-xs">
        {!devices && !error && <p role="status">正在读取设备…</p>}
        {devices?.length === 0 && <p role="status">暂无登录设备记录。</p>}
        {devices?.map(device => <div key={device.id} className="flex items-center gap-3 border-b border-border py-2 last:border-0">
          <span className="min-w-0 flex-1 break-all">{device.name || '未命名设备'}</span>
          {device.current ? <span className="text-muted-foreground">当前设备</span> :
            <Button size="xs" variant="outline" disabled={busy || !!selected} onClick={() => setSelected(device)}>撤销登录</Button>}
        </div>)}
        {selected && <p role="status" className="break-all">确定撤销“{selected.name || '未命名设备'}”的登录？</p>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </DialogBody>
      <DialogFooter>
        {selected ? <>
          <Button variant="outline" disabled={busy} onClick={() => { setSelected(null); setError(''); }}>取消</Button>
          <Button variant="destructive" disabled={busy} onClick={() => void revoke()}>{busy ? '正在撤销…' : '确认撤销'}</Button>
        </> : <Button variant="outline" disabled={!devices && !error} onClick={() => setAttempt(n => n + 1)}>{error ? '重试' : '刷新设备'}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

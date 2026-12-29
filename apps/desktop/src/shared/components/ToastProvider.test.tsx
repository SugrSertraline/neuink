// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ToastProvider } from './ToastProvider';
import { useToast } from '../hooks/useToast';
import { clearNotificationHistory, liveNotificationAction, removeNotification, useNotificationHistory } from '../lib/notificationHistory';
import { useActionNotice } from '../hooks/useActionNotice';

const sonner = vi.hoisted(() => ({ custom: vi.fn(), dismiss: vi.fn() }));
vi.mock('sonner', () => ({ toast: sonner }));
vi.mock('@/components/ui/sonner', () => ({ Toaster: () => null }));
afterEach(() => { cleanup(); clearNotificationHistory(); vi.clearAllMocks(); });

it('combines repeated plain results, keeps independent actions, and releases controls on timeout', () => {
  function Operation() {
    const announce = useActionNotice(vi.fn());
    const { notify } = useToast();
    const records = useNotificationHistory();
    return <>
      <button onClick={() => announce('复制完成')}>复制</button>
      <button onClick={() => notify({ title: '复制完成', tone: 'success', action: <button>撤销</button> })}>操作</button>
      {records.map(record => <div key={record.id}>{record.title}{liveNotificationAction(record.id)}</div>)}
    </>;
  }
  render(<ToastProvider><Operation /></ToastProvider>);
  for (const name of ['复制', '复制', '操作', '操作']) fireEvent.click(screen.getByText(name));
  expect(sonner.custom).toHaveBeenCalledTimes(3);
  expect(screen.getAllByText('撤销')).toHaveLength(2);
  act(() => sonner.custom.mock.calls[1][1].onAutoClose());
  expect(screen.getAllByText('撤销')).toHaveLength(1);
  expect(screen.getAllByText('复制完成')).toHaveLength(3);
});

function Harness({ close, expire }: { close: () => void; expire: () => void }) {
  const toast = useToast();
  const records = useNotificationHistory();
  return <>
    <button onClick={() => toast.notify({ title: '通知', onDismiss: close, onExpire: expire })}>发送</button>
    <button onClick={clearNotificationHistory}>清空</button>
    {records.map(record => <button key={record.id} onClick={() => removeNotification(record.id)}>移除</button>)}
  </>;
}
it('closes live notifications from history exactly once without replaying expired actions', () => {
  const close = vi.fn(), expire = vi.fn();
  render(<ToastProvider><Harness close={close} expire={expire} /></ToastProvider>);
  fireEvent.click(screen.getByText('发送'));
  const first = sonner.custom.mock.calls[0][1];
  fireEvent.click(screen.getByText('移除'));
  expect(sonner.dismiss).toHaveBeenCalledWith(first.id);
  first.onDismiss(); first.onAutoClose();
  expect(close).toHaveBeenCalledTimes(1);
  expect(expire).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('发送'));
  sonner.custom.mock.calls[1][1].onAutoClose();
  fireEvent.click(screen.getByText('发送'));
  fireEvent.click(screen.getByText('清空'));
  expect(expire).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledTimes(2);
  expect(sonner.dismiss).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('移除')).toBeNull();
});

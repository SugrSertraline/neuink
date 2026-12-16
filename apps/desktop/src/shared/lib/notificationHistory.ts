import { useSyncExternalStore } from 'react';
import type { ToastInput } from '../hooks/useToast';

export type NotificationRecord = Pick<ToastInput, 'title' | 'description' | 'tone' | 'navigation'> & { id: string; time: number };
let records: NotificationRecord[] = [];
// Live controls are separate from the text history. Never replay an expired undo.
const active = new Map<string, { close: () => void; action?: ToastInput['action']; plain: boolean }>();
export const liveNotificationAction = (id: string) => active.get(id)?.action;
export function linkNotification(id: string, close: () => void, action?: ToastInput['action'], plain = false) {
  active.set(id, { close, action, plain });
  return () => {
    if (!active.delete(id) || !action) return;
    records = records.slice();
    listeners.forEach(listener => listener());
  };
}
export function recentPlainNotification(input: ToastInput) {
  const cutoff = Date.now() - 1200;
  return records.find(record => record.time >= cutoff && active.get(record.id)?.plain &&
    record.tone === input.tone && record.description === input.description && record.title === input.title)?.id;
}
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => records;
export const useNotificationHistory = () => useSyncExternalStore(subscribe, snapshot, snapshot);
export function rememberNotification(id: string, input: ToastInput) {
  // No callbacks, actions, credentials or persistence: expired undo actions must not be replayable.
  records = [{ id, title: input.title, description: input.description, tone: input.tone, navigation: input.navigation, time: Date.now() }, ...records].slice(0, 50);
  listeners.forEach(listener => listener());
}
export function clearNotificationHistory() {
  const visible = [...active.values()];
  active.clear();
  records = [];
  visible.forEach(item => item.close());
  listeners.forEach(listener => listener());
}
export function removeNotification(id: string) {
  const live = active.get(id);
  active.delete(id);
  records = records.filter(record => record.id !== id);
  live?.close();
  listeners.forEach(listener => listener());
}

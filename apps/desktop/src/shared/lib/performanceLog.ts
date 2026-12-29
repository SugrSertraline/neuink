import { invoke } from '@tauri-apps/api/core';

type Sample = { at: number; op: string; ms: number; value: number; ok: boolean };
const queue: Sample[] = [];
let enabled = false;
let writing = false;
let dropped = 0;

export function metric(op: string, ms = 0, value = 0, ok = true) {
  if (!enabled) return;
  if (queue.length >= 2048) { dropped++; return; }
  queue.push({ at: Date.now(), op, ms: Math.round(ms * 100) / 100, value, ok });
}

async function flush() {
  if (writing || !queue.length) return;
  writing = true;
  const samples = queue.splice(0, 512);
  try {
    await invoke('record_performance', { samples });
    if (dropped) { metric('buffer.dropped', 0, dropped, false); dropped = 0; }
  } catch {
    dropped += samples.length;
  } finally {
    writing = false;
  }
}

export async function measuredInvoke<T>(...args: Parameters<typeof invoke>): Promise<T> {
  const start = performance.now();
  let ok = false;
  try {
    const result = await invoke<T>(...args);
    ok = true;
    return result;
  } finally {
    metric('ipc.' + args[0], performance.now() - start, 0, ok);
  }
}

export function installPerformanceLog() {
  if (enabled || !('__TAURI_INTERNALS__' in window)) return;
  enabled = true;
  metric('session.start', performance.now(), navigator.hardwareConcurrency);
  const observer = typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')
    ? new PerformanceObserver(list => {
      for (const task of list.getEntries()) metric('ui.longtask', task.duration);
    }) : null;
  observer?.observe({ type: 'longtask', buffered: true });
  // Log only timings, never source URLs, document text or event targets.
  const frames = typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame')
    ? new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        const frame = entry as PerformanceEntry & {
          styleAndLayoutStart: number;
          scripts: Array<{ duration: number; forcedStyleAndLayoutDuration: number }>;
        };
        const layout = frame.styleAndLayoutStart ? frame.startTime + frame.duration - frame.styleAndLayoutStart : 0;
        const scripts = frame.scripts ?? [];
        metric('frame.script', scripts.reduce((sum, script) => sum + script.duration, 0), scripts.length);
        metric('frame.layout', Math.max(0, layout),
          Math.round(scripts.reduce((sum, script) => sum + (script.forcedStyleAndLayoutDuration || 0), 0)));
      }
    }) : null;
  frames?.observe({ type: 'long-animation-frame' });
  const writer = window.setInterval(flush, 1500);
  const memory = window.setInterval(() => {
    const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    if (heap) metric('heap.bytes', 0, heap.usedJSHeapSize);
    const canvases = document.querySelectorAll('canvas');
    let pixels = 0;
    canvases.forEach(canvas => { pixels += canvas.width * canvas.height; });
    metric('canvas.pixels', 0, pixels);
  }, 10000);
  const onError = (event: ErrorEvent) => metric('ui.error', 0, event.lineno || 0, false);
  const onRejected = () => metric('ui.rejection', 0, 0, false);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejected);
  window.addEventListener('pagehide', flush);
  import.meta.hot?.dispose(() => {
    observer?.disconnect();
    frames?.disconnect();
    window.clearInterval(writer);
    window.clearInterval(memory);
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejected);
    window.removeEventListener('pagehide', flush);
    void flush();
    enabled = false;
  });
}

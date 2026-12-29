import type { ToastContextValue } from '@/shared/hooks/useToast';

async function originalSizePng(image: HTMLImageElement) {
  let source = image;
  const src = image.currentSrc || image.src;
  // Tauri serves note attachments from an asset origin. Keep the displayed
  // image intact if this WebView doesn't grant cross-origin canvas access.
  if (!src.startsWith('data:') && new URL(src, document.baseURI).origin !== location.origin) {
    source = new Image();
    source.crossOrigin = 'anonymous';
    source.src = src;
  }
  await source.decode();
  const canvas = document.createElement('canvas');
  canvas.width = source.naturalWidth;
  canvas.height = source.naturalHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('无法读取图片');
  context.drawImage(source, 0, 0);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('无法编码图片')), 'image/png');
  });
}

export async function copyNoteImage(image: HTMLImageElement, notify?: ToastContextValue['notify']) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    notify?.({ tone: 'danger', title: '当前环境不支持复制图片' });
    return;
  }
  try {
    const item = new ClipboardItem({ 'image/png': originalSizePng(image) });
    await navigator.clipboard.write([item]);
    notify?.({ tone: 'success', title: '已复制图片', durationMs: 1300 });
  } catch {
    notify?.({ tone: 'danger', title: '复制图片失败', description: '请检查图片能否加载，以及是否允许写入剪贴板。' });
  }
}

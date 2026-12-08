import { convertFileSrc } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { ToastContextValue } from '@/shared/hooks/useToast';
import { ingestAgentImageBytes, ingestAgentImagePath } from '@/shared/ipc/agentImageApi';
import type { AssistantImageAttachment } from '@/shared/types/assistant';

export const MAX_COMPOSER_IMAGES = 10;
export const MAX_COMPOSER_IMAGE_BYTES = 20 * 1024 * 1024;
export const ALLOWED_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] as const;
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/bmp'
]);

export type PendingComposerImage = {
  id: string;
  fileName: string;
  previewUrl: string;
  revokeOnCleanup: boolean;
  sizeBytes?: number;
  source:
    | { kind: 'file'; file: File; base64Promise: Promise<string> }
    | { kind: 'path'; path: string };
};

export function fileToBase64(file: File): Promise<string> {
  return file.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let index = 0; index < bytes.length; index += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
    }
    return window.btoa(binary);
  });
}

export function extractClipboardImageFiles(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return [];
  const results: File[] = [];
  const seen = new Set<string>();
  const pushIfImage = (file: File | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    const key = `${file.name}:${file.size}:${file.type}:${file.lastModified}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push(file);
  };
  for (const file of Array.from(clipboardData.files ?? [])) {
    pushIfImage(file);
  }
  for (const item of Array.from(clipboardData.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      pushIfImage(item.getAsFile());
    }
  }
  return results;
}

export function extractDroppedImageFiles(dataTransfer: DataTransfer | null): File[] {
  if (!dataTransfer) return [];
  return Array.from(dataTransfer.files ?? []).filter((file) => isAllowedImageFile(file));
}

export function hasDraggedImageFiles(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer) return false;
  if (Array.from(dataTransfer.files ?? []).some((file) => isAllowedImageFile(file))) {
    return true;
  }
  return Array.from(dataTransfer.items ?? []).some(
    (item) => item.kind === 'file' && item.type.startsWith('image/')
  );
}

function isAllowedImageFile(file: File): boolean {
  if (file.type && ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) return true;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return (ALLOWED_IMAGE_EXTENSIONS as readonly string[]).includes(ext);
}

function baseNameFromPath(path: string): string {
  return path.split(/[\\/]/).pop() || 'image';
}

export function pendingImagesToOptimisticAttachments(
  pending: readonly PendingComposerImage[]
): AssistantImageAttachment[] {
  return pending.map((item) => ({
    imageId: `pending:${item.id}`,
    originalHash: '',
    imageUrl: `neuink-image://pending:${item.id}`,
    previewAbsPath: item.previewUrl,
    fileName: item.fileName,
    width: 0,
    height: 0,
    previewWidth: 0,
    previewHeight: 0,
    sizeBytes: item.sizeBytes ?? 0,
    bitmapAvailable: true
  }));
}

export async function ingestPendingComposerImages(
  root: string,
  conversationId: string,
  pending: readonly PendingComposerImage[]
): Promise<AssistantImageAttachment[]> {
  if (!pending.length) return [];
  return Promise.all(
    pending.map(async (item) => {
      if (item.source.kind === 'path') {
        return ingestAgentImagePath({
          root,
          conversationId,
          sourcePath: item.source.path
        });
      }
      const base64Data = await item.source.base64Promise;
      return ingestAgentImageBytes({
        root,
        conversationId,
        base64Data,
        fileName: item.fileName
      });
    })
  );
}

export function resolveImageDisplaySrc(previewAbsPath: string): string {
  if (!previewAbsPath) return '';
  if (/^(?:blob:|data:|https?:|asset:|tauri:)/i.test(previewAbsPath)) {
    return previewAbsPath;
  }
  return convertFileSrc(previewAbsPath);
}

/**
 * Owns pending composer image attachments without ever blocking Send during background file parsing.
 */
export function useAssistantComposerImages(notify?: ToastContextValue['notify']) {
  const [images, setImages] = useState<PendingComposerImage[]>([]);
  const imagesRef = useRef<PendingComposerImage[]>([]);
  imagesRef.current = images;

  useEffect(() => {
    return () => {
      for (const item of imagesRef.current) {
        if (item.revokeOnCleanup) {
          URL.revokeObjectURL(item.previewUrl);
        }
      }
    };
  }, []);

  const addFiles = useCallback(
    (files: File[]) => {
      if (!files.length) return;
      const accepted: PendingComposerImage[] = [];
      let rejectedFormat = 0;
      let rejectedSize = 0;
      let rejectedLimit = 0;
      const remaining = Math.max(0, MAX_COMPOSER_IMAGES - imagesRef.current.length);

      for (const file of files) {
        if (!isAllowedImageFile(file)) {
          rejectedFormat += 1;
          continue;
        }
        if (file.size <= 0 || file.size > MAX_COMPOSER_IMAGE_BYTES) {
          rejectedSize += 1;
          continue;
        }
        if (accepted.length >= remaining) {
          rejectedLimit += 1;
          continue;
        }
        const previewUrl =
          typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : '';
        accepted.push({
          id: `img-draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          fileName: file.name || `pasted-image-${Date.now()}.png`,
          previewUrl,
          revokeOnCleanup: Boolean(previewUrl),
          sizeBytes: file.size,
          // Begin encoding asynchronously right away without disabling Send.
          source: { kind: 'file', file, base64Promise: fileToBase64(file) }
        });
      }

      if (accepted.length > 0) {
        setImages((current) => [...current, ...accepted].slice(0, MAX_COMPOSER_IMAGES));
      }
      if (rejectedFormat > 0) {
        notify?.({
          tone: 'danger',
          title: '部分图片格式不支持',
          description: '仅支持 PNG、JPEG、WebP、GIF、BMP 图片格式。'
        });
      }
      if (rejectedSize > 0) {
        notify?.({
          tone: 'danger',
          title: '部分图片超过大小限制',
          description: '单张图片大小上限为 20 MB。'
        });
      }
      if (rejectedLimit > 0) {
        notify?.({
          tone: 'danger',
          title: '已达到图片数量上限',
          description: `单条消息最多附带 ${MAX_COMPOSER_IMAGES} 张图片。`
        });
      }
    },
    [notify]
  );

  const addPaths = useCallback(
    (paths: string[]) => {
      if (!paths.length) return;
      const remaining = Math.max(0, MAX_COMPOSER_IMAGES - imagesRef.current.length);
      if (remaining <= 0) {
        notify?.({
          tone: 'danger',
          title: '已达到图片数量上限',
          description: `单条消息最多附带 ${MAX_COMPOSER_IMAGES} 张图片。`
        });
        return;
      }
      const sliced = paths.slice(0, remaining);
      if (paths.length > remaining) {
        notify?.({
          tone: 'danger',
          title: '已截断超出数量的图片',
          description: `单条消息最多附带 ${MAX_COMPOSER_IMAGES} 张图片。`
        });
      }
      const next: PendingComposerImage[] = sliced.map((path) => ({
        id: `img-path-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        fileName: baseNameFromPath(path),
        previewUrl: convertFileSrc(path),
        revokeOnCleanup: false,
        source: { kind: 'path', path }
      }));
      setImages((current) => [...current, ...next].slice(0, MAX_COMPOSER_IMAGES));
    },
    [notify]
  );

  const pickImages = useCallback(async () => {
    try {
      const selected = await openDialog({
        multiple: true,
        filters: [
          {
            name: '图片',
            extensions: [...ALLOWED_IMAGE_EXTENSIONS]
          }
        ]
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      addPaths(paths.filter((item): item is string => typeof item === 'string' && item.length > 0));
    } catch (error) {
      notify?.({
        tone: 'danger',
        title: '选择图片失败',
        description: error instanceof Error ? error.message : String(error)
      });
    }
  }, [addPaths, notify]);

  const removeImage = useCallback((id: string) => {
    setImages((current) => {
      const target = current.find((item) => item.id === id);
      if (target?.revokeOnCleanup) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return current.filter((item) => item.id !== id);
    });
  }, []);

  /** Detaches images for submission without revoking active preview URLs needed by optimistic UI. */
  const takeImagesForSubmit = useCallback((): PendingComposerImage[] => {
    const taken = imagesRef.current;
    setImages([]);
    return taken;
  }, []);

  const clearImages = useCallback(() => {
    for (const item of imagesRef.current) {
      if (item.revokeOnCleanup) {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
    setImages([]);
  }, []);

  return {
    images,
    addFiles,
    addPaths,
    pickImages,
    removeImage,
    takeImagesForSubmit,
    clearImages
  };
}

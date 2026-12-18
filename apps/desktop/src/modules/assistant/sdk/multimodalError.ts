import { AgentStoppedError } from '../agent-core/agent';

export const NON_MULTIMODAL_MODEL_MESSAGE =
  '当前所选模型不支持图片输入，无法处理附带的图片。请移除图片后重新发送，或切换支持多模态的模型。';

const MULTIMODAL_REJECTION_PATTERNS: readonly RegExp[] = [
  /does not support (?:image|vision|multimodal|multi-modal)/i,
  /not support(?:ed)?.*(?:image|vision|multimodal|image_url|media)/i,
  /(?:image|vision|multimodal|image_url).*(?:not supported|unsupported|not allowed|invalid)/i,
  /not a (?:vision|multimodal) model/i,
  /only supports? text/i,
  /text[- ]only model/i,
  /unknown variant [`'"]?image_url[`'"]?/i,
  /invalid content type.*image/i,
  /image blocks? (?:are|is) not supported/i,
  /cannot (?:process|read|accept|handle) images?/i,
  /不支持(?:图片|图像|视觉|多模态)/,
  /仅支持文本/
];

function collectErrorSignals(error: unknown, depth = 0): { statuses: number[]; texts: string[] } {
  if (!error || depth > 4) return { statuses: [], texts: [] };
  if (typeof error === 'string') return { statuses: [], texts: [error] };
  if (typeof error !== 'object') return { statuses: [], texts: [] };

  const record = error as Record<string, unknown>;
  const statuses: number[] = [];
  const texts: string[] = [];

  for (const key of ['statusCode', 'status'] as const) {
    const val = record[key];
    if (typeof val === 'number' && Number.isFinite(val)) statuses.push(val);
  }
  for (const key of ['message', 'responseBody', 'data', 'error'] as const) {
    const val = record[key];
    if (typeof val === 'string' && val.trim()) {
      texts.push(val);
    } else if (val && typeof val === 'object' && key !== 'error') {
      try {
        texts.push(JSON.stringify(val).slice(0, 2000));
      } catch {
        // Ignore unserializable structures.
      }
    }
  }
  if ('cause' in record && record.cause) {
    const nested = collectErrorSignals(record.cause, depth + 1);
    statuses.push(...nested.statuses);
    texts.push(...nested.texts);
  }
  if ('error' in record && record.error && typeof record.error === 'object') {
    const nested = collectErrorSignals(record.error, depth + 1);
    statuses.push(...nested.statuses);
    texts.push(...nested.texts);
  }
  return { statuses, texts };
}

export function isUnsupportedMultimodalError(error: unknown): boolean {
  const { statuses, texts } = collectErrorSignals(error);
  const combined = texts.join('\n');
  if (!combined) return false;
  const matchedPattern = MULTIMODAL_REJECTION_PATTERNS.some((pattern) => pattern.test(combined));
  if (!matchedPattern) return false;
  if (statuses.length === 0) return true;
  return statuses.some((code) => code === 400 || code === 404 || code === 415 || code === 422);
}

/** Never silently downgrade image requests to a fake "cannot see" text placeholder. */
export function throwIfUnsupportedMultimodalError(error: unknown, hasDynamicImages: boolean): void {
  if (hasDynamicImages && isUnsupportedMultimodalError(error)) {
    throw new AgentStoppedError(NON_MULTIMODAL_MODEL_MESSAGE);
  }
}

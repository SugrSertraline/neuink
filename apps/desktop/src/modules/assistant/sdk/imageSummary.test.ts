import { describe, expect, it, vi } from 'vitest';
import type { ModelMessage } from 'ai';

import type { LlmProfile } from '@/shared/ipc/assistantApi';
import type { AssistantImageAttachment } from '@/shared/types/assistant';
import {
  buildPendingImageIndexesMessage,
  IMAGE_INDEX_MAX_CHARS,
  normalizeImageIndexText,
  resolveImageSummaryProfile,
  scheduleAsyncImageIndex
} from './imageSummary';

const mainProfile: LlmProfile = {
  id: 'main-1',
  name: 'Main',
  base_url: 'https://api.example.com/v1',
  model: 'gpt-4o',
  api_key: 'k',
  max_context_length: 128000,
  temperature: null,
  top_p: null,
  max_output_tokens: null,
  api_protocol: 'openai_compatible'
};

const dedicatedProfile: LlmProfile = {
  ...mainProfile,
  id: 'vision-index-1',
  name: 'Fast Vision',
  model: 'gemini-2.5-flash'
};

function makeImage(overrides: Partial<AssistantImageAttachment> = {}): AssistantImageAttachment {
  return {
    imageId: 'img_aaaa1111',
    originalHash: 'hash_aaaa1111',
    imageUrl: 'neuink-image://img_aaaa1111',
    previewAbsPath: 'D:/ws/conversations/.image-store/previews/hash_aaaa1111.jpg',
    fileName: 'fig1.png',
    width: 1200,
    height: 800,
    previewWidth: 512,
    previewHeight: 341,
    sizeBytes: 12345,
    bitmapAvailable: true,
    ...overrides
  };
}

describe('imageSummary', () => {
  it('falls back to main assistant profile when image summary model is unset', () => {
    expect(resolveImageSummaryProfile(null, mainProfile)).toBe(mainProfile);
    expect(resolveImageSummaryProfile(undefined, mainProfile)).toBe(mainProfile);
    expect(resolveImageSummaryProfile(dedicatedProfile, mainProfile)).toBe(dedicatedProfile);
  });

  it('normalizes and caps directory index text to <= 100 characters', () => {
    const longText = '```text\n' + '甲'.repeat(140) + '\n```';
    const normalized = normalizeImageIndexText(longText);
    expect(Array.from(normalized).length).toBeLessThanOrEqual(IMAGE_INDEX_MAX_CHARS);
    expect(normalized.endsWith('…')).toBe(true);
  });

  it('skips model request when deduplicated image already has ready index', async () => {
    const runTask = vi.fn();
    await scheduleAsyncImageIndex({
      root: 'D:/ws',
      conversationId: 'conv_1',
      image: makeImage({
        summary: { status: 'ready', text: '架构图，左侧输入右侧输出', updatedAt: '2026-11-26T00:00:00Z' }
      }),
      settings: dedicatedProfile,
      deps: { runTask }
    });
    expect(runTask).not.toHaveBeenCalled();
  });

  it('generates and saves index asynchronously and degrades cleanly on failure', async () => {
    const readPreview = vi.fn(async () => ({
      imageId: 'img_aaaa1111',
      base64Data: btoa('jpeg-bytes'),
      mimeType: 'image/jpeg',
      width: 512,
      height: 341
    }));
    const updateSummary = vi.fn(async (req) => makeImage({ summary: { status: req.status, text: req.text ?? null, updatedAt: '' } }));
    const runTask = vi.fn(async () => ({
      text: '实验对比折线图，顶部标题，中部三条曲线，右下角图例。',
      finishReason: 'stop' as const
    }));

    await scheduleAsyncImageIndex({
      root: 'D:/ws',
      conversationId: 'conv_1',
      image: makeImage({ originalHash: 'hash_success' }),
      settings: dedicatedProfile,
      deps: { readPreview, updateSummary, runTask }
    });

    expect(runTask).toHaveBeenCalledTimes(1);
    expect(updateSummary).toHaveBeenLastCalledWith(
      expect.objectContaining({
        imageId: 'img_aaaa1111',
        status: 'ready',
        text: '实验对比折线图，顶部标题，中部三条曲线，右下角图例。',
        model: 'gemini-2.5-flash'
      })
    );

    // Failure should record failed status without rejecting.
    const failingRun = vi.fn(async () => {
      throw new Error('rate limit');
    });
    await expect(
      scheduleAsyncImageIndex({
        root: 'D:/ws',
        conversationId: 'conv_1',
        image: makeImage({ originalHash: 'hash_fail' }),
        settings: dedicatedProfile,
        deps: { readPreview, updateSummary, runTask: failingRun }
      })
    ).resolves.toBeUndefined();
    expect(updateSummary).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'failed' })
    );
  });

  it('injects newly ready historical image indexes on next turn without repeating already-delivered ones', async () => {
    const metaList: AssistantImageAttachment[] = [
      makeImage({
        imageId: 'img_turn1',
        summary: { status: 'ready', text: '左侧架构图，右侧参数表', updatedAt: '2026-11-26T00:00:00Z' }
      }),
      makeImage({
        imageId: 'img_turn2_current',
        summary: { status: 'pending', updatedAt: '2026-11-26T00:01:00Z' }
      })
    ];

    // Turn 2: img_turn1 is injected, img_turn2_current (current turn) is skipped.
    const turn2Msg = await buildPendingImageIndexesMessage({
      root: 'D:/ws',
      conversationId: 'conv_1',
      history: [],
      currentTurnImageIds: new Set(['img_turn2_current']),
      loadMeta: async () => metaList
    });
    expect(turn2Msg).not.toBeNull();
    expect(String(turn2Msg?.content)).toContain('img_turn1');
    expect(String(turn2Msg?.content)).toContain('左侧架构图，右侧参数表');
    expect(String(turn2Msg?.content)).not.toContain('img_turn2_current');

    // Turn 3 with turn2Msg in history: img_turn1 is NOT repeated, img_turn2_current pending notice appears once.
    const historyWithTurn2: ModelMessage[] = [turn2Msg!];
    const turn3Msg = await buildPendingImageIndexesMessage({
      root: 'D:/ws',
      conversationId: 'conv_1',
      history: historyWithTurn2,
      currentTurnImageIds: new Set(),
      loadMeta: async () => metaList
    });
    expect(turn3Msg).not.toBeNull();
    expect(String(turn3Msg?.content)).not.toContain('img_turn1');
    expect(String(turn3Msg?.content)).toContain('img_turn2_current');

    // Turn 4 with no status changes: returns null (zero redundant messages).
    const turn4Msg = await buildPendingImageIndexesMessage({
      root: 'D:/ws',
      conversationId: 'conv_1',
      history: [...historyWithTurn2, turn3Msg!],
      currentTurnImageIds: new Set(),
      loadMeta: async () => metaList
    });
    expect(turn4Msg).toBeNull();
  });
});

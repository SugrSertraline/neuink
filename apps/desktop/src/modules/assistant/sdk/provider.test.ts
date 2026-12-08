import { describe, expect, it, vi } from 'vitest';
import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { generateText } from 'ai';
import type { LlmProfile } from '@/shared/ipc/assistantApi';
import { createNeuinkModel } from './provider';

vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }));

import { providerModelInfoFromApiItem } from './provider';

it('reports an HTML website response as a model endpoint error', async () => {
  vi.mocked(tauriFetch).mockResolvedValueOnce(new Response('<html>private gateway page</html>', {
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  }));
  const model = createNeuinkModel({ base_url: 'https://example.invalid', model: 'test',
    api_protocol: 'openai_compatible' } as LlmProfile);
  await expect(generateText({ model, prompt: 'Hello', maxRetries: 0 }))
    .rejects.toThrow('模型服务返回了网页而非 API 数据');
});

describe('provider model metadata', () => {
  it('keeps context window and maximum output as separate values', () => {
    const metadata = providerModelInfoFromApiItem(
      {
        context_length: 1_048_576,
        id: 'deepseek/deepseek-v4-pro',
        name: 'DeepSeek V4 Pro',
        top_provider: {
          context_length: 1_048_576,
          max_completion_tokens: 384_000
        }
      },
      'provider'
    );

    expect(metadata.maxContextLength).toBe(1_048_576);
    expect(metadata.maxOutputTokens).toBe(384_000);
    expect(metadata.modelContextLength).toBe(1_048_576);
  });

  it('uses the serving limit while preserving the larger nominal model context as reference', () => {
    const metadata = providerModelInfoFromApiItem(
      {
        context_length: 163_840,
        id: 'deepseek/deepseek-r1',
        top_provider: {
          context_length: 64_000,
          max_completion_tokens: 16_000
        }
      },
      'provider'
    );

    expect(metadata.maxContextLength).toBe(64_000);
    expect(metadata.modelContextLength).toBe(163_840);
    expect(metadata.providerContextLength).toBe(64_000);
  });
});

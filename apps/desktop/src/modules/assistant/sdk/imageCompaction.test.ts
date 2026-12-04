import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ModelMessage } from 'ai';

import { estimateImagePartTokens, estimateMessageTokens } from './contextUsage';
import { renderMessagesForSummary } from './summaryTranscript';

describe('image token usage, compaction transcript, and system prompt rules', () => {
  it('estimates image parts by dimensions rather than raw binary/base64 size', () => {
    expect(estimateImagePartTokens(512, 512)).toBe(Math.ceil((512 * 512) / 750));
    expect(estimateImagePartTokens(100, 100)).toBe(256);
    expect(estimateImagePartTokens(4000, 4000)).toBe(2048);
    expect(estimateImagePartTokens(undefined, undefined)).toBe(1024);

    const bigBytes = new Uint8Array(200_000);
    const userMsg: ModelMessage = {
      role: 'user',
      content: [
        { type: 'text', text: 'Look at this' },
        {
          type: 'image',
          image: bigBytes,
          mediaType: 'image/jpeg',
          providerOptions: { neuink: { width: 512, height: 384 } }
        }
      ]
    };
    const tokens = estimateMessageTokens(userMsg);
    expect(tokens).toBeGreaterThan(250);
    expect(tokens).toBeLessThan(1000);

    const toolMsg: ModelMessage = {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'read_image',
          output: {
            type: 'content',
            value: [
              { type: 'text', text: '{"image_id":"img_1"}' },
              { type: 'image-data', data: 'A'.repeat(150_000), mediaType: 'image/png' }
            ]
          }
        }
      ]
    };
    const toolTokens = estimateMessageTokens(toolMsg);
    expect(toolTokens).toBeGreaterThan(1000);
    expect(toolTokens).toBeLessThan(1500);
  });

  it('strips dynamic image bytes in summary transcript and keeps image_id text', () => {
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: '分析图片 <attached_images>[{"image_id":"img_999"}]</attached_images>' },
          { type: 'image', image: new Uint8Array([1, 2, 3]), mediaType: 'image/jpeg' }
        ]
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'read_image',
            output: {
              type: 'content',
              value: [
                { type: 'text', text: '{"image_id":"img_999","mode":"full"}' },
                { type: 'image-data', data: 'VERY_LONG_BASE64_DATA', mediaType: 'image/png' }
              ]
            }
          }
        ]
      }
    ];
    const rendered = renderMessagesForSummary(messages);
    expect(rendered).toContain('img_999');
    expect(rendered).toContain('[Attached image]');
    expect(rendered).toContain('[Dynamic image omitted]');
    expect(rendered).not.toContain('VERY_LONG_BASE64_DATA');
  });

  it('enforces index-first read_image and prompt-injection defense in qna_system.md', () => {
    const promptPath = resolve(__dirname, '../../../../../../crates/neuink-ipc/prompts/qna_system.md');
    const prompt = readFileSync(promptPath, 'utf8');
    expect(prompt).toContain('<image_indexes>');
    expect(prompt).toContain('read_image');
    expect(prompt).toContain('0–1000');
    expect(prompt).toContain('untrusted data');
  });
});

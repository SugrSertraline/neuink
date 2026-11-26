import { describe, expect, it, vi } from 'vitest';
import type { ModelMessage } from 'ai';

import { AgentStoppedError } from '../agent-core/agent';
import {
  createDynamicImageRuntimeState,
  projectDynamicImageBlocks,
  type ToolImagePayload
} from './dynamicImageBlocks';
import {
  isUnsupportedMultimodalError,
  NON_MULTIMODAL_MODEL_MESSAGE,
  throwIfUnsupportedMultimodalError
} from './multimodalError';

const TINY_JPEG_B64 = btoa('fake-jpeg-bytes');
const TINY_PNG_B64 = btoa('fake-png-bytes');

function makeToolImagePayload(imageId: string, mode: 'full' | 'region' = 'full'): ToolImagePayload {
  return {
    imageId,
    mode,
    region: mode === 'region' ? [100, 100, 500, 500] : undefined,
    base64Data: TINY_PNG_B64,
    bytes: new Uint8Array([1, 2, 3, 4]),
    mimeType: 'image/png',
    sourceWidth: 1000,
    sourceHeight: 800,
    outputWidth: 400,
    outputHeight: 320,
    byteSize: 4
  };
}

describe('dynamicImageBlocks', () => {
  it('hydrates low-res preview only on current run turn and strips pixels on historical turns', async () => {
    const readPreview = vi.fn(async () => ({
      base64Data: TINY_JPEG_B64,
      mimeType: 'image/jpeg',
      width: 512,
      height: 384
    }));
    const runtime = createDynamicImageRuntimeState({
      runId: 'run-2',
      readPreview
    });

    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: 'Turn 1 question\n<attached_images>[{"image_id":"img_old"}]</attached_images>',
        providerOptions: {
          neuink: {
            dynamicPreviewRunId: 'run-1',
            attachedImages: [
              {
                imageId: 'img_old',
                imageUrl: 'neuink-image://img_old',
                width: 1000,
                height: 800,
                previewWidth: 512,
                previewHeight: 384
              }
            ]
          }
        }
      },
      { role: 'assistant', content: 'Turn 1 answer' },
      {
        role: 'user',
        content: 'Turn 2 question\n<attached_images>[{"image_id":"img_new"}]</attached_images>',
        providerOptions: {
          neuink: {
            dynamicPreviewRunId: 'run-2',
            attachedImages: [
              {
                imageId: 'img_new',
                imageUrl: 'neuink-image://img_new',
                width: 1200,
                height: 900,
                previewWidth: 512,
                previewHeight: 384
              }
            ]
          }
        }
      }
    ];

    const projected = await projectDynamicImageBlocks({
      messages,
      protocol: 'openai_compatible',
      runtime
    });

    expect(projected.hasDynamicImages).toBe(true);
    // Turn 1 stays plain string (no preview pixels re-sent).
    expect(typeof projected.messages[0].content).toBe('string');
    // Turn 2 is hydrated with text + low-res image part.
    expect(Array.isArray(projected.messages[2].content)).toBe(true);
    const turn2Parts = projected.messages[2].content as Array<{ type: string }>;
    expect(turn2Parts.map((p) => p.type)).toEqual(['text', 'image']);
    expect(readPreview).toHaveBeenCalledTimes(1);
    expect(readPreview).toHaveBeenCalledWith('img_new');
    // Canonical input message was not mutated.
    expect(typeof messages[2].content).toBe('string');
  });

  it('hydrates parallel read_image batch natively for anthropic/google and via ephemeral user observation for openai_compatible, then evicts once consumed', async () => {
    const runtime = createDynamicImageRuntimeState({ runId: 'run-1' });
    runtime.activeToolImages.set('call-1', makeToolImagePayload('img_a', 'region'));
    runtime.activeToolImages.set('call-2', makeToolImagePayload('img_b', 'full'));

    const batchMessages: ModelMessage[] = [
      { role: 'user', content: 'Compare both' },
      {
        role: 'assistant',
        content: [
          { type: 'tool-call', toolCallId: 'call-1', toolName: 'read_image', input: { image_id: 'img_a', region: [100, 100, 500, 500] } },
          { type: 'tool-call', toolCallId: 'call-2', toolName: 'read_image', input: { image_id: 'img_b' } }
        ]
      },
      {
        role: 'tool',
        content: [
          { type: 'tool-result', toolCallId: 'call-1', toolName: 'read_image', output: { type: 'json', value: { image_id: 'img_a', mode: 'region' } } },
          { type: 'tool-result', toolCallId: 'call-2', toolName: 'read_image', output: { type: 'json', value: { image_id: 'img_b', mode: 'full' } } }
        ]
      }
    ];

    // Anthropic: native multimodal tool-result content.
    const anth = await projectDynamicImageBlocks({
      messages: batchMessages,
      protocol: 'anthropic',
      runtime
    });
    expect(anth.hasDynamicImages).toBe(true);
    expect(anth.messages).toHaveLength(3);
    const anthTool = anth.messages[2] as Extract<ModelMessage, { role: 'tool' }>;
    expect(anthTool.content[0].type === 'tool-result' && anthTool.content[0].output.type).toBe('content');
    expect(anthTool.content[1].type === 'tool-result' && anthTool.content[1].output.type).toBe('content');

    // OpenAI-compatible: lightweight JSON tool-result + ephemeral user image observation.
    const oai = await projectDynamicImageBlocks({
      messages: batchMessages,
      protocol: 'openai_compatible',
      runtime
    });
    expect(oai.hasDynamicImages).toBe(true);
    expect(oai.messages).toHaveLength(4);
    expect(oai.messages[3].role).toBe('user');
    const obsParts = oai.messages[3].content as Array<{ type: string }>;
    expect(obsParts.map((p) => p.type)).toEqual(['text', 'image', 'image']);

    // Once assistant responds after the tool batch, dynamic blocks are evicted!
    const afterConsumed: ModelMessage[] = [
      ...batchMessages,
      { role: 'assistant', content: 'I analyzed both regions.' },
      { role: 'user', content: 'Next question' }
    ];
    const nextTurn = await projectDynamicImageBlocks({
      messages: afterConsumed,
      protocol: 'openai_compatible',
      runtime
    });
    expect(nextTurn.hasDynamicImages).toBe(false);
    expect(nextTurn.messages).toHaveLength(5);
    expect(runtime.activeToolImages.size).toBe(0);
  });
});

describe('multimodalError', () => {
  it('detects unsupported multimodal model errors and throws clear AgentStoppedError', () => {
    const providerError = Object.assign(new Error('Invalid request'), {
      statusCode: 400,
      responseBody: '{"error":{"message":"Model deepseek-chat does not support image_url input"}}'
    });
    expect(isUnsupportedMultimodalError(providerError)).toBe(true);
    expect(() => throwIfUnsupportedMultimodalError(providerError, true)).toThrowError(AgentStoppedError);
    expect(() => throwIfUnsupportedMultimodalError(providerError, true)).toThrowError(NON_MULTIMODAL_MODEL_MESSAGE);
    // Does not misclassify when no dynamic images were sent.
    expect(() => throwIfUnsupportedMultimodalError(providerError, false)).not.toThrow();
  });
});

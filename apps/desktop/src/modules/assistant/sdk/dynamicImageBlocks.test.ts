import { describe, expect, it, vi } from 'vitest';
import type { ModelMessage } from 'ai';

import { AgentStoppedError } from '../agent-core/agent';
import {
  createDynamicImageRuntimeState,
  extractConversationImageIds,
  FIRST_TURN_ORIGINAL_IMAGE_LIMIT,
  formatAttachedImagesBlock,
  projectDynamicImageBlocks,
  resolveFirstTurnImageDelivery,
  type AttachedImageDescriptor,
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

function makeAttached(index: number): AttachedImageDescriptor {
  return {
    imageId: `img_${index}`,
    imageUrl: `neuink-image://img_${index}`,
    width: 2400,
    height: 1600,
    previewWidth: 512,
    previewHeight: 341
  };
}

describe('dynamicImageBlocks', () => {
  it('hydrates uncompressed original only on current run turn for <=4 images and strips pixels on historical turns', async () => {
    expect(FIRST_TURN_ORIGINAL_IMAGE_LIMIT).toBe(4);
    expect(resolveFirstTurnImageDelivery(1)).toBe('original');
    expect(resolveFirstTurnImageDelivery(4)).toBe('original');
    expect(resolveFirstTurnImageDelivery(5)).toBe('thumbnail');

    const readOriginal = vi.fn(async (imageId: string) => ({
      base64Data: TINY_PNG_B64,
      mimeType: 'image/png',
      width: 2400,
      height: 1600,
      imageId
    }));
    const readPreview = vi.fn(async () => ({
      base64Data: TINY_JPEG_B64,
      mimeType: 'image/jpeg',
      width: 512,
      height: 384
    }));
    const runtime = createDynamicImageRuntimeState({
      runId: 'run-2',
      readOriginal,
      readPreview
    });

    const turn2Images = [makeAttached(1), makeAttached(2), makeAttached(3), makeAttached(4)];
    const attachedBlock = formatAttachedImagesBlock(turn2Images);
    expect(attachedBlock).toContain('"first_turn_delivery":"original"');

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
        content: `Turn 2 question\n${attachedBlock}`,
        providerOptions: {
          neuink: {
            dynamicPreviewRunId: 'run-2',
            attachedImages: turn2Images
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
    // Turn 1 stays plain string (no pixels re-sent).
    expect(typeof projected.messages[0].content).toBe('string');
    // Turn 2 (4 images) is hydrated with text + 4 uncompressed original image parts.
    expect(Array.isArray(projected.messages[2].content)).toBe(true);
    const turn2Parts = projected.messages[2].content as Array<{
      type: string;
      mediaType?: string;
      providerOptions?: { neuink?: { dynamicBlock?: string; width?: number; height?: number } };
    }>;
    expect(turn2Parts.map((p) => p.type)).toEqual(['text', 'image', 'image', 'image', 'image']);
    expect(turn2Parts[1].mediaType).toBe('image/png');
    expect(turn2Parts[1].providerOptions?.neuink).toMatchObject({
      dynamicBlock: 'user_original',
      width: 2400,
      height: 1600
    });
    expect(readOriginal).toHaveBeenCalledTimes(4);
    expect(readPreview).not.toHaveBeenCalled();
    // Canonical input message was not mutated.
    expect(typeof messages[2].content).toBe('string');

    // Subsequent step in the same run reuses cached originals without re-reading IPC.
    await projectDynamicImageBlocks({
      messages,
      protocol: 'openai_compatible',
      runtime
    });
    expect(readOriginal).toHaveBeenCalledTimes(4);
  });

  it('uses low-res thumbnails on first turn when more than 4 images are attached', async () => {
    const readOriginal = vi.fn(async () => ({
      base64Data: TINY_PNG_B64,
      mimeType: 'image/png',
      width: 2400,
      height: 1600
    }));
    const readPreview = vi.fn(async () => ({
      base64Data: TINY_JPEG_B64,
      mimeType: 'image/jpeg',
      width: 512,
      height: 341
    }));
    const runtime = createDynamicImageRuntimeState({
      runId: 'run-many',
      readOriginal,
      readPreview
    });

    const fiveImages = [1, 2, 3, 4, 5].map(makeAttached);
    const attachedBlock = formatAttachedImagesBlock(fiveImages);
    expect(attachedBlock).toContain('"first_turn_delivery":"thumbnail"');

    const projected = await projectDynamicImageBlocks({
      messages: [
        {
          role: 'user',
          content: `Compare these 5 charts\n${attachedBlock}`,
          providerOptions: {
            neuink: {
              dynamicPreviewRunId: 'run-many',
              attachedImages: fiveImages
            }
          }
        }
      ],
      protocol: 'openai_compatible',
      runtime
    });

    expect(projected.hasDynamicImages).toBe(true);
    const parts = projected.messages[0].content as Array<{
      type: string;
      mediaType?: string;
      providerOptions?: { neuink?: { dynamicBlock?: string; width?: number; height?: number } };
    }>;
    expect(parts.map((p) => p.type)).toEqual(['text', 'image', 'image', 'image', 'image', 'image']);
    expect(parts[1].mediaType).toBe('image/jpeg');
    expect(parts[1].providerOptions?.neuink).toMatchObject({
      dynamicBlock: 'user_preview',
      width: 512,
      height: 341
    });
    expect(readPreview).toHaveBeenCalledTimes(5);
    expect(readOriginal).not.toHaveBeenCalled();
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

describe('extractConversationImageIds', () => {
  it('collects current pinned figure images and multi-turn historical visual handles without including ordinary paragraphs', () => {
    const ids = extractConversationImageIds(
      [
        {
          message_id: 'm1',
          role: 'user',
          content: 'Explain figure',
          created_at: '',
          source_links: [],
          parts: [
            {
              type: 'context-snapshot',
              items: [
                {
                  id: 's-fig',
                  kind: 'segment',
                  entryId: 'paper-a',
                  entryTitle: 'A',
                  segmentUid: 'fig-1',
                  segmentType: 'figure',
                  pageIdx: 0,
                  text: 'images/fig1.png',
                  addedAt: ''
                },
                {
                  id: 's-para',
                  kind: 'segment',
                  entryId: 'paper-a',
                  entryTitle: 'A',
                  segmentUid: 'para-1',
                  segmentType: 'paragraph',
                  pageIdx: 0,
                  text: 'Plain paragraph',
                  addedAt: ''
                }
              ]
            },
            {
              type: 'model-transcript',
              transcript: {
                version: 2,
                runId: 'r1',
                capturedAt: '',
                profileId: 'p',
                model: 'm',
                protocol: 'openai_compatible',
                messages: [],
                inputMessages: [
                  {
                    role: 'user',
                    content:
                      '<workspace_context>\n{"pinned_segments":[{"entry_id":"paper-b","segment_uid":"cap-1","image_id":"seg:paper-b:cap-1"}]}\n</workspace_context>',
                    providerOptions: { neuink: { context: 'workspace_context' } }
                  }
                ],
                sources: []
              }
            }
          ]
        }
      ],
      [],
      {
        metadata_only: true,
        active_entry: null,
        active_note: null,
        document: null,
        pinned_segments: [
          {
            entry_id: 'paper-c',
            entry_title: 'C',
            segment_uid: 'tbl-1',
            page_idx: 2,
            text: '',
            text_char_count: 0,
            truncated: true,
            segment_type: 'table',
            has_image: true,
            image_id: 'seg:paper-c:tbl-1'
          }
        ],
        warnings: []
      }
    );

    expect(ids.has('seg:paper-a:fig-1')).toBe(true);
    expect(ids.has('seg:paper-b:cap-1')).toBe(true);
    expect(ids.has('seg:paper-c:tbl-1')).toBe(true);
    expect(ids.has('seg:paper-a:para-1')).toBe(false);
  });

  it('keeps image ids returned by a previous search_library tool result for the next turn', () => {
    const messages = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'search-1',
            toolName: 'search_library',
            output: {
              type: 'json',
              value: {
                task_results: [
                  { evidence: [{ image_id: 'seg:paper-z:fig-9' }] }
                ]
              }
            }
          }
        ]
      }
    ] as unknown as ModelMessage[];
    const ids = extractConversationImageIds([
      {
        message_id: 'm2',
        role: 'user',
        content: 'What is in Figure 9?',
        created_at: '',
        source_links: [],
        parts: [
          {
            type: 'model-transcript',
            transcript: {
              version: 2,
              runId: 'r2',
              capturedAt: '',
              profileId: 'p',
              model: 'm',
              protocol: 'openai_compatible',
              messages,
              inputMessages: [],
              sources: []
            }
          }
        ]
      }
    ]);
    expect(ids.has('seg:paper-z:fig-9')).toBe(true);
  });
});

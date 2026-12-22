import { afterEach, describe, expect, it, vi } from 'vitest';

import type { LlmProfile } from '@/shared/ipc/assistantApi';
import { AgentToolNotExecutedError } from '../agent-core/agent';
import { createDynamicImageRuntimeState } from './dynamicImageBlocks';
import { createImageReadTool, modelExplicitlyDisallowsImageInput } from './imageTools';
import { resetPublicCatalogMemory } from './modelCatalogStore';
import { formatReadSegmentOutput, formatSearchSegmentsOutput } from './toolOutput';

const SAMPLE_B64 = btoa('png-payload');

describe('read_image tool', () => {
  it('reads full image when region is omitted and registers dynamic block without leaking base64 into output', async () => {
    const dynamicImages = createDynamicImageRuntimeState({ runId: 'run-1' });
    const emit = vi.fn();
    const observe = vi.fn();
    const readView = vi.fn(async () => ({
      imageId: 'img_1234',
      mode: 'full' as const,
      base64Data: SAMPLE_B64,
      mimeType: 'image/png',
      sourceWidth: 1600,
      sourceHeight: 900,
      outputWidth: 1536,
      outputHeight: 864,
      byteSize: 11
    }));

    const readTool = createImageReadTool({
      root: 'D:/workspace',
      conversationId: 'conv_1',
      allowedImageIds: new Set(['img_1234']),
      dynamicImages,
      emit,
      observe,
      readView
    });

    const result = await readTool.execute!(
      { image_id: 'img_1234' },
      { toolCallId: 'call-full', messages: [] }
    );

    expect(readView).toHaveBeenCalledWith({
      root: 'D:/workspace',
      conversationId: 'conv_1',
      imageId: 'img_1234',
      region: undefined
    });
    expect(result).toMatchObject({
      kind: 'read_image',
      image_id: 'img_1234',
      mode: 'full',
      region: null,
      output_width: 1536,
      output_height: 864,
      delivery: 'dynamic_block'
    });
    expect(JSON.stringify(result)).not.toContain(SAMPLE_B64);
    expect(dynamicImages.activeToolImages.get('call-full')?.imageId).toBe('img_1234');
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ toolName: 'read_image', status: 'done' }));
    expect(observe).toHaveBeenCalledTimes(1);
  });

  it('crops region with normalized 0-1000 coordinates and rejects invalid regions or foreign image_id', async () => {
    const dynamicImages = createDynamicImageRuntimeState({ runId: 'run-2' });
    const readView = vi.fn(async (req) => ({
      imageId: req.imageId,
      mode: 'region' as const,
      region: req.region,
      base64Data: SAMPLE_B64,
      mimeType: 'image/png',
      sourceWidth: 1000,
      sourceHeight: 1000,
      outputWidth: 400,
      outputHeight: 300,
      byteSize: 11
    }));

    const readTool = createImageReadTool({
      root: 'D:/workspace',
      conversationId: 'conv_1',
      allowedImageIds: new Set(['img_1234']),
      dynamicImages,
      emit: vi.fn(),
      observe: vi.fn(),
      readView
    });

    const cropped = await readTool.execute!(
      { image_id: 'img_1234', region: [100, 200, 500, 500] },
      { toolCallId: 'call-crop', messages: [] }
    );
    expect(cropped).toMatchObject({
      mode: 'region',
      region: [100, 200, 500, 500]
    });

    // Reject foreign image ID.
    await expect(
      readTool.execute!({ image_id: 'img_other' }, { toolCallId: 'call-bad-id', messages: [] })
    ).rejects.toBeInstanceOf(AgentToolNotExecutedError);

    // Reject out-of-range / inverted / tiny normalized coordinates.
    await expect(
      readTool.execute!({ image_id: 'img_1234', region: [500, 0, 500, 500] }, { toolCallId: 'c1', messages: [] })
    ).rejects.toBeInstanceOf(AgentToolNotExecutedError);
    await expect(
      readTool.execute!({ image_id: 'img_1234', region: [0, 0, 1001, 500] }, { toolCallId: 'c2', messages: [] })
    ).rejects.toBeInstanceOf(AgentToolNotExecutedError);
    await expect(
      readTool.execute!({ image_id: 'img_1234', region: [0, 0, 5, 5] }, { toolCallId: 'c3', messages: [] })
    ).rejects.toBeInstanceOf(AgentToolNotExecutedError);
  });

  it('reads pinned paper segment images without conversationId and registers [S#] evidence', async () => {
    const dynamicImages = createDynamicImageRuntimeState({ runId: 'run-seg' });
    const addSource = vi.fn(() => 4);
    const emit = vi.fn();
    const observe = vi.fn();
    const readView = vi.fn(async () => ({
      imageId: 'seg:paper-1:fig-2',
      mode: 'full' as const,
      base64Data: SAMPLE_B64,
      mimeType: 'image/png',
      sourceWidth: 1200,
      sourceHeight: 800,
      outputWidth: 1200,
      outputHeight: 800,
      byteSize: 11,
      source: {
        entryId: 'paper-1',
        entryTitle: 'Vision Paper',
        segmentUid: 'fig-2',
        pageIdx: 3,
        quote: 'Figure 2: Results overview.'
      }
    }));

    const readTool = createImageReadTool({
      root: 'D:/workspace',
      allowedImageIds: new Set(['seg:paper-1:fig-2']),
      dynamicImages,
      addSource,
      emit,
      observe,
      readView
    });

    const result = await readTool.execute!(
      { image_id: 'seg:paper-1:fig-2' },
      { toolCallId: 'call-seg', messages: [] }
    );

    expect(result).toMatchObject({
      kind: 'read_image',
      image_id: 'seg:paper-1:fig-2',
      marker: '[S4]',
      entry_id: 'paper-1',
      entry_title: 'Vision Paper',
      segment_uid: 'fig-2',
      page: 4,
      delivery: 'dynamic_block'
    });
    expect(addSource).toHaveBeenCalledWith({
      entry_id: 'paper-1',
      entry_title: 'Vision Paper',
      segment_uid: 'fig-2',
      page_idx: 3,
      quote: 'Figure 2: Results overview.'
    });
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        toolName: 'read_image',
        status: 'done',
        sources: [
          expect.objectContaining({
            entry_id: 'paper-1',
            segment_uid: 'fig-2',
            page_idx: 3
          })
        ]
      })
    );
    expect(dynamicImages.activeToolImages.get('call-seg')?.imageId).toBe('seg:paper-1:fig-2');
  });

  it('authorizes autonomous paper segment reads by frozen entry scope and rejects out-of-scope entries', async () => {
    const dynamicImages = createDynamicImageRuntimeState({ runId: 'run-scope' });
    const readView = vi.fn(async (req) => ({
      imageId: req.imageId,
      mode: 'full' as const,
      base64Data: SAMPLE_B64,
      mimeType: 'image/png',
      sourceWidth: 1000,
      sourceHeight: 800,
      outputWidth: 1000,
      outputHeight: 800,
      byteSize: 11,
      source: {
        entryId: 'paper-in-scope',
        entryTitle: 'Scoped Paper',
        segmentUid: 'fig-9',
        pageIdx: 5,
        quote: 'Figure 9: Ablation curves.'
      }
    }));

    const readTool = createImageReadTool({
      root: 'D:/workspace',
      allowedConversationImageIds: new Set(),
      allowedSegmentEntryIds: new Set(['paper-in-scope']),
      dynamicImages,
      addSource: () => 2,
      emit: vi.fn(),
      observe: vi.fn(),
      readView
    });

    // Any segment inside the frozen paper scope is authorized without pre-enumerating its UID.
    const allowed = await readTool.execute!(
      { image_id: 'seg:paper-in-scope:fig-9' },
      { toolCallId: 'call-in-scope', messages: [] }
    );
    expect(allowed).toMatchObject({
      kind: 'read_image',
      image_id: 'seg:paper-in-scope:fig-9',
      marker: '[S2]'
    });

    // Paper outside the frozen scope is rejected before invoking IPC.
    await expect(
      readTool.execute!(
        { image_id: 'seg:paper-other:fig-1' },
        { toolCallId: 'call-out-of-scope', messages: [] }
      )
    ).rejects.toBeInstanceOf(AgentToolNotExecutedError);
    expect(readView).toHaveBeenCalledTimes(1);
  });
});

describe('modelExplicitlyDisallowsImageInput', () => {
  afterEach(() => {
    resetPublicCatalogMemory();
    vi.unstubAllGlobals();
  });

  it('returns true only when cached catalog explicitly lists non-image input modalities', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      }
    });

    localStorage.setItem(
      'neuink.publicModelCatalog.v1',
      JSON.stringify({
        version: 1,
        updatedAt: new Date().toISOString(),
        warnings: [],
        models: [
          {
            id: 'deepseek-chat',
            providerId: 'openai',
            providerName: 'OpenAI',
            providerApi: 'https://api.openai.com/v1',
            inputModalities: ['text'],
            outputModalities: ['text']
          },
          {
            id: 'gpt-4o',
            providerId: 'openai',
            providerName: 'OpenAI',
            providerApi: 'https://api.openai.com/v1',
            inputModalities: ['text', 'image'],
            outputModalities: ['text']
          }
        ]
      })
    );

    const makeProfile = (baseUrl: string, model: string): LlmProfile => ({
      id: 'p1',
      name: model,
      base_url: baseUrl,
      model,
      api_key: null,
      api_protocol: 'openai_compatible',
      max_context_length: null,
      temperature: null,
      top_p: null,
      max_output_tokens: null
    });

    expect(modelExplicitlyDisallowsImageInput(makeProfile('https://api.openai.com/v1', 'deepseek-chat'))).toBe(true);
    expect(modelExplicitlyDisallowsImageInput(makeProfile('https://api.openai.com/v1', 'gpt-4o'))).toBe(false);
    expect(modelExplicitlyDisallowsImageInput(makeProfile('https://custom-proxy.local/v1', 'my-vlm'))).toBe(false);
  });
});

describe('toolOutput visual metadata passthrough', () => {
  it('exposes image_id on read_segment_content and lightweight segment_type on visual search hits', () => {
    const readOut = formatReadSegmentOutput(
      {
        entry_id: 'paper-1',
        entry_title: 'Vision Paper',
        segment_uid: 'fig-2',
        page_idx: 2,
        text: '',
        segment_type: 'figure',
        has_image: true,
        image_id: 'seg:paper-1:fig-2'
      },
      () => 1,
      8000
    );
    expect(readOut.modelOutput.evidence).toMatchObject({
      segment_type: 'figure',
      has_image: true,
      image_id: 'seg:paper-1:fig-2',
      marker: '[S1]'
    });
    expect(readOut.sources[0].quote).toBe('图 · 第 3 页');

    const searchOut = formatSearchSegmentsOutput(
      {
        query: 'Figure 2',
        mode: 'hybrid',
        index_generation: 1,
        total_hit_count: 1,
        warnings: [],
        entries: [
          {
            entry_id: 'paper-1',
            entry_title: 'Vision Paper',
            hit_count: 1,
            max_score: 0.9,
            hits: [
              {
                entry_id: 'paper-1',
                entry_title: 'Vision Paper',
                title: 'Figure 2',
                snippet: 'Figure 2: Architecture',
                score: 0.9,
                matched_terms: ['Figure'],
                source: {
                  kind: 'segment',
                  label: 'Figure',
                  field_name: null,
                  tag_id: null,
                  note_id: null,
                  segment_uid: 'fig-2',
                  page_idx: 2,
                  segment_type: 'figure'
                },
                target: {
                  kind: 'segment',
                  entry_id: 'paper-1',
                  segment_uid: 'fig-2',
                  page_idx: 2
                }
              }
            ]
          }
        ]
      },
      () => 2
    );
    expect(searchOut.modelOutput.evidence[0]).toMatchObject({
      segment_type: 'figure',
      marker: '[S2]'
    });
    expect(searchOut.modelOutput.evidence[0]).not.toHaveProperty('image_id');
  });
});

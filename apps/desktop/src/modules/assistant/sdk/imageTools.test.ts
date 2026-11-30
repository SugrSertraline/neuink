import { describe, expect, it, vi } from 'vitest';

import { AgentToolNotExecutedError } from '../agent-core/agent';
import { createDynamicImageRuntimeState } from './dynamicImageBlocks';
import { createImageReadTool } from './imageTools';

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
});

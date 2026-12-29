import { measuredInvoke as invoke } from '../lib/performanceLog';

import type { AssistantImageAttachment, AssistantImageSummaryStatus } from '../types/assistant';

export type AgentImagePreviewResponse = {
  imageId: string;
  base64Data: string;
  mimeType: string;
  width: number;
  height: number;
};

export type AgentImageOriginalResponse = {
  imageId: string;
  base64Data: string;
  mimeType: string;
  width: number;
  height: number;
  byteSize: number;
};

export type AgentImageSourceMeta = {
  entryId: string;
  entryTitle: string;
  segmentUid: string;
  pageIdx: number;
  quote: string;
};

export type AgentImageViewResponse = {
  imageId: string;
  mode: 'full' | 'region';
  region?: [number, number, number, number];
  base64Data: string;
  mimeType: string;
  sourceWidth: number;
  sourceHeight: number;
  outputWidth: number;
  outputHeight: number;
  byteSize: number;
  source?: AgentImageSourceMeta | null;
};

export async function ingestAgentImageBytes(request: {
  root: string;
  conversationId: string;
  base64Data: string;
  fileName?: string | null;
}): Promise<AssistantImageAttachment> {
  return invoke<AssistantImageAttachment>('ingest_agent_image_bytes', {
    request: {
      root: request.root,
      conversationId: request.conversationId,
      base64Data: request.base64Data,
      fileName: request.fileName ?? null
    }
  });
}

export async function ingestAgentImagePath(request: {
  root: string;
  conversationId: string;
  sourcePath: string;
}): Promise<AssistantImageAttachment> {
  return invoke<AssistantImageAttachment>('ingest_agent_image_path', {
    request: {
      root: request.root,
      conversationId: request.conversationId,
      sourcePath: request.sourcePath
    }
  });
}

export async function readAgentImagePreview(request: {
  root: string;
  conversationId: string;
  imageId: string;
}): Promise<AgentImagePreviewResponse> {
  return invoke<AgentImagePreviewResponse>('read_agent_image_preview', {
    request: {
      root: request.root,
      conversationId: request.conversationId,
      imageId: request.imageId
    }
  });
}

export async function readAgentImageOriginal(request: {
  root: string;
  conversationId: string;
  imageId: string;
}): Promise<AgentImageOriginalResponse> {
  return invoke<AgentImageOriginalResponse>('read_agent_image_original', {
    request: {
      root: request.root,
      conversationId: request.conversationId,
      imageId: request.imageId
    }
  });
}

export async function readAgentImageView(request: {
  root: string;
  conversationId?: string | null;
  imageId: string;
  region?: [number, number, number, number];
}): Promise<AgentImageViewResponse> {
  return invoke<AgentImageViewResponse>('read_agent_image_view', {
    request: {
      root: request.root,
      conversationId: request.conversationId ?? null,
      imageId: request.imageId,
      region: request.region ?? null
    }
  });
}

export async function updateAgentImageSummary(request: {
  root: string;
  imageId: string;
  status: AssistantImageSummaryStatus;
  text?: string | null;
  model?: string | null;
  error?: string | null;
}): Promise<AssistantImageAttachment> {
  return invoke<AssistantImageAttachment>('update_agent_image_summary', {
    request: {
      root: request.root,
      imageId: request.imageId,
      status: request.status,
      text: request.text ?? null,
      model: request.model ?? null,
      error: request.error ?? null
    }
  });
}

export async function getAgentImagesMeta(request: {
  root: string;
  conversationId: string;
}): Promise<AssistantImageAttachment[]> {
  return invoke<AssistantImageAttachment[]>('get_agent_images_meta', {
    request: {
      root: request.root,
      conversationId: request.conversationId
    }
  });
}

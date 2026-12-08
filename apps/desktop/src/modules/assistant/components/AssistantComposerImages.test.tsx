// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { AssistantComposerEditor } from './AssistantComposerEditor';
import { ChatMessage } from './ChatMessage';
import type { PendingComposerImage } from './useAssistantComposerImages';

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string) => `asset://localhost/${encodeURIComponent(path)}`
}));

afterEach(() => {
  cleanup();
});

describe('Assistant image composer & message UI', () => {
  it('renders icon-only paperclip button right next to 选择元素 and displays pending image strip without blocking submit', () => {
    const onPickImages = vi.fn();
    const onRemoveImage = vi.fn();
    const onPreviewImage = vi.fn();
    const pendingImages: PendingComposerImage[] = [
      {
        id: 'p1',
        fileName: 'chart.png',
        previewUrl: 'blob:mock-1',
        revokeOnCleanup: false,
        sizeBytes: 2048,
        source: { kind: 'path', path: 'D:/chart.png' }
      }
    ];

    render(
      <TooltipProvider>
        <AssistantComposerEditor
          composerDraft={null}
          disabled={false}
          draftQuestion={null}
          entries={[]}
          tags={[]}
          resetKey={0}
          pendingImages={pendingImages}
          showImageButton
          onChange={vi.fn()}
          onDraftQuestionConsumed={vi.fn()}
          onSubmit={vi.fn()}
          onPickImages={onPickImages}
          onRemoveImage={onRemoveImage}
          onPreviewImage={onPreviewImage}
        />
      </TooltipProvider>
    );

    const pickerBtn = screen.getByRole('button', { name: '选择元素' });
    const paperclipBtn = screen.getByRole('button', { name: '添加图片' });
    // Paperclip button has no visible text label and sits directly after 选择元素.
    expect(paperclipBtn.textContent?.trim()).toBe('');
    expect(pickerBtn.nextElementSibling).toBe(paperclipBtn);

    fireEvent.click(paperclipBtn);
    expect(onPickImages).toHaveBeenCalledTimes(1);

    expect(screen.getByText('1/10')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '预览图片 chart.png' }));
    expect(onPreviewImage).toHaveBeenCalledWith(
      expect.objectContaining({ src: 'blob:mock-1', title: 'chart.png' })
    );

    fireEvent.click(screen.getByRole('button', { name: '移除图片 chart.png' }));
    expect(onRemoveImage).toHaveBeenCalledWith('p1');
  });

  it('renders user message image thumbnails and opens preview dialog on click', () => {
    render(
      <ChatMessage
        message={{
          message_id: 'm1',
          role: 'user',
          content: '',
          source_links: [],
          created_at: '2026-11-26T00:00:00Z',
          parts: [
            {
              type: 'images',
              images: [
                {
                  imageId: 'img_abc123',
                  originalHash: 'abc123',
                  imageUrl: 'neuink-image://img_abc123',
                  previewAbsPath: 'D:/ws/conversations/.image-store/previews/abc123.jpg',
                  fileName: 'fig2.png',
                  width: 1200,
                  height: 800,
                  previewWidth: 512,
                  previewHeight: 341,
                  sizeBytes: 4096
                }
              ]
            }
          ]
        }}
        streaming={false}
        onOpenSource={vi.fn()}
      />
    );

    const thumbBtn = screen.getByRole('listitem', { name: '查看大图 fig2.png' });
    fireEvent.click(thumbBtn);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('1200 × 800')).toBeTruthy();
  });
});

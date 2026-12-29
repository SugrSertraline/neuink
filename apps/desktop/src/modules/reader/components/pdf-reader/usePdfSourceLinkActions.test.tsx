// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ToastContext } from '@/shared/hooks/useToast';
import { parseSourceLinkClipboardPayload } from '@/shared/lib/sourceLinkClipboard';
import type { SourceSegment } from '@/shared/types/domain';
import { ReadingSessionContext, type ReadingNoteBinding } from '../../parallel-reading/ReadingSessionContext';
import { usePdfSourceLinkActions } from './usePdfSourceLinkActions';

const segment: SourceSegment = {
  uid: 'segment-1', segment_type: 'paragraph', page_idx: 1, bbox: null, text: 'Original', markdown: null
};

function setup(note?: ReadingNoteBinding) {
  const notify = vi.fn();
  const create = vi.fn().mockResolvedValue({ link_id: 'link-1' });
  const queue = vi.fn();
  const { result } = renderHook(() => usePdfSourceLinkActions({
    activeTarget: { entryId: 'other', entryTitle: 'Other', noteId: 'n1', noteTitle: 'Notes' },
    entryId: 'paper',
    entryTitle: 'Paper',
    onCreateMarkdownSourceLink: create,
    onQueuePendingSourceLinkInsertion: queue
  }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <ToastContext.Provider value={{ notify, dismiss: vi.fn() }}>
        <ReadingSessionContext.Provider value={note ? { active: true, onReady: vi.fn(), note } : null}>
          {children}
        </ReadingSessionContext.Provider>
      </ToastContext.Provider>
    )
  });
  return { actions: result.current, create, queue, notify };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PDF source links', () => {
  it('inserts once into the paired note during a burst, and permits retry after failure', async () => {
    const { actions, create, queue, notify } = setup();
    create.mockRejectedValueOnce(new Error('write failed'));
    await Promise.all(Array.from({ length: 20 }, () => actions.createFromSegment(segment)));
    expect(create).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'danger' }));
    expect(queue).not.toHaveBeenCalled();
    await actions.createFromSegment(segment);
    expect(create).toHaveBeenCalledWith('other', 'n1', 'paper', 'segment-1');
    expect(queue).toHaveBeenCalledExactlyOnceWith('other', 'n1', { link_id: 'link-1' });
  });

  it('routes parallel reading to its own note', async () => {
    const onAddSource = vi.fn().mockResolvedValue(undefined);
    const { actions, create, queue } = setup({ title: 'Reading', onAddSource });
    await actions.createFromSegment(segment);
    expect(onAddSource).toHaveBeenCalledExactlyOnceWith('paper', 'segment-1');
    expect(create).not.toHaveBeenCalled();
    expect(queue).not.toHaveBeenCalled();
  });

  it('copies a pasteable marker and reports unavailable clipboard access', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const { actions, notify } = setup();
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await actions.copy(segment);
    expect(parseSourceLinkClipboardPayload(writeText.mock.calls[0][0])).toEqual({
      sourceEntryId: 'paper', segmentUid: 'segment-1'
    });
    vi.stubGlobal('navigator', {});
    await actions.copy(segment);
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'danger' }));
  });
});

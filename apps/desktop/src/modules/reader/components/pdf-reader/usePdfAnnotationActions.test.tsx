// @vitest-environment jsdom

import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ToastInput } from '@/shared/hooks/useToast';
import type { Annotation, AnnotationId } from '@/shared/types/domain';

import { usePdfAnnotationActions } from './usePdfAnnotationActions';

const toastMocks = vi.hoisted(() => ({
  dismiss: vi.fn(),
  notify: vi.fn((_toast: unknown) => 'toast-1')
}));

vi.mock('@/shared/hooks/useToast', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/shared/hooks/useToast')>();
  return {
    ...original,
    useToast: () => toastMocks
  };
});

describe('usePdfAnnotationActions', () => {
  beforeEach(() => {
    toastMocks.dismiss.mockClear();
    toastMocks.notify.mockClear();
  });

  it('cancels a pending deletion when its notification is dismissed', () => {
    const annotationId = 'annotation-1' as AnnotationId;
    const { result } = renderActions();

    act(() => result.current.scheduleDelete(annotationId));
    const notification = toastMocks.notify.mock.calls[0]?.[0] as ToastInput;
    act(() => notification.onDismiss?.());
    act(() => result.current.scheduleDelete(annotationId));

    expect(toastMocks.notify).toHaveBeenCalledTimes(2);
  });

  it('hides only the targeted item, ignores duplicates and restores it on dismissal or error', async () => {
    const remove = vi.fn().mockRejectedValue(new Error('写入失败'));
    const { result } = renderActions(remove);
    const [first, other] = result.current.annotations;
    act(() => {
      result.current.scheduleDelete(first.annotation_id);
      result.current.scheduleDelete(first.annotation_id);
    });
    expect(result.current.annotations).toEqual([other]);
    expect(toastMocks.notify).toHaveBeenCalledTimes(1);
    const notification = toastMocks.notify.mock.calls[0][0] as ToastInput;
    act(() => { notification.onDismiss?.(); notification.onExpire?.(); });
    expect(result.current.annotations).toEqual([first, other]);
    expect(remove).not.toHaveBeenCalled();
    act(() => result.current.scheduleDelete(first.annotation_id));
    await act(async () => (toastMocks.notify.mock.calls[1][0] as ToastInput).onExpire?.());
    expect(result.current.annotations).toEqual([first, other]);
    expect(toastMocks.notify).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'danger', description: '写入失败' }));
  });

  it('serializes rapid deletions so snapshots arrive in order', async () => {
    let finish!: () => void;
    const remove = vi.fn().mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; })).mockResolvedValue([]);
    const { result } = renderActions(remove);
    act(() => result.current.annotations.forEach(item => result.current.scheduleDelete(item.annotation_id)));
    expect(result.current.annotations).toHaveLength(0);
    await act(async () => toastMocks.notify.mock.calls.forEach(([toast]) => (toast as ToastInput).onExpire?.()));
    expect(remove).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(remove.mock.calls.map(call => call[1])).toEqual(['annotation-1', 'annotation-2']);
  });

  it('deletes the annotation when the notification expires', async () => {
    const annotationId = 'annotation-1' as AnnotationId;
    const onDeleteAnnotation = vi.fn().mockResolvedValue([]);
    const { result } = renderActions(onDeleteAnnotation);

    act(() => result.current.setFocusId(annotationId));
    act(() => result.current.scheduleDelete(annotationId));
    const notification = toastMocks.notify.mock.calls[0]?.[0] as ToastInput;
    act(() => notification.onExpire?.());

    await waitFor(() => {
      expect(onDeleteAnnotation).toHaveBeenCalledWith('entry-1', annotationId);
      expect(result.current.focusId).toBeNull();
    });
  });
});

function renderActions(onDeleteAnnotation = vi.fn().mockResolvedValue([])) {
  return renderHook(() =>
    usePdfAnnotationActions({
      annotations: ['annotation-1', 'annotation-2'].map(annotation_id => ({ annotation_id, content: 'test' } as Annotation)),
      entryId: 'entry-1',
      onDeleteAnnotation,
      onSaveAnnotation: vi.fn().mockResolvedValue([]),
      setAnnotations: vi.fn()
    })
  );
}

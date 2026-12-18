// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { SourceSegment } from '@/shared/types/domain';
import { useRecordMemory } from './useRecordMemory';

const source: SourceSegment = { uid: 'a', text: 'Document text', markdown: null,
  segment_type: 'paragraph', page_idx: 0, bbox: [100, 100, 850, 200] };
const findSegment = (uid: string) => [source, { ...source, uid: 'b' }].find(item => item.uid === uid);
const mount = (options: Partial<Parameters<typeof useRecordMemory>[0]> = {}) =>
  renderHook(props => useRecordMemory(props), { initialProps: {
    workspaceRoot: 'C:/one', entryId: 'entry', documentId: 'hash', surface: 'pdf' as const, findSegment, ready: true, allowRestore: true,
    openUid: null, side: null, restore: vi.fn(), ...options,
  } as Parameters<typeof useRecordMemory>[0] });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear(); });

it('remembers the open card, separate tabs and sides, and never stores document content', () => {
  const first = mount({ openUid: 'a', side: 'right' });
  act(() => first.result.current.changeView('translation'));
  first.unmount();
  const next = mount({ openUid: 'b', side: 'left' });
  expect(next.result.current.preference('b').view).toBe('translation');
  act(() => next.result.current.changeView('annotations'));
  next.unmount();
  const restore = vi.fn();
  const reader = mount({ restore });
  expect(restore).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ uid: 'b' }), 'left');
  expect(reader.result.current.preference('a')).toEqual({ view: 'translation', side: 'right' });
  expect(reader.result.current.preference('b')).toEqual({ view: 'annotations', side: 'left' });
  expect(JSON.stringify(localStorage)).not.toContain(source.text);
});

it('waits for regions and never reopens an explicitly closed card, while keeping its tab', () => {
  const restore = vi.fn();
  const defaults = { workspaceRoot: 'C:/one', entryId: 'entry', documentId: 'hash', surface: 'pdf' as const, findSegment,
    ready: true, allowRestore: true, restore, openUid: null, side: null };
  const reader = mount({ ...defaults, openUid: 'a' });
  act(() => reader.result.current.changeView('original'));
  reader.unmount();
  const resumed = mount({ ...defaults, ready: false, findSegment: () => null });
  expect(restore).not.toHaveBeenCalled();
  resumed.rerender(defaults);
  expect(restore).toHaveBeenCalledExactlyOnceWith(source, null);
  resumed.rerender({ ...defaults, openUid: 'a' });
  resumed.rerender(defaults);
  resumed.unmount();
  const closed = mount({ restore });
  expect(restore).toHaveBeenCalledOnce();
  expect(closed.result.current.preference('a').view).toBe('original');
});

it('respects explicit navigation, missing segments and separate document and workspace scopes', () => {
  mount({ openUid: 'a' }).unmount();
  const restore = vi.fn();
  for (const options of [{ allowRestore: false }, { findSegment: () => null }, { documentId: 'other' },
    { entryId: 'other' }, { workspaceRoot: 'C:/two' }]) mount({ ...options, restore }).unmount();
  expect(restore).not.toHaveBeenCalled();
});

it('shares open cards, tab and side live, protecting unsaved edits before closing in another view', () => {
  vi.useFakeTimers();
  const canClose = vi.fn().mockReturnValue(false);
  const onSharedClose = vi.fn();
  const pdf = mount({ openUid: 'a', canClose, onSharedClose, side: 'right' });
  const reflow = mount({ surface: 'reflow', openUid: 'b' });
  expect(pdf.result.current.panelUids).toEqual(['a', 'b']);
  act(() => reflow.result.current.changeOtherView('a', 'translation'));
  act(() => pdf.result.current.moveOther('a', 'left'));
  expect(reflow.result.current.preference('a')).toEqual({ view: 'translation', side: 'left' });
  expect(pdf.result.current.preference('a').view).toBe('translation');
  act(() => reflow.result.current.closeOther('a'));
  expect(onSharedClose).not.toHaveBeenCalled();
  canClose.mockReturnValue(true);
  act(() => reflow.result.current.closeOther('a'));
  expect(onSharedClose).toHaveBeenCalledOnce();
  act(() => vi.advanceTimersByTime(110));
  expect(pdf.result.current.panelUids).toEqual(['b']);
  pdf.unmount();
  reflow.unmount();
  const restore = vi.fn();
  mount({ restore });
  expect(restore).toHaveBeenCalledWith(expect.objectContaining({ uid: 'b' }), null);
});

it('merges older reader stacks once, without resurrecting closed panels', () => {
  const identity = JSON.stringify([null, 'entry', 'hash']);
  localStorage.setItem('neuink.reflow.records.v1:' + identity + ':open', '["b","a"]');
  localStorage.setItem('neuink.pdf.records.v1:' + identity + ':open', '["a"]');
  const reflow = mount({ workspaceRoot: null, surface: 'reflow' });
  expect(reflow.result.current.panelUids).toEqual(['b', 'a']);
  act(() => reflow.result.current.closeOther('a'));
  act(() => reflow.result.current.closeOther('b'));
  reflow.unmount();
  expect(mount({ workspaceRoot: null }).result.current.panelUids).toEqual([]);
});

it('retains in-session choices if reading or writing local storage fails', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockReturnValue('{invalid');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
  const reader = mount({ openUid: 'b' });
  act(() => reader.result.current.changeView('note'));
  expect(reader.result.current.preference('b').view).toBe('note');
});

it('keeps both sides open, closes one independently and restores remaining panels', () => {
  const props = { workspaceRoot: null, entryId: 'multi', documentId: 'hash', surface: 'pdf' as const, findSegment,
    ready: true, allowRestore: true, restore: vi.fn(), side: 'left' as const };
  const reader = mount({ ...props, openUid: 'a' });
  reader.rerender({ ...props, openUid: 'b', side: 'right' });
  expect(reader.result.current.panels.map(card => card.segment.uid)).toEqual(['a', 'b']);
  act(() => reader.result.current.changeOtherView('a', 'translation'));
  act(() => reader.result.current.closeOther('a'));
  expect(reader.result.current.panels.find(card => card.segment.uid === 'a')?.closing).toBe(true);
  expect(reader.result.current.panels.find(card => card.active)?.segment.uid).toBe('b');
  reader.unmount();
  const next = mount(props);
  expect(next.result.current.panels.map(card => card.segment.uid)).toEqual(['b']);
  expect(next.result.current.preference('a')).toEqual({ side: 'left', view: 'translation' });
});

it('keeps the exit slot stable and cancels a removal when reopened', () => {
  vi.useFakeTimers();
  const props = { workspaceRoot: null, entryId: 'rapid', documentId: 'hash', surface: 'pdf' as const, findSegment,
    ready: true, allowRestore: true, restore: vi.fn(), side: null };
  const reader = mount({ ...props, openUid: 'a' });
  reader.rerender({ ...props, openUid: 'b' });
  act(() => reader.result.current.closeOther('a'));
  expect(reader.result.current.panels.map(item => item.segment.uid)).toEqual(['a', 'b']);
  act(() => vi.advanceTimersByTime(50));
  reader.rerender({ ...props, openUid: 'a' });
  act(() => vi.advanceTimersByTime(120));
  expect(reader.result.current.panels.map(item => item.closing)).toEqual([false, false]);
  act(() => reader.result.current.closeOther('b'));
  act(() => vi.advanceTimersByTime(110));
  expect(reader.result.current.panels.map(item => item.segment.uid)).toEqual(['a']);
});

it('defers writes during rapid tab changes and flushes the last view on pagehide', () => {
  vi.useFakeTimers();
  const writes = vi.spyOn(Storage.prototype, 'setItem');
  const reader = mount({ openUid: 'a' });
  act(() => reader.result.current.changeView('original'));
  act(() => reader.result.current.changeView('translation'));
  expect(writes).not.toHaveBeenCalled();
  window.dispatchEvent(new Event('pagehide'));
  expect(writes).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(localStorage)).toContain('translation');
  act(() => vi.advanceTimersByTime(300));
  expect(writes).toHaveBeenCalledTimes(2);
});

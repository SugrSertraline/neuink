/** @vitest-environment jsdom */
import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SourceSegment } from '@/shared/types/domain';
import type { TranslatedSegment } from '@/shared/ipc/workspaceApi';
import { useReflowControls } from './useReflowControls';

const navigate = vi.hoisted(() => vi.fn());
vi.mock('../navigation/ReadingNavigation', () => ({ useReadingNavigation: () => ({ navigate }) }));

const a: SourceSegment = { uid: 'a', page_idx: 0, segment_type: 'paragraph', text: 'First result', markdown: null, bbox: null };
const segments = [a, { ...a, uid: 'b', page_idx: 2, text: 'Another paragraph' }];
const translations = new Map<string, TranslatedSegment>([['b', {
  segment_uid: 'b', page_idx: 2, segment_type: 'paragraph', translated_text: 'Second result', status: 'translated',
  source_hash: 'test', source_text: 'Another paragraph', updated_at: '', error: null,
}]]);
function Reader({ id, hidden = false }: { id: string; hidden?: boolean }) {
  const controls = useReflowControls(id, null, 'pdf', translations, false);
  const { setContent } = controls;
  useEffect(() => {
    const visible = hidden ? segments.slice(1) : segments;
    setContent(visible);
  }, [setContent, hidden]);
  return <>
    {controls.pageControls}{controls.search}{controls.zoomControls}
    <div data-testid="surface" ref={controls.setViewport}><textarea /></div>
  </>;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.clearAllMocks(); localStorage.clear(); });

it('skips hidden pages and searches source and translations without stealing focus', () => {
  render(<Reader id="a" />);
  fireEvent.click(screen.getByLabelText('下一页'));
  expect(navigate).toHaveBeenCalledWith({ pageIdx: 2, focus: false }, { localOnly: true });
  const search = screen.getByLabelText('在重排正文中查找');
  search.focus();
  fireEvent.change(search, { target: { value: 'result' } });
  expect(screen.getByText('1/2')).toBeTruthy();
  act(() => vi.advanceTimersByTime(150));
  expect(navigate).toHaveBeenLastCalledWith({ segmentUid: 'a', pageIdx: 0, focus: false }, { localOnly: true });
  fireEvent.keyDown(search, { key: 'Enter', shiftKey: true });
  act(() => vi.advanceTimersByTime(150));
  expect(navigate).toHaveBeenLastCalledWith({ segmentUid: 'b', pageIdx: 2, focus: false }, { localOnly: true });
  expect(document.activeElement).toBe(search);
  fireEvent.change(search, { target: { value: 'missing' } });
  expect(screen.getByText('无匹配')).toBeTruthy();
  fireEvent.keyDown(search, { key: 'Escape' });
  expect((search as HTMLInputElement).value).toBe('');
});

it('keeps narrow-pane search accessible and retains the query when reopening it', () => {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(320);
  render(<Reader id="narrow" />);
  const trigger = screen.getByLabelText('查找 重排正文 文字');
  fireEvent.click(trigger);
  const input = screen.getByLabelText('在重排正文中查找');
  fireEvent.change(input, { target: { value: 'result' } });
  fireEvent.click(trigger);
  fireEvent.click(trigger);
  expect((screen.getByLabelText('在重排正文中查找') as HTMLInputElement).value).toBe('result');
  expect(screen.getByText('1/2')).toBeTruthy();
});

it('keeps width when content changes and remembers full width across documents', () => {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1380);
  const view = render(<Reader id="a" />);
  const percent = () => screen.getByLabelText('恢复 100%').textContent;
  const wheel = (deltaY: number) => {
    fireEvent.wheel(screen.getByTestId('surface'), { ctrlKey: true, deltaY });
    act(() => vi.advanceTimersByTime(35));
  };
  wheel(-300);
  expect(percent()).toBe('115%');
  expect(screen.getByLabelText('放大').hasAttribute('disabled')).toBe(false);
  wheel(-300);
  expect(percent()).toBe('133%');
  fireEvent.click(screen.getByLabelText('铺满宽度'));
  expect(percent()).toBe('155%');
  expect(screen.getByLabelText('放大').hasAttribute('disabled')).toBe(true);
  view.rerender(<Reader id="a" hidden />);
  expect(screen.queryByLabelText('重置侧卡布局')).toBeNull();
  expect(percent()).toBe('155%');
  view.rerender(<Reader id="b" />);
  expect(percent()).toBe('100%');
  view.rerender(<Reader id="a" />);
  expect(screen.getByLabelText('铺满宽度').getAttribute('aria-pressed')).toBe('true');
  wheel(100);
  expect(percent()).toBe('150%');
  expect(screen.getByLabelText('铺满宽度').getAttribute('aria-pressed')).toBe('false');
  wheel(-200);
  expect(percent()).toBe('155%');
  fireEvent.click(screen.getByLabelText('恢复 100%'));
  view.rerender(<Reader id="a" />);
  expect(percent()).toBe('100%');
});

it('only claims reader zoom, preserves it per document and resets to 100%', () => {
  const view = render(<Reader id="a" />);
  const surface = screen.getByTestId('surface');
  const wheel = { deltaY: -100, ctrlKey: true, cancelable: true };
  expect(fireEvent.wheel(surface, { ...wheel, ctrlKey: false })).toBe(true);
  expect(fireEvent.wheel(surface, { ...wheel, shiftKey: true })).toBe(true);
  expect(fireEvent.wheel(surface.querySelector('textarea')!, wheel)).toBe(true);
  expect(fireEvent.wheel(surface, wheel)).toBe(false);
  act(() => vi.advanceTimersByTime(30));
  const percent = () => screen.getByLabelText('恢复 100%').textContent;
  expect(percent()).toBe('105%');
  view.rerender(<Reader id="b" />);
  expect(percent()).toBe('100%');
  fireEvent.click(screen.getByLabelText('放大'));
  expect(percent()).toBe('101%');
  view.rerender(<Reader id="a" />);
  expect(percent()).toBe('105%');
  fireEvent.click(screen.getByLabelText('恢复 100%'));
  expect(percent()).toBe('100%');
});

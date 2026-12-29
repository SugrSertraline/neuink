// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { SourceSegment } from '@/shared/types/domain';
import { ReaderPinnedSegments } from './ReaderPinnedSegments';
import { useReaderPins } from './ReaderPinsContext';
import { comparisonLabels } from './ReaderFigureGallery';
import { PdfVisualDetail } from '../pdf-reader/PdfVisualDetail';
import { renderPdfVisualDetail } from '../pdf-reader/renderPdfVisualDetail';

vi.mock('../pdf-reader/renderPdfVisualDetail', () => ({ renderPdfVisualDetail: vi.fn() }));
vi.mock('../reflow/pdfSourceSnapshot', () => ({ readCachedPdfSegmentSnapshot: async () => null }));
const a: SourceSegment = { uid: 'a', page_idx: 0, segment_type: 'figure', text: '', markdown: null, bbox: [10, 20, 100, 90] };
const b: SourceSegment = { ...a, uid: 'b', page_idx: 1 };
const figures = [a, b];
const pdf = {} as PDFDocumentProxy;
function Actions() {
  const pins = useReaderPins()!;
  const [open, setOpen] = useState(false);
  return <><button onClick={() => setOpen(true)}>放大查看</button>
    <button onClick={() => { pins.pin(a); pins.pin(b); }}>双固定</button>
    {open && <PdfVisualDetail entryId="paper" workspaceRoot="root" pdfDocument={pdf} segment={a}
      onClose={() => setOpen(false)} onRestoreFocus={() => {}} />}</>;
}
async function openViewer() {
  fireEvent.click(screen.getByText('放大查看'));
  const img = await screen.findByAltText('第 1 页 · 图片');
  Object.defineProperties(img, { naturalWidth: { value: 1200 }, naturalHeight: { value: 800 } });
  fireEvent.load(img);
  return img;
}
async function chooseSecond() {
  fireEvent.click(screen.getByText('选择配图'));
  fireEvent.click(await screen.findByText('第 2 页 · 图表'));
}
function Host({ reflow = false, locate = () => true, items = figures }: {
  reflow?: boolean; locate?: (item: SourceSegment) => boolean; items?: SourceSegment[];
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  return <ReaderPinnedSegments entryId="paper" workspaceRoot="root" figures={items} pdfDocument={pdf} scrollRef={scrollRef}
    reflow={reflow} onLocate={locate}><div ref={scrollRef}><Actions /></div></ReaderPinnedSegments>;
}
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal('PointerEvent', class extends MouseEvent { pointerId = 1; isPrimary = true; });
  Object.assign(HTMLElement.prototype, { scrollIntoView: vi.fn(), setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: vi.fn() });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 900, 500));
  vi.mocked(renderPdfVisualDetail).mockResolvedValue('data:image/png;base64,preview');
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
it('does not assign a misleading paper number across figures and tables', () => {
  const labels = comparisonLabels([a, b, { ...a, uid: 't', segment_type: 'table' }, { ...a, uid: 'f' }]);
  expect(labels.get('a')).toBe('第 1 页 · 图表（本页第 1 个）');
  expect(labels.get('t')).toBe('第 1 页 · 表格');
  expect(labels.get('b')).toBe('第 2 页 · 图表');
});
it('compares original PDF figures with linked zoom, guides, keyboard wipe and source navigation', async () => {
  const locate = vi.fn(() => true);
  render(<Host locate={locate} />);
  const image = await openViewer();
  const dialog = screen.getByRole('dialog');
  await chooseSecond();
  expect(screen.getByRole('dialog')).toBe(dialog);
  const second = await screen.findByAltText('图表 B');
  fireEvent.load(second);
  const previous = image.style.width;
  fireEvent.click(screen.getByLabelText('放大图片'));
  expect(image.style.width).not.toBe(previous);
  expect(image.style.width).toBe(second.style.width);
  fireEvent.click(screen.getByLabelText('十字辅助线'));
  const viewport = screen.getByLabelText('图表同步视口');
  fireEvent.pointerMove(viewport, { clientX: 675, clientY: 125 });
  const guides = viewport.querySelector<HTMLElement>('[data-image-guides]')!;
  expect(guides.children.length).toBe(2);
  expect(guides.style.getPropertyValue('--guide-x')).toBe('50%');
  fireEvent.keyDown(viewport, { key: 'f', ctrlKey: true });
  expect(guides.querySelector('[data-frozen-guide]')).toBeNull();
  fireEvent.keyDown(viewport, { key: 'f' });
  expect(guides.querySelectorAll('[data-frozen-guide]')).toHaveLength(2);
  fireEvent.pointerMove(viewport, { clientX: 45, clientY: 150 });
  expect(guides.style.getPropertyValue('--guide-x')).toBe('10%');
  expect(guides.querySelector<HTMLElement>('[data-frozen-guide]')!.style.left).toBe('50%');
  fireEvent.click(screen.getByText('叠加'));
  expect(guides.querySelector('[data-frozen-guide]')).toBeNull();
  const slider = screen.getByRole('slider');
  fireEvent.keyDown(slider, { key: 'ArrowRight', shiftKey: true });
  expect(slider.getAttribute('aria-valuenow')).toBe('60');
  fireEvent.pointerDown(slider, { button: 0, clientX: 225 });
  expect(slider.getAttribute('aria-valuenow')).toBe('25');
  fireEvent.click(screen.getByLabelText('定位图表 B'));
  expect(locate).toHaveBeenCalledWith(b);
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('leaves the shared shade visible and clickable outside the fitted bitmaps in both comparison modes', async () => {
  render(<Host reflow />);
  const original = await openViewer();
  await chooseSecond();
  const second = await screen.findByAltText('图表 B');
  Object.defineProperties(second, { naturalWidth: { value: 400 }, naturalHeight: { value: 800 } });
  fireEvent.load(second);
  const viewport = screen.getByLabelText('图表同步视口');
  expect(viewport.className).not.toMatch(/bg-border/);
  expect(second.style.width).toBe('250px');
  for (const img of [original, second]) {
    expect(img.parentElement?.className).not.toMatch(/bg-background/);
    expect(img.parentElement?.className).toContain('pointer-events-none');
  }
  fireEvent.click(screen.getByText('叠加'));
  expect(original.parentElement?.style.clipPath).toContain('50%');
  expect(second.parentElement?.style.clipPath).toContain('50%');
  fireEvent.click(screen.getByText('并排'));
  fireEvent.pointerDown(viewport, { button: 0 });
  fireEvent.click(viewport);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('moves a pin across another without opening a comparison dialog', async () => {
  render(<Host />);
  fireEvent.click(screen.getByText('双固定'));
  const handle = screen.getAllByRole('button', { name: /移动固钉/ })[0];
  fireEvent.pointerDown(handle, { button: 0, clientX: 50, clientY: 70 });
  fireEvent.pointerMove(handle, { clientX: 120, clientY: 160 });
  fireEvent.pointerUp(handle, { clientX: 120, clientY: 160 });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByLabelText('图表比较')).toBeNull();
  await waitFor(() => expect(screen.getAllByRole('button', { name: /移动固钉/ })).toHaveLength(2));
});
it('can retry a bad source without losing the other image', async () => {
  render(<Host />);
  const original = await openViewer();
  vi.mocked(renderPdfVisualDetail).mockRejectedValueOnce(new Error('offline'));
  await chooseSecond();
  fireEvent.click(await screen.findByText('重新加载'));
  await screen.findByAltText('图表 B');
  expect(renderPdfVisualDetail).toHaveBeenCalledTimes(3);
  expect(screen.getByAltText('第 1 页 · 图片')).toBe(original);
  fireEvent.click(screen.getByText('单图'));
  expect(screen.queryByAltText('图表 B')).toBeNull();
  expect(screen.getByAltText('第 1 页 · 图片')).toBe(original);
});
it('allows guides in single view and hides the picker when there is only one unique source', async () => {
  render(<Host items={[a, a]} />);
  await openViewer();
  expect(screen.queryByText('选择配图')).toBeNull();
  fireEvent.click(screen.getByLabelText('十字辅助线'));
  const viewport = screen.getByLabelText('图片详情内容');
  fireEvent.keyDown(viewport, { key: 'f' });
  expect(viewport.querySelector('[data-frozen-guide]')).toBeTruthy();
  fireEvent.click(screen.getByText('清除参考线'));
  expect(viewport.querySelector('[data-frozen-guide]')).toBeNull();
});
it('does not load full-size images before the user chooses a companion in reflow', async () => {
  render(<Host reflow />);
  await openViewer();
  fireEvent.click(screen.getByText('选择配图'));
  await screen.findByText('第 2 页 · 图表');
  expect(renderPdfVisualDetail).toHaveBeenCalledTimes(1);
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { SourceSegment } from '@/shared/types/domain';
import { VisualTextDialog } from './VisualTextDialog';
import { pdfVisualText, visualTableText } from './visualText';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const figure: SourceSegment = { uid: 'fig', page_idx: 2, bbox: [100, 100, 900, 500],
  segment_type: 'figure', text: 'images/test.png', markdown: '![Figure 1](images/test.png)' };

function makePdf(items: unknown[]) {
  return { getPage: vi.fn().mockResolvedValue({
    getViewport: () => ({ width: 1000, height: 1000, convertToViewportPoint: (x: number, y: number) => [x, 1000 - y] }),
    getTextContent: vi.fn().mockResolvedValue({ items }),
  }) } as unknown as PDFDocumentProxy;
}

it('reads only text inside the PDF crop and groups positioned runs by row', async () => {
  const run = (str: string, x: number, y: number) => ({ str, transform: [10, 0, 0, 10, x, y], width: 20, height: 10 });
  const pdf = makePdf([run('caption', 125, 400), run('23', 750, 650), run('A', 130, 651),
    run('title', 120, 830), run('side note', 920, 710), { type: 'endMarkedContent' }]);
  expect(await pdfVisualText(pdf, figure)).toBe('title\nA\t23');
  expect(pdf.getPage).toHaveBeenCalledWith(3);
});

it('copies the full parsed table including non-numerical cells, not HTML or the asset path', async () => {
  const segment = { ...figure, segment_type: 'table' as const, text:
    '<table><tr><th>模型</th><th>准确率</th><th>备注</th></tr><tr><td>A</td><td>—</td><td>无数据</td></tr></table>' };
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const requestPdf = vi.fn();
  render(<VisualTextDialog segment={segment} pdf={null} requestPdf={requestPdf} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '复制全部' }));
  expect(await screen.findByText('已复制全部文字')).toBeTruthy();
  expect(writeText).toHaveBeenCalledWith('模型\t准确率\t备注\nA\t—\t无数据');
  expect(requestPdf).not.toHaveBeenCalled();
});

it('handles image-only pages and does not copy captions or file names as image text', async () => {
  expect(visualTableText(figure)).toBe('');
  render(<VisualTextDialog segment={figure} pdf={makePdf([])} onClose={vi.fn()} />);
  expect(await screen.findByText(/没有找到可提取的文字/)).toBeTruthy();
  expect(screen.queryByText('复制全部')).toBeNull();
});

it('waits for a lazy PDF and keeps text selectable if the clipboard is denied', async () => {
  const requestPdf = vi.fn();
  const props = { segment: figure, onClose: vi.fn(), requestPdf };
  const view = render(<VisualTextDialog {...props} pdf={null} />);
  expect(requestPdf).toHaveBeenCalledOnce();
  expect(screen.getByText(/正在读取/)).toBeTruthy();
  const pdf = makePdf([{ str: 'Axis label', transform: [12, 0, 0, 12, 130, 700], width: 80, height: 12 }]);
  view.rerender(<VisualTextDialog {...props} pdf={pdf} />);
  const text = await screen.findByRole('textbox') as HTMLTextAreaElement;
  expect(text.value).toBe('Axis label');
  expect(text.readOnly).toBe(true);
  fireEvent.click(screen.getByText('复制全部'));
  expect(await screen.findByText(/复制失败/)).toBeTruthy();
});

it('retries a failed PDF text layer read in the same dialog', async () => {
  const pdf = makePdf([{ str: 'Precision', transform: [12, 0, 0, 12, 145, 720], width: 80, height: 12 }]);
  vi.mocked(pdf.getPage).mockRejectedValueOnce(new Error('PDF busy'));
  render(<VisualTextDialog segment={figure} pdf={pdf} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: '重试' }));
  expect((await screen.findByRole('textbox') as HTMLTextAreaElement).value).toBe('Precision');
  expect(pdf.getPage).toHaveBeenCalledTimes(2);
});

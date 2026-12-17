import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { SourceSegment } from '@/shared/types/domain';
import { sourceTableRows } from '../experiment/experimentRows';
import { normalizeBbox } from './readerUtils';

export function visualTableText(segment: SourceSegment) {
  if (segment.segment_type !== 'table' && segment.raw_type !== 'table' && segment.raw_type !== 'chart') return '';
  const grid = sourceTableRows(segment.markdown ?? '') ?? sourceTableRows(segment.text);
  if (!grid) return '';
  // Include every column, including notes and missing values.
  const text = [grid.headers, ...grid.rows].map(row =>
    row.map(cell => cell.replace(/\s+/g, ' ').trim().replace(/^\*\*(.+)\*\*$/, '$1')).join('\t')
  ).join('\n');
  return text.trim() ? text : '';
}

type Fragment = { x: number; y: number; width: number; height: number; text: string };

function groupFragments(fragments: Fragment[]) {
  const lines: Fragment[][] = [];
  for (const fragment of fragments.sort((a, b) => a.y - b.y)) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(fragment.y - line[0].y) <= Math.min(fragment.height, line[0].height) * 0.45) {
      line.push(fragment);
    } else lines.push([fragment]);
  }
  return lines.map(line => line.sort((a, b) => a.x - b.x).map((item, index) => {
    if (!index) return item.text;
    const prev = line[index - 1];
    const gap = item.x - prev.x - prev.width;
    const space = gap > item.height ? '\t' : gap > item.height * 0.12 ? ' ' : '';
    return space + item.text;
  }).join('')).join('\n');
}

/** Use the real PDF text layer, clipped to the same normalized region as the image. */
export async function pdfVisualText(pdf: PDFDocumentProxy, segment: SourceSegment) {
  const bounds = normalizeBbox(segment.bbox);
  if (!bounds) return '';
  const page = await pdf.getPage(segment.page_idx + 1);
  const viewport = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  const fragments: Fragment[] = [];
  for (const item of items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const [a, b, , , x, y] = item.transform;
    const length = Math.hypot(a, b);
    if (!length) continue;
    const dx = a / length, dy = b / length;
    const width = Math.abs(item.width), height = Math.abs(item.height) || length;
    // Measure the run's centre in page space, including page rotation and crop offsets.
    const [cx, cy] = viewport.convertToViewportPoint(x + dx * width / 2 - dy * height * 0.4,
      y + dy * width / 2 + dx * height * 0.4);
    const sx = cx / viewport.width * 1000, sy = cy / viewport.height * 1000;
    if (sx < bounds[0] || sx > bounds[2] || sy < bounds[1] || sy > bounds[3]) continue;
    const [start] = viewport.convertToViewportPoint(x, y);
    const [end] = viewport.convertToViewportPoint(x + dx * width, y + dy * width);
    fragments.push({ x: Math.min(start, end), y: cy, width: Math.abs(end - start), height, text: item.str.trim() });
  }
  return groupFragments(fragments);
}

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { SourceSegment } from '@/shared/types/domain';
import { experimentMetrics, experimentScale } from './experimentData';
import { ExperimentChart } from './ExperimentChart';

const table = (text: string): SourceSegment => ({
  uid: 'tbl', segment_type: 'table', text, markdown: null, page_idx: 1, bbox: null,
});
const source = table('| Model | Accuracy | Latency | Year |\n| --- | ---: | --- | --- |\n| Base | 82.4% | 36 ms | 2025 |\n| Ours | **94.8%** | 19 ms | 2026 |\n| Other | — | 23 ms | 2024 |');
afterEach(cleanup);

describe('experiment measures', () => {
  it('keeps source order and separate units, excluding IDs and missing values', () => {
    const measures = experimentMetrics({ ...source, markdown: '![table](img.jpg)' });
    expect(measures.map(item => [item.name, item.unit, item.missing])).toEqual([['Accuracy', '%', 1], ['Latency', 'ms', 0]]);
    expect(measures[0].points.map(p => [p.label, p.value])).toEqual([['Base', 82.4], ['Ours', 94.8]]);
    expect(experimentScale(measures[0]).max).toBe(100);
  });

  it('expands merged MinerU headers and preserves the reported uncertainty', () => {
    const html = '<table><tr><td rowspan="2">方法</td><td colspan="2">数据集 A</td></tr>' +
      '<tr><td>精度 (%) ↑</td><td>RMSE ↓</td></tr>' +
      '<tr><td>对照</td><td>$90.2 \\pm 1.2$</td><td>1.2e-3</td></tr>' +
      '<tr><td>实验</td><td><b>95 ± 2</b></td><td>0.002</td></tr></table>';
    const metrics = experimentMetrics(table(html));
    expect(metrics.map(item => item.name)).toEqual(['数据集 A / 精度 (%) ↑', '数据集 A / RMSE ↓']);
    expect(metrics[0].points[0]).toMatchObject({ value: 90.2, error: 1.2 });
    expect(metrics[1].points[0].value).toBe(0.0012);
    const ui = render(<ExperimentChart segment={table(html)} />);
    expect(ui.container.querySelectorAll('[data-error-bar]')).toHaveLength(2);
  });

  it('keeps transposed experimental metrics independent, including single-metric tables', () => {
    const [measure] = experimentMetrics(table('指标\t基线\t本文\n耗时\t23 ms\t18 ms'));
    expect(measure.name).toBe('耗时');
    expect(measure.points.map(p => [p.label, p.value])).toEqual([['基线', 23], ['本文', 18]]);
  });

  it('identifies repeated methods within datasets without merging their measurements', () => {
    const [measure] = experimentMetrics(table('Dataset,Method,Accuracy\nA,X,90%\nA,Y,91%\nB,X,85%'));
    expect(measure.points.map(p => p.label)).toEqual(['A / X', 'A / Y', 'B / X']);
  });

  it('positions negative values, zeros and errors on a single linear scale', () => {
    const [metric] = experimentMetrics(table('方案\t增量\nX\t−2 ± 1\nY\t0\nZ\t3'));
    const scale = experimentScale(metric);
    expect([scale.min, scale.position(0), scale.max]).toEqual([-3, 50, 3]);
    const [zero] = experimentMetrics(table('Method,Loss\nA,0\nB,0'));
    expect(experimentScale(zero).position(0)).toBe(0);
  });

  it.each([
    '![table](table.png)', '书名\t出版年份\n甲\t1990\n乙\t2025',
    'Method\tTime\nA\t1 ms\nB\t2 s', 'Method\tTime\nA\t1\nB\t2 ms',
    'Model\tAcc\nX\t0.9\nX\t0.7', 'Method\tLoss\nA\t0.1\nB\t-',
    'Model\tF1\nA\t1*2\nB\t0.9', 'Method\tScore\nA\t0.3\t0.8\nB\t0.1',
    'Accuracy\tLatency\n85%\t1 ms\n90%\t2 ms', 'ID\tScore\n1\t12\n2\t34',
    'Model\tScore\nA\t<0.01\nB\t0.7', 'Method\tScore\tScore\nA\t1\t2\nB\t2\t1',
    '<table><tr><td>Method</td><td>Accuracy</td></tr><tr><td>A</td><td>90<sup>1</sup></td></tr><tr><td>B</td><td>80</td></tr></table>',
    '<table><tr><td colspan="9999">Model</td></tr><tr><td>a</td></tr></table>',
  ])('skips ambiguous or non-experimental input %s', text => {
    expect(experimentMetrics(table(text))).toEqual([]);
  });

  it('switches metrics without mixing scales or replacing the source table', () => {
    render(<ExperimentChart segment={table(source.text.replace('Latency', 'Duration'))} />);
    expect(screen.getByText('82.4%')).toBeTruthy();
    expect(screen.getByText(/1 组缺失/)).toBeTruthy();
    fireEvent.click(screen.getByText('Duration'));
    expect(screen.getByText('19 ms')).toBeTruthy();
    expect(screen.queryByText('82.4%')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '实验对比' }));
    expect(screen.queryByText('19 ms')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '实验对比' }));
    expect(screen.getByText('19 ms')).toBeTruthy();
  });

  it('links the floating and inline chart design to the same paired rows with selectable labels', () => {
    const { container } = render(<ExperimentChart segment={source} />);
    expect(screen.getByRole('img', { name: /散点图/ })).toBeTruthy();
    expect(screen.getByText(/1 组缺失/)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(screen.getByText('展开对照'));
    const row = screen.getByText('19 ms').closest('tr')!;
    expect(row.textContent).toContain('94.8%');
    expect(screen.queryByText('23 ms')).toBeNull();
    fireEvent.mouseEnter(row);
    expect(container.querySelector('path[stroke-dasharray]')).toBeTruthy();
    fireEvent.mouseLeave(row);
    expect(container.querySelector('path[stroke-dasharray]')).toBeNull();
    fireEvent.click(screen.getByText('条形图'));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByRole('table', { name: '图表数据' }).textContent).toContain('82.4%');
  });

  it('shows one line with the corresponding time points, keeping the chart collapsible', () => {
    render(<ExperimentChart segment={table('Epoch,Loss\n1,1.2\n2,0.8\n10,0.3')} />);
    expect(screen.getByRole('img', { name: /折线图/ })).toBeTruthy();
    fireEvent.click(screen.getByText('展开对照'));
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getAllByRole('row')).toHaveLength(4);
    fireEvent.click(screen.getByText('实验对比'));
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('collapses the PDF supplement and limits long tables until expanded', () => {
    const data = table('Method,Accuracy\n' + Array.from({ length: 12 }, (_, i) => 'Method ' + i + ',' + i).join('\n'));
    render(<ExperimentChart segment={data} compact />);
    expect(screen.queryByText('Method 1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '实验对比' }));
    expect(screen.getByText('Method 1')).toBeTruthy();
    expect(screen.queryByText('Method 11')).toBeNull();
    fireEvent.click(screen.getByText('显示全部 12 组'));
    expect(screen.getByText('Method 11')).toBeTruthy();
  });
});

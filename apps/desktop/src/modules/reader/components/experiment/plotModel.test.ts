import { describe, expect, it } from 'vitest';
import { experimentMetrics } from './experimentData';
import { lineRows, pairRows, plotAxis, suggestedPlot } from './plotModel';

const read = (text: string) => experimentMetrics({ uid: 'exp', segment_type: 'table', page_idx: 0, text, markdown: null, bbox: null });

describe('experiment plot selection', () => {
  it('chooses latency against accuracy and joins observations by label rather than offset', () => {
    const metrics = read('Method,Accuracy,Latency\nA,80%,40 ms\nB,-,50 ms\nC,90%,-\nD,92%,30 ms');
    const plot = suggestedPlot(metrics);
    expect(plot.kind).toBe('scatter');
    expect(plot.x?.name).toBe('Latency');
    expect(plot.y.name).toBe('Accuracy');
    expect(pairRows(plot.x!, plot.y).map(p => [p.y.label, p.x.value, p.y.value])).toEqual([['A', 40, 80], ['D', 30, 92]]);
    expect(suggestedPlot(read('Method,Accuracy,Latency\nA,80%,40 ms\nB,-,50 ms\nC,90%,-')).kind).toBe('bars');
  });

  it('only connects ordered quantitative steps, keeping the actual spacing', () => {
    const plot = suggestedPlot(read('Epoch,Loss\n1,1.2\n2,0.8\n10,0.3'));
    expect(plot.kind).toBe('line');
    expect(lineRows(plot.y)?.map(p => p.x.value)).toEqual([1, 2, 10]);
    for (const text of ['Epoch,Loss\n1,4\n3,3\n2,1', 'Model,Score\n1,4\n2,3\n3,2', 'Epoch,Loss\n1,4\n2,-\n3,2\n4,1']) {
      expect(suggestedPlot(read(text)).kind).toBe('bars');
    }
  });

  it('allows parsed chart data but never infers values from an image alone', () => {
    const chart = { uid: 'chart', segment_type: 'figure' as const, raw_type: 'chart', text: '![plot](chart.png)', page_idx: 0, bbox: null };
    expect(experimentMetrics({ ...chart, markdown: null })).toEqual([]);
    expect(experimentMetrics({ ...chart, markdown: 'Method,Loss\nA,1.1\nB,0.3' })).toHaveLength(1);
  });

  it('includes both ends of errors and uses finite axes for constant scores', () => {
    const [metric] = read('方法,精度\n甲,0 ± 2\n乙,5 ± 1');
    const axis = plotAxis(metric.points);
    expect(axis.ratio(-2)).toBeGreaterThanOrEqual(0);
    expect(axis.ratio(6)).toBeLessThanOrEqual(1);
    const [constant] = read('Model,Accuracy\nA,0\nB,0');
    expect(plotAxis(constant.points).ratio(0)).toBe(0.5);
  });
});

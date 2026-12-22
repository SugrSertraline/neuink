// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forecastRows } from '@/dev/readerPdfFixture';
import { chartPrompt, validateChartChoice } from './chartRecommendation';
import { experimentMetrics, experimentScale } from './experimentData';
import { ExperimentView } from './ExperimentView';
import { suggestedPlot } from './plotModel';
import { groupRows } from './tableGrouping';

const mocks = vi.hoisted(() => ({ settings: vi.fn(), run: vi.fn() }));
vi.mock('@/shared/ipc/assistantApi', () => ({ getLlmSettings: mocks.settings }));
vi.mock('@/modules/assistant/sdk/modelTasks', () => ({ runJsonModelTask: mocks.run }));

const parse = (text: string) => experimentMetrics({ uid: 't', segment_type: 'table', text, markdown: null, page_idx: 0, bbox: null });
const data = parse(forecastRows.join('\n').replace(/\|/g, '\t'));
const ask = () => {
  fireEvent.click(screen.getByText('AI 制图'));
  fireEvent.change(screen.getByLabelText('图表要求'), { target: { value: '按任务对比' } });
  fireEvent.click(screen.getByText('生成'));
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.settings.mockResolvedValue({ assistant_profile: { model: 'example' } });
});
afterEach(cleanup);

describe('local chart recommendations', () => {
  it('uses common units within each group and keeps sample counts out of the labels', () => {
    const { kind, y } = suggestedPlot(data);
    expect(kind).toBe('groups');
    expect(data.map(metric => metric.name)).toEqual(['Dim', 'Forecastability']);
    expect(y.points[0].label).toBe('ETTm1');
    expect(experimentScale(y).max).toBe(1);
    const source = y.grouping!;
    const { groups } = groupRows(y, source, source.groups[0], 'desc');
    expect(groups.map(g => g.items.length)).toEqual([8, 10]);
    expect(groups.map(g => g.items[0].name)).toEqual(['Electricity', 'PEMS03']);
    expect(groups.map(g => g.mean?.toFixed(3))).toEqual(['0.546', '0.487']);
    expect(groupRows(y, source, 0, 'source').groups[0].items[0].name).toBe('ETTm1');
  });

  it('works for unrelated domains, repeated names and missing observations without any model', () => {
    const metrics = parse('Region,Product,Sales\nNorth,P1,4\nNorth,P2,-\nSouth,P1,12\nSouth,P2,-3');
    const { kind, y } = suggestedPlot(metrics);
    expect(kind).toBe('groups');
    expect(y.points.map(p => p.label)).toEqual(['North / P1', 'South / P1', 'South / P2']);
    const { groups } = groupRows(y, y.grouping!, 0, 'asc');
    expect(groups.map(g => g.mean)).toEqual([4, 4.5]);
    expect(groups[0].missing).toBe(1);
    expect(groups[1].items[0].name).toBe('P2');
    expect(experimentScale(y).min).toBe(-3);
    expect(mocks.settings).not.toHaveBeenCalled();
  });

  it('keeps distinct axes for unrelated metrics and accepts merged group headers', () => {
    const cells = (values: string[]) => '<tr>' + values.map(value => '<td>' + value + '</td>').join('') + '</tr>';
    const rows = (name: string) => '<tr><td rowspan="2">' + name + '</td><td>A</td><td>90%</td></tr>' + cells(['B', '76%']);
    const metrics = parse('<table>' + cells(['场景', '模型', '准确率']) + rows('室内') + rows('室外') + '</table>');
    expect(suggestedPlot(metrics).kind).toBe('groups');
    expect(metrics[0].points).toHaveLength(4);
    expect(experimentScale(metrics[0]).max).toBe(100);
    expect(metrics[0].grouping?.groups).toEqual([0, 1]);
  });
});

describe('optional model suggestion', () => {
  it('projects metadata only and refuses unknown, executable, conflicting or unsupported options', () => {
    const prompt = chartPrompt(data, '按任务对比');
    expect(prompt).toContain('Forecastability');
    expect(prompt).toContain('按任务对比');
    for (const secret of ['ETTm1', 'Electricity', '34465', '0.77', 'Long-term Forecasting']) expect(prompt).not.toContain(secret);
    for (const invalid of [null, { kind: 'bars', y: 0, code: 'alert(1)' }, { kind: 'line', y: 0 },
      { kind: 'scatter', x: 1, y: 1 }, { kind: 'bars', y: 12 }, { kind: 'bars', y: '0' },
      { kind: 'groups', y: 0, by: 7, order: 'desc' }, { kind: 'groups', y: 0, by: 0, order: 'auto' }]) {
      expect(validateChartChoice(data, invalid)).toBeNull();
    }
    expect(validateChartChoice(data, { kind: 'groups', by: 0, order: 'asc', y: 1 })).toEqual({
      kind: 'groups', by: 0, order: 'asc', y: 'Forecastability',
    });
    const sparse = parse('Model,Accuracy,Time\nA,90%,3\nB,-,2\nC,75%,-');
    expect(validateChartChoice(sparse, { kind: 'scatter', x: 0, y: 1 })).toBeNull();
  });

  it('renders and sorts immediately, even with no configured provider', async () => {
    mocks.settings.mockResolvedValue({ assistant_profile: null });
    render(<ExperimentView metrics={data} detail />);
    expect(mocks.settings).not.toHaveBeenCalled();
    expect(screen.getAllByRole('table')).toHaveLength(2);
    ask();
    expect((await screen.findByRole('alert')).textContent).toContain('本地图表');
    expect(mocks.run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('升序'));
    expect(screen.getAllByRole('row')[1].textContent).toContain('Solar-Energy');
    fireEvent.click(screen.getByLabelText('查看ETTm1原表字段'));
    expect(screen.getByText('(34465, 11521, 11521)')).toBeTruthy();
  });

  it('applies one validated suggestion and can restore the local choice', async () => {
    mocks.run.mockResolvedValue({ kind: 'scatter', x: 0, y: 1 });
    render(<ExperimentView metrics={data} detail />);
    ask();
    expect(await screen.findByRole('img', { name: 'Dim / Forecastability 散点图' })).toBeTruthy();
    expect(mocks.run).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('恢复推荐'));
    expect(screen.getAllByRole('table')).toHaveLength(2);
  });

  it.each(['network', 'invalid'])('leaves the user-selected chart intact on %s failure', async failure => {
    if (failure === 'network') mocks.run.mockRejectedValue(new Error('private provider message'));
    else mocks.run.mockResolvedValue({ kind: 'bars', y: -1 });
    render(<ExperimentView metrics={data} detail />);
    fireEvent.click(screen.getByText('原表顺序'));
    ask();
    expect((await screen.findByRole('alert')).textContent).not.toContain('private provider message');
    expect(screen.getAllByRole('row')[1].textContent).toContain('ETTm1');
  });

  it('cancels pending suggestions when the reader chooses another chart', async () => {
    mocks.run.mockReturnValue(new Promise(() => {}));
    render(<ExperimentView metrics={data} detail />);
    ask();
    await waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText('条形图'));
    expect(mocks.run.mock.calls[0][0].abortSignal.aborted).toBe(true);
    expect(screen.getByRole('table', { name: '图表数据' })).toBeTruthy();
  });
});

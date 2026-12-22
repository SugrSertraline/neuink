import type { ExperimentMetric, ExperimentPoint } from './experimentData';
import type { GroupOrder } from './tableGrouping';

export type PlotKind = 'groups' | 'bars' | 'line' | 'scatter';
export type ChartChoice = { kind: PlotKind; x?: string; y: string; by?: number; order?: GroupOrder };
export type PlotRow = { x: ExperimentPoint; y: ExperimentPoint };

const continuous = /^(?:epochs?|steps?|iterations?|time|hours?|days?|weeks?|months?|years?|rounds?|轮次|迭代次数|时间|步数|训练轮数|天数)(?:\s|$|\(|（)/i;
const cost = /延迟|时延|时间|耗时|参数量|计算量|吞吐量|\b(?:latency|runtime|time|params|parameters|flops|throughput|fps)\b/i;
const quality = /可预测性|forecastability|准确率|精度|得分|召回|性能|误差|损失|\b(?:acc|accuracy|score|auc|f-?1|precision|recall|iou|miou|ap|map|loss|mae|rmse|mse|bleu|psnr)\b/i;

export function lineRows(metric: ExperimentMetric): PlotRow[] | null {
  if (metric.missing || !continuous.test(metric.labelName ?? '') || metric.points.length < 3) return null;
  const rows: PlotRow[] = [];
  for (const y of metric.points) {
    const value = Number(y.label);
    if (!/^-?\d+(?:\.\d+)?$/.test(y.label) || !Number.isFinite(value) || Math.abs(value) > 1e100 ||
        (rows.length && rows[rows.length - 1].x.value >= value)) return null;
    rows.push({ x: { value, label: y.label, display: y.label }, y });
  }
  return rows;
}

export function pairRows(x: ExperimentMetric, y: ExperimentMetric): PlotRow[] {
  // Missing observations are independent per column. Never zip by row number.
  const byLabel = new Map(x.points.map(point => [point.label, point]));
  return y.points.flatMap(point => {
    const match = byLabel.get(point.label);
    return match ? [{ x: match, y: point }] : [];
  });
}

export function suggestedPlot(metrics: ExperimentMetric[]) {
  const y = metrics.find(metric => quality.test(metric.name)) ?? metrics[0];
  const x = metrics.find(metric => metric !== y && cost.test(metric.name));
  const kind: PlotKind = lineRows(y) ? 'line' : y.grouping ? 'groups'
    : x && quality.test(y.name) && pairRows(x, y).length >= 2 ? 'scatter' : 'bars';
  return { kind, x: x ?? metrics.find(metric => metric !== y), y };
}

export function plotAxis(points: ExperimentPoint[]) {
  const lo = Math.min(...points.map(p => p.value - (p.error ?? 0)));
  const hi = Math.max(...points.map(p => p.value + (p.error ?? 0)));
  // Round the tick interval, never the measurement. Include the full ± range.
  const stepHint = Math.max((hi - lo) / 4 || Math.abs(lo) / 10 || 1, 1e-300);
  const magnitude = 10 ** Math.floor(Math.log10(stepHint));
  const step = ([1, 2, 2.5, 5, 10].find(factor => factor * magnitude >= stepHint) ?? 10) * magnitude;
  const first = Math.floor(lo / step) - (lo === hi ? 2 : 0);
  const last = Math.ceil(hi / step) + (lo === hi ? 2 : 0);
  const min = first * step;
  const max = last * step;
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
  return { ticks, ratio: (value: number) => (value - min) / (max - min) };
}

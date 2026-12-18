import type { SourceSegment } from '@/shared/types/domain';
import { experimentRows } from './experimentRows';

export type ExperimentPoint = { label: string; value: number; error?: number; display: string };
export type ExperimentMetric = {
  name: string; labelName?: string; unit: string; points: ExperimentPoint[]; missing: number;
};

const groupHeader = /模型|算法|方法|实验组|实验条件|数据集|配置|方案|处理组|消融|\b(model|method|algorithm|dataset|approach|variant|treatment|experiment|architecture|baseline|configuration|backbone|ablation|setting)s?\b/i;
const metricHeader = /准确率|精度|召回|误差|得分|耗时|延迟|时延|吞吐|损失|性能|成功率|均值|平均值|灵敏度|特异度|响应时间|参数量|推理时间|[↑↓]|\b(acc(?:uracy)?|auc|roc|precision|recall|sensitivity|specificity|f[- ]?[12]|dice|iou|miou|bleu|rouge|map|ap|ndcg|mrr|score|loss|ppl|mae|mse|rmse|r2|psnr|ssim|error|reward|latency|throughput|runtime|speedup|fps|flops|params|mean|success rate|inference time)\b/i;
const nonMetric = /^(?:#|id|n|no\.?|rank|index|seed|year|ref\.?|reference|citation|page|code|version|date|doi|编号|序号|年份|年度|排名|文献|索引|日期|随机种子|页码|版本)(?:\s|$)/i;
const number = '[+-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?';
const unit = '%|ms|μs|µs|ns|s|min|h|fps|[kMGT]?FLOPs?|[kMGT]?B|[kMGT]|dB|cm|mm|km|kg|g|m|W|Hz|秒|毫秒|分钟|小时|倍|×';
const reading = new RegExp('^(' + number + ')\\s*(' + unit + ')?(?:\\s*±\\s*(' + number + ')\\s*(' + unit + ')?)?$');
const headerUnit = new RegExp('(?:^|[\\s(/（\\[])(' + unit + ')(?:[)）\\]]|$)|(%)(?:\\s*[↑↓])?$');
const missing = /^(?:[-—–]+|n\/?a|null|nan|无|缺失|未报告|…)?$/i;

function readPoint(label: string, display: string) {
  const match = reading.exec(display.replace(/[†‡]+$/, '').trim());
  if (!match || (match[2] && match[4] && match[2] !== match[4])) return null;
  const value = Number(match[1].replace(/,/g, ''));
  const error = match[3] ? Number(match[3].replace(/,/g, '')) : undefined;
  if (!Number.isFinite(value) || Math.abs(value) > 1e100 ||
      (error !== undefined && (!Number.isFinite(error) || error < 0 || error > 1e100))) return null;
  return { point: { label, value, error, display }, unit: match[2] ?? match[4] ?? '' };
}

function parseMetrics(text: string): ExperimentMetric[] {
  const grid = experimentRows(text);
  if (!grid) return [];
  // Some papers put method names across the top. Transpose only when the
  // first column explicitly describes measures, keeping unlike units apart.
  const transposed = /^(?:metrics?|measures?|指标|评价指标|评测指标)$/i.test(grid.headers[0]);
  const headers = transposed ? ['Method', ...grid.rows.map(row => row[0])] : grid.headers;
  const rows = transposed ? grid.headers.slice(1).map((label, i) =>
    [label, ...grid.rows.map(row => row[i + 1])]) : grid.rows;
  if (rows.length < 2 || headers.length > 64) return [];
  const groupColumns = headers.flatMap((name, i) =>
    groupHeader.test(name) && !metricHeader.test(name) && !name.includes(' / ') &&
    (i === 0 || rows.some(row => !missing.test(row[i]) && !readPoint('', row[i]))) ? [i] : []);
  const labelIndex = groupColumns[0] ?? 0;
  // Without a group column, a pair of scores is not a set of named samples.
  if (!groupColumns.length && (metricHeader.test(headers[0]) || nonMetric.test(headers[0]))) return [];
  if (rows.some(row => groupColumns.some(i => missing.test(row[i])))) return [];
  const labels = rows.map(row => groupColumns.length > 1
    ? groupColumns.map(i => row[i]).join(' / ') : row[labelIndex]);
  if (labels.some(label => !label) || new Set(labels).size !== labels.length) return [];
  const hasGroup = groupColumns.length > 0;
  const metrics: ExperimentMetric[] = [];
  for (const [column, name] of headers.entries()) {
    if (!name || column === labelIndex || groupColumns.includes(column) || nonMetric.test(name) || headers.indexOf(name) !== headers.lastIndexOf(name)) continue;
    if (!hasGroup && !metricHeader.test(name)) continue;
    const points: ExperimentPoint[] = [];
    const match = headerUnit.exec(name.replace(/[↑↓]/g, '').trim());
    const declaredUnit = match?.[1] ?? match?.[2] ?? '';
    const units = new Set<string>();
    let valid = true;
    for (const [i, row] of rows.entries()) {
      const cell = row[column];
      if (missing.test(cell)) continue;
      const parsed = readPoint(labels[i], cell);
      if (!parsed) { valid = false; break; }
      units.add(parsed.unit || declaredUnit);
      points.push(parsed.point);
    }
    if (!valid || points.length < 2 || units.size !== 1 || (declaredUnit && !units.has(declaredUnit))) continue;
    metrics.push({ name, labelName: groupColumns.length <= 1 ? headers[labelIndex] : undefined, unit: [...units][0], points, missing: rows.length - points.length });
  }
  return metrics;
}

// Use the source cells only. Translated text, captions and bitmap pixels are not measurements.
export function experimentMetrics(segment: SourceSegment): ExperimentMetric[] {
  if (segment.segment_type !== 'table' && segment.raw_type !== 'table' && segment.raw_type !== 'chart') return [];
  if (segment.block_role === 'caption' || segment.block_role === 'footnote') return [];
  const fromMarkdown = segment.markdown ? parseMetrics(segment.markdown) : [];
  return fromMarkdown.length || segment.markdown === segment.text ? fromMarkdown : parseMetrics(segment.text);
}

export function experimentScale(metric: ExperimentMetric) {
  const min = Math.min(0, ...metric.points.map(p => p.value - (p.error ?? 0)));
  const max = Math.max(0, ...metric.points.map(p => p.value + (p.error ?? 0)));
  const end = metric.unit === '%' && min >= 0 && max <= 100 ? 100 : min === max ? 1 : max;
  return { min, max: end, position: (value: number) => 100 * ((value - min) / (end - min)) };
}

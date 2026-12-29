import type { ExperimentMetric, ExperimentPoint } from './experimentData';

export type TableGrouping = {
  headers: string[]; rows: string[][]; keys: string[]; identity: number[];
  groups: number[]; compact: number[];
};

export const categoryHeader = /^(?:tasks?|groups?|domains?|types?|categor(?:y|ies)|scenarios?|regions?|languages?|splits?|conditions?|任务(?:类型)?|类别|分组|分类|场景|地区|区域|语言|类型|领域|条件)$/i;
const idHeader = /^(?:data[ -]?sets?|methods?|models?|items?|names?|products?|cities|city|country|countries|systems?|subjects?|samples?|数据集|方法|模型|名称|产品|城市|国家|系统|项目|样本)$/i;
const names: Record<string, string> = {
  forecastability: '可预测性', frequency: '频率', dim: '维度', dimensions: '维度', tasks: '任务', task: '任务',
  dataset: '数据集', datasets: '数据集', model: '模型', method: '方法', accuracy: '准确率', latency: '延迟',
  'long-term forecasting': '长期预测', 'short-term forecasting': '短期预测',
};
export function columnTitle(name: string) {
  const key = name.toLowerCase();
  return Object.prototype.hasOwnProperty.call(names, key) ? names[key] : name;
}

// Keep one grid per source, shared by all metrics. Never send this grid to a model.
export function tableGrouping(headers: string[], rows: string[][], keys: string[], identity: number[],
  metrics: ExperimentMetric[], categories: number[]): TableGrouping | undefined {
  const compact = headers.flatMap((h, i) => h && h.length <= 16 && rows.every(r => r[i].length <= 12) ? [i] : []);
  const priority = (i: number) => categoryHeader.test(headers[i]) ? 0 : idHeader.test(headers[i]) ? 1 : 2;
  const groups = categories.filter(i => {
    if ((identity.length === 1 && identity[0] === i) || metrics.some(m => m.name === headers[i])) return false;
    const count = new Set(rows.map(row => row[i])).size;
    return count >= 2 && count <= Math.min(8, rows.length / 2);
  }).sort((a, b) => priority(a) - priority(b) || a - b);
  return groups.length ? { headers, rows, keys, identity, groups, compact } : undefined;
}

export type GroupItem = { key: string; name: string; row: string[]; score?: ExperimentPoint };
export type GroupOrder = 'asc' | 'desc' | 'source';
export function groupRows(metric: ExperimentMetric, source: TableGrouping, by: number, order: GroupOrder) {
  const { headers, rows, keys, identity } = source;
  const labels = identity.filter(i => i !== by);
  const fields = headers.flatMap((h, i) => h && !labels.includes(i) && i !== by && h !== metric.name ? [i] : []);
  const context = source.compact.filter(i => fields.includes(i))
    .sort((a, b) => Number(/^[\d.,+-]+$/.test(rows[0][a])) - Number(/^[\d.,+-]+$/.test(rows[0][b]))).slice(0, 2);
  const scores = new Map(metric.points.map(point => [point.label, point]));
  const entries: GroupItem[] = rows.map((row, i) => ({
    key: keys[i], name: labels.map(index => row[index]).join(' / '), row, score: scores.get(keys[i]),
  }));
  const buckets = new Map<string, typeof entries>();
  for (const item of entries) {
    const key = item.row[by];
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(item);
  }
  const groups = Array.from(buckets, ([title, items]) => {
    const scores = items.flatMap(item => item.score ? [item.score.value] : []);
    const mean = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    if (order !== 'source') items.sort((a, b) => !a.score || !b.score
      ? Number(!a.score) - Number(!b.score) : (a.score.value - b.score.value) * (order === 'desc' ? -1 : 1));
    return { title, items, mean, missing: items.length - scores.length };
  });
  return { groups, context, fields, label: labels.map(i => columnTitle(headers[i])).join(' / ') };
}

import type { FieldDefinition } from '@/shared/ipc/fieldDefinitionsApi';

export const venueField = '期刊／会议名称';
export const casYearField = '中科院分区年份';
export const venueRatings = ['中科院分区', 'JCR 分区', 'CCF 等级', '收录情况'] as const;
export const isRating = (name: string) => venueRatings.some(key => key === name);
// Recognize historical labels for display without widening automatic rating lookups.
export const isRatingDisplayName = (name: string) => isRating(name) || ['SCI', 'CCF', 'JCR分区'].includes(name);
export const isRatingField = (d: FieldDefinition) => !d.hidden && (
  d.name === casYearField ? d.kind === 'date' && d.date_precision === 'year'
    : isRating(d.name) && (d.kind === 'select' || d.kind === 'text' || (d.name === '收录情况' && d.kind === 'multi_select'))
);

export const ratingSearches = [
  { domain: 'clarivate.com', names: ['收录情况'], terms: 'SCIE' },
  { domain: 'las.cas.cn', names: ['中科院分区'], terms: '期刊分区表 大类 2025' },
];

export function officialRatingSource(url: string, domain: string) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password &&
      (u.hostname === domain || u.hostname.endsWith('.' + domain));
  } catch { return false; }
}

// Match a standalone grade, never the "A" in a venue or the "SCI" in SSCI.
export function supportedRating(name: string, value: string, quote: string, year: string, url: string) {
  if (!ratingSearches.some(search => search.names.includes(name) && officialRatingSource(url, search.domain))) return false;
  if (!/^20\d{2}$/.test(year) || Number(year) > new Date().getFullYear() || !quote.includes(year)) return false;
  if (name === '中科院分区') {
    if (Number(year) > 2025 || !/^[1-4]区$/.test(value) || !/大类/.test(quote)) return false;
    const rank = /大类(?:(?!小类)[^。；\n]){0,32}?([1-4一二三四])\s*区/.exec(quote)?.[1];
    return rank === value[0] || rank === '一二三四'[Number(value[0]) - 1];
  }
  if (name === '收录情况') return value === 'SCI' && /\bSCIE?\b|Science Citation Index Expanded/i.test(quote);
  return false;
}

export function displayFieldValue(value: string) {
  if (value.startsWith('[')) {
    try {
      const options = JSON.parse(value);
      if (Array.isArray(options) && options.every(v => typeof v === 'string')) return options.join('、');
    } catch { /* Old values may be plain text. */ }
  }
  return value;
}

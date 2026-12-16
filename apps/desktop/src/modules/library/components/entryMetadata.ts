import type { LibraryEntry } from './LibrarySidebar';
import { displayFieldValue, isRatingDisplayName, venueField } from './venueRatings';

export function dateLabel(value: string, suffix: string) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : `${date.toLocaleDateString()} ${suffix}`;
}

const bylineKeys = ['作者', '发表年份', '年份', venueField, '期刊或会议', '期刊', '会议'];
export function groupMetadata(fields: LibraryEntry['fields']) {
  const byline: [string, string][] = [];
  const ratings: [string, string][] = [];
  const details: [string, string][] = [];
  for (const [key, raw] of Object.entries(fields)) {
    if (!raw.trim() || key === '描述' || key.toLowerCase() === 'description') continue;
    const value = displayFieldValue(raw.trim());
    if (!value) continue;
    if (bylineKeys.includes(key)) byline.push([key, value]);
    else if (isRatingDisplayName(key)) ratings.push([key, value]);
    else details.push([key, value]);
  }
  byline.sort(([a], [b]) => bylineKeys.indexOf(a) - bylineKeys.indexOf(b));
  const description = fields.description?.trim() || fields['描述']?.trim() || '';
  return { byline, ratings, details, description };
}

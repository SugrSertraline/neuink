import type { EntryReadingState } from '@/shared/types/domain';
import { formatLocalDate, formatReadingDuration } from '@/modules/reader/components/libraryReading';

export const READING_CHART_MODES = { bar: '柱状图', line: '折线图', heatmap: '热力图' } as const;
export type ReadingChartMode = keyof typeof READING_CHART_MODES;
export type ReadingChartPreferences = { daysByMode: Record<ReadingChartMode, number> };
export const READING_CHART_STORAGE_KEY = 'neuink.daily.readingChart';
export const DEFAULT_READING_CHART: ReadingChartPreferences = { daysByMode: { bar: 28, line: 28, heatmap: 28 } };
export const MIN_READING_DAYS = 7, MAX_READING_DAYS = 90;
export const clampReadingDays = (days: number) => Math.min(MAX_READING_DAYS, Math.max(MIN_READING_DAYS, Math.round(days)));
export type ReadingDay = {
  date: string; label: string; activeMs: number;
};

export const readingDayLabel = (day: ReadingDay) => `${day.date}，阅读 ${formatReadingDuration(day.activeMs)}`;

export function readReadingChartPreferences(): ReadingChartPreferences {
  try {
    const value = JSON.parse(window.localStorage.getItem(READING_CHART_STORAGE_KEY) ?? 'null');
    const legacyDays = Number.isFinite(value?.days) ? value.days : [4, 8, 12].includes(value?.weeks) ? value.weeks * 7 : 28;
    const daysByMode = { ...DEFAULT_READING_CHART.daysByMode };
    for (const mode of Object.keys(READING_CHART_MODES) as ReadingChartMode[]) {
      daysByMode[mode] = clampReadingDays(Number.isFinite(value?.daysByMode?.[mode]) ? value.daysByMode[mode] : legacyDays);
    }
    return { daysByMode };
  } catch { return { daysByMode: { ...DEFAULT_READING_CHART.daysByMode } }; }
}

export function persistReadingChartPreferences(value: ReadingChartPreferences) {
  // A blocked browser preference store must not prevent viewing the reading records.
  try { window.localStorage.setItem(READING_CHART_STORAGE_KEY, JSON.stringify(value)); } catch { /* Session preference remains usable. */ }
}

export function buildReadingTrend(entryIds: string[], states: Record<string, EntryReadingState>, throughDate: string, dayCount: number) {
  const end = new Date(`${throughDate}T12:00:00`);
  const start = new Date(end);
  start.setDate(start.getDate() - clampReadingDays(dayCount) + 1);
  const records = [...new Set(entryIds)].map(id => states[id]).filter(Boolean);
  const days: ReadingDay[] = [];
  // Local calendar arithmetic keeps DST, month and year boundaries out of millisecond math.
  for (const cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
    const date = formatLocalDate(cursor);
    const activeMs = records.reduce((total, state) => {
      const value = state.daily_active_ms[date] ?? 0;
      return total + (Number.isFinite(value) && value > 0 ? value : 0);
    }, 0);
    days.push({ date, label: `${cursor.getMonth() + 1}/${cursor.getDate()}`, activeMs });
  }
  return { days };
}

export function readingChartCeiling(days: ReadingDay[]) {
  const minutes = Math.max(1, ...days.map(day => day.activeMs / 60_000));
  const unit = 10 ** Math.floor(Math.log10(minutes));
  return Math.ceil(minutes / unit) * unit * 60_000;
}

import { normalizeReflowComponentContent, type ReflowComponentContent } from './reflowContentPreferences';

/** Percent of the standard preview. Legacy presets are migrated when preferences are loaded. */
export type PdfHoverPreviewFontSize = number;
export type PdfHoverPreviewSize = number;
export type ReadingLinkMode = 'scroll' | 'click';
export const PDF_PREVIEW_FONT_MIN = 80;
export const PDF_PREVIEW_FONT_MAX = 180;
export const PDF_PREVIEW_SIZE_MIN = 60;
export const PDF_PREVIEW_SIZE_MAX = 160;

export function normalizePdfPreviewFontSize(value: unknown): number {
  if (value === 'small') return 85;
  if (value === 'large') return 120;
  return normalizePreviewPercent(value, PDF_PREVIEW_FONT_MIN, PDF_PREVIEW_FONT_MAX);
}

export function normalizePdfPreviewSize(value: unknown): number {
  if (value === 'compact') return 82;
  if (value === 'large') return 120;
  return normalizePreviewPercent(value, PDF_PREVIEW_SIZE_MIN, PDF_PREVIEW_SIZE_MAX);
}

function normalizePreviewPercent(value: unknown, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : 100;
}

export const REFLOW_FONT_SIZE_MIN = 13;
export const REFLOW_FONT_SIZE_MAX = 24;
export const REFLOW_FONT_SIZE_DEFAULT = 16;
export const REFLOW_BACKGROUND_COLOR_DEFAULT = '#ffffff';

export type ReflowComponentTextSize = 'small' | 'standard' | 'large' | number;
export type ReflowVisualSize = 'compact' | 'standard' | 'large' | 'full' | number;
export type ReflowTextComponentPreference = {
  visible: boolean;
  size: ReflowComponentTextSize;
};
export type ReflowVisualComponentPreference = {
  visible: boolean;
  size: ReflowVisualSize;
};
export type ReflowComponentPreferences = {
  content?: ReflowComponentContent;
  heading: ReflowTextComponentPreference;
  paragraph: ReflowTextComponentPreference;
  list: ReflowTextComponentPreference;
  table: ReflowTextComponentPreference;
  math: ReflowTextComponentPreference;
  code: ReflowTextComponentPreference;
  supportingText: ReflowTextComponentPreference;
  figure: ReflowVisualComponentPreference;
  chart: ReflowVisualComponentPreference;
  diagramVisible: boolean;
  imageClickToOpen: boolean;
};

export const DEFAULT_REFLOW_COMPONENT_PREFERENCES: ReflowComponentPreferences = {
  heading: { visible: true, size: 'standard' },
  paragraph: { visible: true, size: 'standard' },
  list: { visible: true, size: 'standard' },
  table: { visible: true, size: 'standard' },
  math: { visible: true, size: 'standard' },
  code: { visible: true, size: 'standard' },
  supportingText: { visible: true, size: 'standard' },
  figure: { visible: true, size: 'standard' },
  chart: { visible: true, size: 'large' },
  diagramVisible: true,
  imageClickToOpen: true
};

export type ReaderPreferences = {
  pdfMode?: ReadingMode;
  reflowLayoutName?: string;
  reflowLayouts?: ReflowLayout[];
  pdfProfiles?: Partial<Record<ReadingMode, PdfProfile>>;
  reflowPreview?: ReflowPreview;
  autoGenerateFolds?: boolean;
  readingLinkMode?: ReadingLinkMode;
  openEntryPdfByDefault: boolean;
  autoTranslateTextSelection: boolean;
  closeSegmentOverlayOnBlankClick: boolean;
  closeSegmentOverlayOnSameSegmentClick: boolean;
  hoverPreviewEnabled: boolean;
  pdfSentenceHoverEnabled: boolean;
  pdfSentenceHoverShowOriginal: boolean;
  pdfSentenceHoverShowTranslation: boolean;
  pdfHoverPreviewFontSize: PdfHoverPreviewFontSize;
  pdfHoverPreviewSize: PdfHoverPreviewSize;
  hoverPreviewShowRegion: boolean;
  hoverPreviewShowOriginal: boolean;
  hoverPreviewShowNote: boolean;
  hoverPreviewShowAnnotation: boolean;
  inlineAnnotationHoverEnabled: boolean;
  paperReferenceHoverEnabled: boolean;
  hoverPreviewShowTranslation: boolean;
  segmentNoteOpenGesture: 'single' | 'modifier';
  reflowNoteOpenGesture?: 'single' | 'modifier';
  reflowBackgroundColor: string;
  reflowComponents: ReflowComponentPreferences;
  reflowFontSize: number;
  reflowTranslationMode: 'source' | 'translation' | 'bilingual' | 'sentences';
  reflowHoverSourceEnabled: boolean;
  showRegions: boolean;
  pageDisplayMode: 'single' | 'dual';
  pageTurningMode?: 'scroll' | 'book';
};

export const pdfModes = ['hover', 'cards', 'focus'] as const;
export type ReadingMode = typeof pdfModes[number] | `custom:${string}`;
export type ReflowLayout = Pick<ReaderPreferences, 'reflowComponents' | 'reflowTranslationMode' | 'reflowFontSize'> & { name: string };

function storedLayouts(value: unknown): ReflowLayout[] | undefined {
  if (!Array.isArray(value)) return;
  const layouts: ReflowLayout[] = [];
  for (const item of value) {
    if (typeof item?.name !== 'string' || !item.name.trim() || item.name.length > 20 ||
        layouts.some(layout => layout.name === item.name) ||
        !['source', 'translation', 'bilingual', 'sentences'].includes(item.reflowTranslationMode)) continue;
    layouts.push({ name: item.name, reflowTranslationMode: item.reflowTranslationMode,
      reflowComponents: normalizeReflowComponentPreferences(item.reflowComponents),
      reflowFontSize: normalizeReflowFontSize(item.reflowFontSize) });
  }
  return layouts.length ? layouts : undefined;
}

export function customModes(p: Pick<ReaderPreferences, 'pdfProfiles'>) {
  return Object.keys(p.pdfProfiles ?? {}).filter((key): key is `custom:${string}` =>
    key.startsWith('custom:') && !!key.slice(7).trim() && key.length <= 27);
}

export function copyPdfMode(p: ReaderPreferences, name: string, draft = p): ReaderPreferences {
  const key = `custom:${name}` as const;
  // A disabled highlight in the source plan must stay off in the copy.
  const snapshot = profile(draft);
  snapshot.hoverPreviewShowRegion = canHighlightPdfRegion(draft) && draft.hoverPreviewShowRegion;
  return { ...p, ...snapshot, pdfMode: key, pdfProfiles: { ...p.pdfProfiles, [readingMode(p)]: profile(p), [key]: snapshot } };
}

export function removePdfMode(p: ReaderPreferences, key: ReadingMode): ReaderPreferences {
  if (!key.startsWith('custom:')) return p;
  const next = readingMode(p) === key ? withReadingMode(p, 'cards') : p;
  const pdfProfiles = { ...next.pdfProfiles };
  delete pdfProfiles[key];
  return { ...next, pdfProfiles };
}
const previewKeys = ['hoverPreviewShowOriginal', 'hoverPreviewShowTranslation',
  'hoverPreviewShowNote', 'hoverPreviewShowAnnotation', 'paperReferenceHoverEnabled'] as const;
const profileKeys = [...previewKeys, 'hoverPreviewEnabled', 'hoverPreviewShowRegion',
  'inlineAnnotationHoverEnabled', 'pdfSentenceHoverEnabled', 'pdfSentenceHoverShowOriginal',
  'pdfSentenceHoverShowTranslation', 'showRegions'] as const;
type ReflowPreview = Pick<ReaderPreferences, typeof previewKeys[number]>;
type PdfProfile = Pick<ReaderPreferences, typeof profileKeys[number] | 'segmentNoteOpenGesture' |
  'pdfHoverPreviewSize' | 'pdfHoverPreviewFontSize'>;

function flags<K extends keyof ReaderPreferences>(keys: readonly K[], source: Partial<ReaderPreferences>) {
  const result = {} as Pick<ReaderPreferences, K>;
  for (const key of keys) {
    const value = source[key];
    result[key] = typeof value === 'boolean' ? value : DEFAULT_READER_PREFERENCES[key];
  }
  return result;
}

function profile(source: Partial<ReaderPreferences>): PdfProfile {
  return {
    ...flags(profileKeys, source),
    segmentNoteOpenGesture: source.segmentNoteOpenGesture === 'modifier' ? 'modifier' : 'single',
    pdfHoverPreviewSize: normalizePdfPreviewSize(source.pdfHoverPreviewSize),
    pdfHoverPreviewFontSize: normalizePdfPreviewFontSize(source.pdfHoverPreviewFontSize)
  };
}

function storedProfiles(candidate: ReaderPreferences['pdfProfiles']) {
  const result: ReaderPreferences['pdfProfiles'] = {};
  for (const mode of [...pdfModes, ...customModes({ pdfProfiles: candidate })]) {
    const data = candidate?.[mode];
    if (data && typeof data === 'object') result[mode] = profile(data);
  }
  return Object.keys(result).length ? result : undefined;
}

export function readingMode(preferences: ReaderPreferences): ReadingMode {
  return preferences.pdfMode ?? (preferences.hoverPreviewEnabled ? 'hover' : 'cards');
}

export function sideSentenceTranslationEnabled(preferences: ReaderPreferences) {
  return readingMode(preferences) === 'cards' && preferences.hoverPreviewShowTranslation &&
    preferences.pdfSentenceHoverEnabled && preferences.pdfSentenceHoverShowTranslation;
}

/** Side cards and custom plans support highlighting without a preview popup. */
export function canHighlightPdfRegion(preferences: ReaderPreferences) {
  const mode = readingMode(preferences);
  return preferences.hoverPreviewEnabled || mode === 'cards' || mode.startsWith('custom:');
}

export function reflowPreviewOf(preferences: ReaderPreferences) {
  return preferences.reflowPreview ?? flags(previewKeys, DEFAULT_READER_PREFERENCES);
}

export function resetPdfMode(preferences: ReaderPreferences, mode = readingMode(preferences)): ReaderPreferences {
  const defaults = profile(DEFAULT_READER_PREFERENCES);
  return { ...preferences, ...defaults, pdfMode: mode, hoverPreviewEnabled: mode === 'hover',
    segmentNoteOpenGesture: mode === 'cards' ? 'single' : 'modifier',
    ...(mode === 'focus' ? { showRegions: false, paperReferenceHoverEnabled: false, inlineAnnotationHoverEnabled: false } : {})
  };
}

export function withReadingMode(preferences: ReaderPreferences, mode: ReadingMode): ReaderPreferences {
  const previous = readingMode(preferences);
  if (mode === previous) return preferences;
  const profiles: NonNullable<ReaderPreferences["pdfProfiles"]> = { ...preferences.pdfProfiles, [previous]: profile(preferences) };
  return { ...preferences, ...(profiles[mode] ?? resetPdfMode(preferences, mode)), pdfMode: mode, pdfProfiles: profiles };
}

export type ReflowOriginalDisplay = 'hidden' | 'original' | 'sentences';

export function reflowDisplayOptions(preferences: ReaderPreferences) {
  const content = normalizeReflowComponentContent(preferences.reflowComponents.content)?.paragraph;
  const parsed = content?.parsed ?? preferences.reflowTranslationMode !== 'translation';
  const translation = content?.translation ?? preferences.reflowTranslationMode !== 'source';
  const translationView = content?.translationView ?? (preferences.reflowTranslationMode === 'sentences' ? 'sentences' : 'paragraph');
  return {
    original: !parsed ? 'hidden' : translationView === 'sentences' ? 'sentences' : 'original',
    translation,
  } as const;
}

export function withReflowDisplayOptions(preferences: ReaderPreferences, original: ReflowOriginalDisplay,
  translation: boolean): ReaderPreferences {
  const mode: ReaderPreferences['reflowTranslationMode'] = original === 'sentences' ? 'sentences'
    : original === 'hidden' ? 'translation' : translation ? 'bilingual' : 'source';
  return { ...preferences, reflowLayoutName: undefined, reflowTranslationMode: mode, reflowComponents: {
    ...preferences.reflowComponents,
    // Other component types inherit the language mode unless explicitly customized.
    content: { ...preferences.reflowComponents.content, paragraph: {
      ...preferences.reflowComponents.content?.paragraph, parsed: original !== 'hidden', translation,
      translationView: original === 'sentences' ? 'sentences' : 'paragraph',
    } },
  } };
}

export function withReflowTranslationMode(preferences: ReaderPreferences, mode: ReaderPreferences['reflowTranslationMode']): ReaderPreferences {
  return withReflowDisplayOptions(preferences, mode === 'translation' ? 'hidden' : mode === 'sentences' ? 'sentences' : 'original',
    mode !== 'source');
}

const READER_PREFERENCES_STORAGE_KEY = 'neuink.reader.preferences';

const DEFAULT_READER_PREFERENCES: ReaderPreferences = {

  autoGenerateFolds: false,
  readingLinkMode: 'scroll',
  openEntryPdfByDefault: true,
  autoTranslateTextSelection: false,
  closeSegmentOverlayOnBlankClick: true,
  closeSegmentOverlayOnSameSegmentClick: true,
  hoverPreviewEnabled: false,
  pdfSentenceHoverEnabled: true,
  pdfSentenceHoverShowOriginal: true,
  pdfSentenceHoverShowTranslation: true,
  pdfHoverPreviewFontSize: 100,
  pdfHoverPreviewSize: 100,
  hoverPreviewShowRegion: true,
  hoverPreviewShowOriginal: true,
  hoverPreviewShowNote: true,
  hoverPreviewShowAnnotation: true,
  inlineAnnotationHoverEnabled: true,
  paperReferenceHoverEnabled: true,
  hoverPreviewShowTranslation: true,
  segmentNoteOpenGesture: 'single',
  reflowNoteOpenGesture: 'single',
  reflowBackgroundColor: REFLOW_BACKGROUND_COLOR_DEFAULT,
  reflowComponents: DEFAULT_REFLOW_COMPONENT_PREFERENCES,
  reflowFontSize: REFLOW_FONT_SIZE_DEFAULT,
  reflowTranslationMode: 'source',
  reflowHoverSourceEnabled: false,
  showRegions: false,
  pageDisplayMode: 'single' as const,
  pageTurningMode: 'scroll',
};

export function readStoredReaderPreferences(): ReaderPreferences {
  if (typeof window === 'undefined') {
    return DEFAULT_READER_PREFERENCES;
  }

  try {
    const raw = window.localStorage.getItem(READER_PREFERENCES_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_READER_PREFERENCES;
    }

    return normalizeReaderPreferences(JSON.parse(raw));
  } catch {
    return DEFAULT_READER_PREFERENCES;
  }
}

export function persistReaderPreferences(preferences: ReaderPreferences) {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.setItem(
    READER_PREFERENCES_STORAGE_KEY,
    JSON.stringify(normalizeReaderPreferences(preferences))
  );
}

export function equalReaderPreferences(left: ReaderPreferences, right: ReaderPreferences) {
  return (
    readingMode(left) === readingMode(right) &&
    left.reflowLayoutName === right.reflowLayoutName &&
    JSON.stringify(left.reflowLayouts) === JSON.stringify(right.reflowLayouts) &&
    JSON.stringify(left.pdfProfiles) === JSON.stringify(right.pdfProfiles) &&
    JSON.stringify(reflowPreviewOf(left)) === JSON.stringify(reflowPreviewOf(right)) &&
    (left.autoGenerateFolds ?? false) === (right.autoGenerateFolds ?? false) &&
    (left.readingLinkMode ?? 'scroll') === (right.readingLinkMode ?? 'scroll') &&
    left.openEntryPdfByDefault === right.openEntryPdfByDefault &&
    left.autoTranslateTextSelection === right.autoTranslateTextSelection &&
    left.closeSegmentOverlayOnBlankClick === right.closeSegmentOverlayOnBlankClick &&
    left.closeSegmentOverlayOnSameSegmentClick ===
      right.closeSegmentOverlayOnSameSegmentClick &&
    left.hoverPreviewEnabled === right.hoverPreviewEnabled &&
    left.pdfSentenceHoverEnabled === right.pdfSentenceHoverEnabled &&
    left.pdfSentenceHoverShowOriginal === right.pdfSentenceHoverShowOriginal &&
    left.pdfSentenceHoverShowTranslation === right.pdfSentenceHoverShowTranslation &&
    left.pdfHoverPreviewFontSize === right.pdfHoverPreviewFontSize &&
    left.pdfHoverPreviewSize === right.pdfHoverPreviewSize &&
    left.hoverPreviewShowRegion === right.hoverPreviewShowRegion &&
    left.hoverPreviewShowOriginal === right.hoverPreviewShowOriginal &&
    left.hoverPreviewShowNote === right.hoverPreviewShowNote &&
    left.hoverPreviewShowAnnotation === right.hoverPreviewShowAnnotation &&
    left.inlineAnnotationHoverEnabled === right.inlineAnnotationHoverEnabled &&
    left.paperReferenceHoverEnabled === right.paperReferenceHoverEnabled &&
    left.hoverPreviewShowTranslation === right.hoverPreviewShowTranslation &&
    left.segmentNoteOpenGesture === right.segmentNoteOpenGesture &&
    (left.reflowNoteOpenGesture ?? left.segmentNoteOpenGesture) === (right.reflowNoteOpenGesture ?? right.segmentNoteOpenGesture) &&
    left.reflowBackgroundColor === right.reflowBackgroundColor &&
    equalReflowComponentPreferences(left.reflowComponents, right.reflowComponents) &&
    left.reflowFontSize === right.reflowFontSize &&
    left.reflowTranslationMode === right.reflowTranslationMode &&
    left.reflowHoverSourceEnabled === right.reflowHoverSourceEnabled &&
    left.showRegions === right.showRegions &&
    left.pageDisplayMode === right.pageDisplayMode &&
    (left.pageTurningMode ?? 'scroll') === (right.pageTurningMode ?? 'scroll')
  );
}

function normalizeReaderPreferences(value: unknown): ReaderPreferences {
  if (!value || typeof value !== 'object') {
    return DEFAULT_READER_PREFERENCES;
  }

  const candidate = value as Partial<ReaderPreferences>;

  const pdfProfiles = storedProfiles(candidate.pdfProfiles);
  const reflowLayouts = storedLayouts(candidate.reflowLayouts);
  return {
    reflowLayouts,
    reflowLayoutName: reflowLayouts?.find(layout => layout.name === candidate.reflowLayoutName)?.name,
    pdfMode: candidate.pdfMode && [...pdfModes, ...customModes({ pdfProfiles })].includes(candidate.pdfMode) ? candidate.pdfMode : undefined,
    pdfProfiles,
    reflowPreview: candidate.reflowPreview ? flags(previewKeys, candidate.reflowPreview) : undefined,
    autoGenerateFolds: candidate.autoGenerateFolds === true,
    readingLinkMode: candidate.readingLinkMode === 'click' ? 'click' : 'scroll',
    openEntryPdfByDefault:
      typeof candidate.openEntryPdfByDefault === 'boolean'
        ? candidate.openEntryPdfByDefault
        : DEFAULT_READER_PREFERENCES.openEntryPdfByDefault,
    autoTranslateTextSelection:
      typeof candidate.autoTranslateTextSelection === 'boolean'
        ? candidate.autoTranslateTextSelection
        : DEFAULT_READER_PREFERENCES.autoTranslateTextSelection,
    closeSegmentOverlayOnBlankClick:
      typeof candidate.closeSegmentOverlayOnBlankClick === 'boolean'
        ? candidate.closeSegmentOverlayOnBlankClick
        : DEFAULT_READER_PREFERENCES.closeSegmentOverlayOnBlankClick,
    closeSegmentOverlayOnSameSegmentClick:
      typeof candidate.closeSegmentOverlayOnSameSegmentClick === 'boolean'
        ? candidate.closeSegmentOverlayOnSameSegmentClick
        : DEFAULT_READER_PREFERENCES.closeSegmentOverlayOnSameSegmentClick,
    hoverPreviewEnabled:
      typeof candidate.hoverPreviewEnabled === 'boolean'
        ? candidate.hoverPreviewEnabled
        : DEFAULT_READER_PREFERENCES.hoverPreviewEnabled,
    pdfSentenceHoverEnabled:
      typeof candidate.pdfSentenceHoverEnabled === 'boolean'
        ? candidate.pdfSentenceHoverEnabled
        : DEFAULT_READER_PREFERENCES.pdfSentenceHoverEnabled,
    pdfSentenceHoverShowOriginal:
      typeof candidate.pdfSentenceHoverShowOriginal === 'boolean'
        ? candidate.pdfSentenceHoverShowOriginal
        : DEFAULT_READER_PREFERENCES.pdfSentenceHoverShowOriginal,
    pdfSentenceHoverShowTranslation:
      typeof candidate.pdfSentenceHoverShowTranslation === 'boolean'
        ? candidate.pdfSentenceHoverShowTranslation
        : DEFAULT_READER_PREFERENCES.pdfSentenceHoverShowTranslation,
    pdfHoverPreviewFontSize: normalizePdfPreviewFontSize(candidate.pdfHoverPreviewFontSize),
    pdfHoverPreviewSize: normalizePdfPreviewSize(candidate.pdfHoverPreviewSize),
    hoverPreviewShowRegion:
      typeof candidate.hoverPreviewShowRegion === 'boolean'
        ? candidate.hoverPreviewShowRegion
        : DEFAULT_READER_PREFERENCES.hoverPreviewShowRegion,
    hoverPreviewShowOriginal:
      typeof candidate.hoverPreviewShowOriginal === 'boolean'
        ? candidate.hoverPreviewShowOriginal
        : DEFAULT_READER_PREFERENCES.hoverPreviewShowOriginal,
    hoverPreviewShowNote:
      typeof candidate.hoverPreviewShowNote === 'boolean'
        ? candidate.hoverPreviewShowNote
        : DEFAULT_READER_PREFERENCES.hoverPreviewShowNote,
    hoverPreviewShowAnnotation:
      typeof candidate.hoverPreviewShowAnnotation === 'boolean'
        ? candidate.hoverPreviewShowAnnotation
        : DEFAULT_READER_PREFERENCES.hoverPreviewShowAnnotation,
    inlineAnnotationHoverEnabled:
      typeof candidate.inlineAnnotationHoverEnabled === 'boolean'
        ? candidate.inlineAnnotationHoverEnabled
        : candidate.hoverPreviewEnabled !== false && candidate.hoverPreviewShowAnnotation !== false,
    paperReferenceHoverEnabled:
      typeof candidate.paperReferenceHoverEnabled === 'boolean'
        ? candidate.paperReferenceHoverEnabled
        : DEFAULT_READER_PREFERENCES.paperReferenceHoverEnabled,
    hoverPreviewShowTranslation:
      typeof candidate.hoverPreviewShowTranslation === 'boolean'
        ? candidate.hoverPreviewShowTranslation
        : DEFAULT_READER_PREFERENCES.hoverPreviewShowTranslation,
    // Before the two views had independent settings, both followed the PDF gesture.
    reflowNoteOpenGesture: (candidate.reflowNoteOpenGesture ?? candidate.segmentNoteOpenGesture) === 'modifier' ? 'modifier' : 'single',
    segmentNoteOpenGesture: candidate.segmentNoteOpenGesture === 'modifier' ? 'modifier' : 'single',
    reflowBackgroundColor: normalizeReflowBackgroundColor(candidate.reflowBackgroundColor),
    reflowComponents: normalizeReflowComponentPreferences(candidate.reflowComponents),
    reflowFontSize: normalizeReflowFontSize(candidate.reflowFontSize),
    reflowTranslationMode:
      candidate.reflowTranslationMode === 'translation' || candidate.reflowTranslationMode === 'bilingual' || candidate.reflowTranslationMode === 'sentences'
        ? candidate.reflowTranslationMode
        : DEFAULT_READER_PREFERENCES.reflowTranslationMode,
    reflowHoverSourceEnabled:
      typeof candidate.reflowHoverSourceEnabled === 'boolean'
        ? candidate.reflowHoverSourceEnabled
        : DEFAULT_READER_PREFERENCES.reflowHoverSourceEnabled,
    showRegions:
      typeof candidate.showRegions === 'boolean'
        ? candidate.showRegions
        : DEFAULT_READER_PREFERENCES.showRegions,
    pageDisplayMode:
      candidate.pageDisplayMode === 'single' || candidate.pageDisplayMode === 'dual'
        ? candidate.pageDisplayMode
        : DEFAULT_READER_PREFERENCES.pageDisplayMode,
    pageTurningMode: candidate.pageTurningMode === 'book' ? 'book' : 'scroll',
  };
}

export function normalizeReflowFontSize(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return REFLOW_FONT_SIZE_DEFAULT;
  }

  return Math.min(
    REFLOW_FONT_SIZE_MAX,
    Math.max(REFLOW_FONT_SIZE_MIN, Math.round(value))
  );
}

export function normalizeReflowBackgroundColor(value: unknown) {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) {
    return REFLOW_BACKGROUND_COLOR_DEFAULT;
  }

  return value.toLowerCase();
}

export function reflowTextSizeScale(size: ReflowComponentTextSize) {
  if (typeof size === 'number') return Number.isFinite(size) ? Math.min(2, Math.max(0.5, size)) : 1;
  return size === 'small' ? 0.86 : size === 'large' ? 1.18 : 1;
}

function normalizeReflowComponentPreferences(value: unknown): ReflowComponentPreferences {
  const candidate = value && typeof value === 'object'
    ? value as Partial<ReflowComponentPreferences>
    : {};

  return {
    heading: normalizeTextComponent(candidate.heading, DEFAULT_REFLOW_COMPONENT_PREFERENCES.heading),
    ...(candidate.content ? { content: normalizeReflowComponentContent(candidate.content) } : {}),
    paragraph: normalizeTextComponent(candidate.paragraph, DEFAULT_REFLOW_COMPONENT_PREFERENCES.paragraph),
    list: normalizeTextComponent(candidate.list, DEFAULT_REFLOW_COMPONENT_PREFERENCES.list),
    table: normalizeTextComponent(candidate.table, DEFAULT_REFLOW_COMPONENT_PREFERENCES.table),
    math: normalizeTextComponent(candidate.math, DEFAULT_REFLOW_COMPONENT_PREFERENCES.math),
    code: normalizeTextComponent(candidate.code, DEFAULT_REFLOW_COMPONENT_PREFERENCES.code),
    supportingText: normalizeTextComponent(
      candidate.supportingText,
      DEFAULT_REFLOW_COMPONENT_PREFERENCES.supportingText
    ),
    figure: normalizeVisualComponent(candidate.figure, DEFAULT_REFLOW_COMPONENT_PREFERENCES.figure),
    chart: normalizeVisualComponent(candidate.chart, DEFAULT_REFLOW_COMPONENT_PREFERENCES.chart),
    diagramVisible:
      typeof candidate.diagramVisible === 'boolean'
        ? candidate.diagramVisible
        : DEFAULT_REFLOW_COMPONENT_PREFERENCES.diagramVisible,
    imageClickToOpen:
      typeof candidate.imageClickToOpen === 'boolean'
        ? candidate.imageClickToOpen
        : DEFAULT_REFLOW_COMPONENT_PREFERENCES.imageClickToOpen
  };
}

function normalizeTextComponent(
  value: unknown,
  fallback: ReflowTextComponentPreference
): ReflowTextComponentPreference {
  const candidate = value && typeof value === 'object'
    ? value as Partial<ReflowTextComponentPreference>
    : {};
  return {
    visible: typeof candidate.visible === 'boolean' ? candidate.visible : fallback.visible,
    size:
      typeof candidate.size === 'number' && Number.isFinite(candidate.size) ? Math.min(2, Math.max(0.5, candidate.size)) :
      candidate.size === 'small' || candidate.size === 'large'
        ? candidate.size
        : fallback.size
  };
}

function normalizeVisualComponent(
  value: unknown,
  fallback: ReflowVisualComponentPreference
): ReflowVisualComponentPreference {
  const candidate = value && typeof value === 'object'
    ? value as Partial<ReflowVisualComponentPreference>
    : {};
  return {
    visible: typeof candidate.visible === 'boolean' ? candidate.visible : fallback.visible,
    size:
      typeof candidate.size === 'number' && Number.isFinite(candidate.size) ? Math.min(2, Math.max(0.5, candidate.size)) :
      candidate.size === 'compact' ||
      candidate.size === 'large' ||
      candidate.size === 'full'
        ? candidate.size
        : fallback.size
  };
}

function equalReflowComponentPreferences(
  left: ReflowComponentPreferences,
  right: ReflowComponentPreferences
) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function reflowVisualSizeScale(size: ReflowVisualSize) {
  if (typeof size === 'number') return Number.isFinite(size) ? Math.min(2, Math.max(0.5, size)) : 1;
  return size === 'compact' ? 0.6 : size === 'large' ? 1.6 : size === 'full' ? 1.2 : 1;
}

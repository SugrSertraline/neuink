// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from 'vitest';

import { canHighlightPdfRegion, copyPdfMode, removePdfMode, readingMode, withReadingMode, equalReaderPreferences, persistReaderPreferences, readStoredReaderPreferences } from './readerPreferences';

beforeEach(() => window.localStorage.clear());

it('keeps automatic reading-detail generation disabled by default and persists an explicit choice', () => {
  const initial = readStoredReaderPreferences();
  expect(initial.autoGenerateFolds).toBe(false);
  persistReaderPreferences({ ...initial, autoGenerateFolds: true });
  expect(readStoredReaderPreferences().autoGenerateFolds).toBe(true);
  expect(equalReaderPreferences(initial, readStoredReaderPreferences())).toBe(false);
});

describe('reader preferences', () => {
  it('migrates the shared click gesture once, then keeps reflow independent of PDF plans', () => {
    localStorage.setItem('neuink.reader.preferences', JSON.stringify({ segmentNoteOpenGesture: 'modifier', pdfMode: 'hover' }));
    const old = readStoredReaderPreferences();
    expect(old.reflowNoteOpenGesture).toBe('modifier');
    const cards = withReadingMode(old, 'cards');
    expect(cards.segmentNoteOpenGesture).toBe('single');
    persistReaderPreferences(cards);
    expect(readStoredReaderPreferences().reflowNoteOpenGesture).toBe('modifier');
  });
  it('defaults to scroll linking, persists click linking and rejects invalid modes', () => {
    const original = readStoredReaderPreferences();
    expect(original.readingLinkMode).toBe('scroll');
    const changed = { ...original, readingLinkMode: 'click' as const };
    expect(equalReaderPreferences(original, changed)).toBe(false);
    persistReaderPreferences(changed); expect(readStoredReaderPreferences()).toEqual(changed);
    for (const value of [undefined, 'off', 0]) {
      localStorage.setItem('neuink.reader.preferences', JSON.stringify({ readingLinkMode: value }));
      expect(readStoredReaderPreferences().readingLinkMode).toBe('scroll');
    }
  });
  it('defaults to PDF opening with missing or invalid stored preferences', () => {
    expect(readStoredReaderPreferences().openEntryPdfByDefault).toBe(true);
    for (const stored of [{ hoverPreviewEnabled: false }, { openEntryPdfByDefault: 'false' }]) {
      window.localStorage.setItem('neuink.reader.preferences', JSON.stringify(stored));
      expect(readStoredReaderPreferences().openEntryPdfByDefault).toBe(true);
    }
  });
  it('persists either PDF opening choice and detects preference changes', () => {
    const original = readStoredReaderPreferences();
    const disabled = { ...original, openEntryPdfByDefault: false };
    expect(equalReaderPreferences(original, disabled)).toBe(false);
    persistReaderPreferences(disabled);
    expect(readStoredReaderPreferences()).toEqual(disabled);
    persistReaderPreferences(original);
    expect(readStoredReaderPreferences()).toEqual(original);
  });
  it('keeps existing readers in continuous mode and persists an explicit book choice', () => {
    window.localStorage.setItem('neuink.reader.preferences', JSON.stringify({pageDisplayMode:'dual'}));
    expect(readStoredReaderPreferences().pageTurningMode).toBe('scroll');
    persistReaderPreferences({...readStoredReaderPreferences(),pageTurningMode:'book'});
    expect(readStoredReaderPreferences().pageTurningMode).toBe('book');
    expect(readStoredReaderPreferences().pageDisplayMode).toBe('dual');
    window.localStorage.setItem('neuink.reader.preferences', JSON.stringify({pageTurningMode:'unknown'}));
    expect(readStoredReaderPreferences().pageTurningMode).toBe('scroll');
  });
  it('keeps automatic selection translation disabled for existing users', () => {
    window.localStorage.setItem(
      'neuink.reader.preferences',
      JSON.stringify({ hoverPreviewEnabled: false })
    );

    expect(readStoredReaderPreferences().autoTranslateTextSelection).toBe(false);
  });

  it('persists automatic selection translation', () => {
    const preferences = readStoredReaderPreferences();
    persistReaderPreferences({ ...preferences, autoTranslateTextSelection: true });

    expect(readStoredReaderPreferences().autoTranslateTextSelection).toBe(true);
  });

  it('enables sentence hover for existing readers and saves its separate choice', () => {
    window.localStorage.setItem('neuink.reader.preferences', JSON.stringify({ hoverPreviewEnabled: true }));
    const original = readStoredReaderPreferences();
    expect(original.pdfSentenceHoverEnabled).toBe(true);
    const disabled = { ...original, pdfSentenceHoverEnabled: false };
    expect(equalReaderPreferences(original, disabled)).toBe(false);
    persistReaderPreferences(disabled);
    expect(readStoredReaderPreferences().pdfSentenceHoverEnabled).toBe(false);
  });

  it('keeps sentence preview content independent of block preview', () => {
    window.localStorage.setItem('neuink.reader.preferences', JSON.stringify({ hoverPreviewEnabled: false }));
    const original = readStoredReaderPreferences();
    expect(original.pdfSentenceHoverShowOriginal).toBe(true);
    expect(original.pdfSentenceHoverShowTranslation).toBe(true);
    const translationOnly = { ...original, pdfSentenceHoverShowOriginal: false };
    expect(equalReaderPreferences(original, translationOnly)).toBe(false);
    persistReaderPreferences(translationOnly);
    expect(readStoredReaderPreferences()).toEqual(translationOnly);
  });

  it('migrates the old shared annotation hover choice, then persists independent choices', () => {
    window.localStorage.setItem('neuink.reader.preferences', JSON.stringify({
      hoverPreviewEnabled: true, hoverPreviewShowAnnotation: false,
    }));
    expect(readStoredReaderPreferences().inlineAnnotationHoverEnabled).toBe(false);
    window.localStorage.setItem('neuink.reader.preferences', JSON.stringify({
      hoverPreviewEnabled: false, hoverPreviewShowAnnotation: true,
    }));
    expect(readStoredReaderPreferences().inlineAnnotationHoverEnabled).toBe(false);

    const original = readStoredReaderPreferences();
    const inlineOnly = { ...original, inlineAnnotationHoverEnabled: true, hoverPreviewShowAnnotation: false };
    expect(equalReaderPreferences(original, inlineOnly)).toBe(false);
    persistReaderPreferences(inlineOnly);
    expect(readStoredReaderPreferences()).toEqual(inlineOnly);

    const segmentOnly = { ...inlineOnly, inlineAnnotationHoverEnabled: false, hoverPreviewShowAnnotation: true };
    persistReaderPreferences(segmentOnly);
    expect(readStoredReaderPreferences()).toEqual(segmentOnly);
  });
  it('keeps reference hover independent of PDF and annotation previews', () => {
    const original = readStoredReaderPreferences();
    const disabled = { ...original, hoverPreviewEnabled: false, inlineAnnotationHoverEnabled: false,
      paperReferenceHoverEnabled: false };
    persistReaderPreferences(disabled);
    expect(readStoredReaderPreferences()).toEqual(disabled);
    expect(equalReaderPreferences(original, disabled)).toBe(false);
    window.localStorage.setItem('neuink.reader.preferences', JSON.stringify({ hoverPreviewEnabled: false }));
    expect(readStoredReaderPreferences().paperReferenceHoverEnabled).toBe(true);
  });

  it('defaults pageDisplayMode to single', () => {
    expect(readStoredReaderPreferences().pageDisplayMode).toBe('single');
  });

  it('persists pageDisplayMode', () => {
    const preferences = readStoredReaderPreferences();
    persistReaderPreferences({ ...preferences, pageDisplayMode: 'dual' });

    expect(readStoredReaderPreferences().pageDisplayMode).toBe('dual');
  });

  it('rejects invalid pageDisplayMode values', () => {
    window.localStorage.setItem(
      'neuink.reader.preferences',
      JSON.stringify({ pageDisplayMode: 'triple' })
    );

    expect(readStoredReaderPreferences().pageDisplayMode).toBe('single');
  });

  it('normalizes pageDisplayMode from stored data', () => {
    window.localStorage.setItem(
      'neuink.reader.preferences',
      JSON.stringify({ pageDisplayMode: 'dual' })
    );

    expect(readStoredReaderPreferences().pageDisplayMode).toBe('dual');
  });

  it('persists PDF hover preview font and card sizes', () => {
    const preferences = readStoredReaderPreferences();
    persistReaderPreferences({
      ...preferences,
      pdfHoverPreviewFontSize: 113,
      pdfHoverPreviewSize: 97
    });

    const stored = readStoredReaderPreferences();
    expect(stored.pdfHoverPreviewFontSize).toBe(113);
    expect(stored.pdfHoverPreviewSize).toBe(97);
  });

  it('rejects invalid PDF hover preview sizes', () => {
    window.localStorage.setItem(
      'neuink.reader.preferences',
      JSON.stringify({
        pdfHoverPreviewFontSize: 'huge',
        pdfHoverPreviewSize: 'tiny'
      })
    );

    const stored = readStoredReaderPreferences();
    expect(stored.pdfHoverPreviewFontSize).toBe(100);
    expect(stored.pdfHoverPreviewSize).toBe(100);
  });

  it.each([
    ['small', 'compact', 85, 82], ['standard', 'standard', 100, 100], ['large', 'large', 120, 120],
    [NaN, Infinity, 100, 100], [-20, 500, 80, 160], [114.6, 87.2, 115, 87],
  ])('migrates and bounds stored preview preferences (%s, %s)', (font, card, expectedFont, expectedCard) => {
    window.localStorage.setItem('neuink.reader.preferences', JSON.stringify({ pdfHoverPreviewFontSize: font, pdfHoverPreviewSize: card }));
    expect(readStoredReaderPreferences()).toMatchObject({ pdfHoverPreviewFontSize: expectedFont, pdfHoverPreviewSize: expectedCard });
  });

  it('defaults reflow appearance to 16px text on a white background', () => {
    const preferences = readStoredReaderPreferences();

    expect(preferences.reflowFontSize).toBe(16);
    expect(preferences.reflowBackgroundColor).toBe('#ffffff');
  });

  it('persists reflow text size and background color', () => {
    const preferences = readStoredReaderPreferences();
    persistReaderPreferences({
      ...preferences,
      reflowFontSize: 20,
      reflowBackgroundColor: '#fff4dc'
    });

    const stored = readStoredReaderPreferences();
    expect(stored.reflowFontSize).toBe(20);
    expect(stored.reflowBackgroundColor).toBe('#fff4dc');
  });

  it('normalizes invalid reflow appearance values', () => {
    window.localStorage.setItem(
      'neuink.reader.preferences',
      JSON.stringify({ reflowFontSize: 99, reflowBackgroundColor: 'transparent' })
    );

    const stored = readStoredReaderPreferences();
    expect(stored.reflowFontSize).toBe(24);
    expect(stored.reflowBackgroundColor).toBe('#ffffff');
  });

  it('persists component-specific reflow display preferences', () => {
    const preferences = readStoredReaderPreferences();
    persistReaderPreferences({
      ...preferences,
      reflowComponents: {
        ...preferences.reflowComponents,
        chart: { visible: false, size: 'compact' },
        figure: { visible: true, size: 'full' },
        paragraph: { visible: true, size: 'large' },
        diagramVisible: false,
        imageClickToOpen: false
      }
    });

    const stored = readStoredReaderPreferences().reflowComponents;
    expect(stored.chart).toEqual({ visible: false, size: 'compact' });
    expect(stored.figure).toEqual({ visible: true, size: 'full' });
    expect(stored.paragraph).toEqual({ visible: true, size: 'large' });
    expect(stored.diagramVisible).toBe(false);
    expect(stored.imageClickToOpen).toBe(false);
  });

  it('repairs invalid component-specific reflow display preferences', () => {
    window.localStorage.setItem(
      'neuink.reader.preferences',
      JSON.stringify({
        reflowComponents: {
          heading: { visible: 'sometimes', size: 'huge' },
          figure: { visible: false, size: 'tiny' },
          diagramVisible: 'no'
        }
      })
    );

    const stored = readStoredReaderPreferences().reflowComponents;
    expect(stored.heading).toEqual({ visible: true, size: 'standard' });
    expect(stored.figure).toEqual({ visible: false, size: 'standard' });
    expect(stored.diagramVisible).toBe(true);
  });
});

it('persists independent PDF profiles while keeping reflow separate', () => {
  const initial = { ...readStoredReaderPreferences(), pdfHoverPreviewSize: 125 };
  const hover = { ...withReadingMode(initial, 'hover'), pdfHoverPreviewSize: 113, hoverPreviewEnabled: false };
  expect(readingMode(hover)).toBe('hover');
  const focus = withReadingMode(hover, 'focus');
  expect(equalReaderPreferences(hover, focus)).toBe(false);
  persistReaderPreferences(focus);
  const saved = readStoredReaderPreferences();
  expect(readingMode(saved)).toBe('focus');
  expect(saved.reflowComponents).toEqual(initial.reflowComponents);
  expect(withReadingMode(saved, 'hover')).toMatchObject({ pdfHoverPreviewSize: 113, hoverPreviewEnabled: false });
  expect(withReadingMode(saved, 'cards')).toMatchObject({ pdfHoverPreviewSize: 125, segmentNoteOpenGesture: 'single' });
});

it('keeps named PDF copies independent across switching, reload and removal', () => {
  const base = readStoredReaderPreferences();
  const copy = { ...copyPdfMode(base, '精读 A'), pdfHoverPreviewSize: 123 };
  persistReaderPreferences(withReadingMode(copy, 'cards'));
  const saved = readStoredReaderPreferences();
  expect(saved.pdfHoverPreviewSize).toBe(base.pdfHoverPreviewSize);
  const restored = withReadingMode(saved, 'custom:精读 A');
  expect(restored.pdfHoverPreviewSize).toBe(123);
  const removed = removePdfMode(restored, 'custom:精读 A');
  expect(removed.pdfProfiles?.['custom:精读 A']).toBeUndefined();
  expect(readingMode(removed)).toBe('cards');
});

it('preserves highlight-only behavior when copying a plan, switching and reopening', () => {
  const cards = withReadingMode(readStoredReaderPreferences(), 'cards');
  const custom = copyPdfMode(cards, '精读副本');
  persistReaderPreferences(withReadingMode(custom, 'focus'));
  const focus = readStoredReaderPreferences();
  expect(canHighlightPdfRegion(focus)).toBe(false);
  expect(copyPdfMode(focus, '安静').hoverPreviewShowRegion).toBe(false);
  const reopened = withReadingMode(focus, 'custom:精读副本');
  expect(canHighlightPdfRegion(reopened)).toBe(true);
  expect(reopened.hoverPreviewShowRegion).toBe(true);
  expect(reopened.hoverPreviewEnabled).toBe(false);
});

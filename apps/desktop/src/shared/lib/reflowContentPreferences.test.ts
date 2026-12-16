/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest';
import { readStoredReaderPreferences, persistReaderPreferences, reflowDisplayOptions, withReflowDisplayOptions, withReflowTranslationMode } from './readerPreferences';
import { resolveReflowContent } from './reflowContentPreferences';

beforeEach(() => localStorage.clear());
describe('reflow content preferences', () => {
  it.each(['source', 'translation', 'bilingual', 'sentences'] as const)('keeps visual defaults independent of the %s preset', mode => {
    expect(resolveReflowContent('heading', mode).image).toBe(false);
    for (const type of ['figure', 'table', 'chart'] as const) {
      expect(resolveReflowContent(type, mode)).toMatchObject({ image: true, parsed: false, translation: false });
      expect(resolveReflowContent(type, mode, { parsed: true }, { translation: true }))
        .toMatchObject({ image: true, parsed: type !== 'figure', translation: type !== 'figure' });
    }
  });
  it('keeps legacy sizes while defaulting images, tables and charts to the original', () => {
    localStorage.setItem('neuink.reader.preferences', JSON.stringify({ reflowComponents: { table: { visible: true, size: 'large' } } }));
    const preferences = readStoredReaderPreferences();
    expect(preferences.reflowComponents.table.size).toBe('large');
    for (const key of ['figure', 'table', 'chart'] as const) expect(resolveReflowContent(key, 'source', preferences.reflowComponents.content?.[key])).toMatchObject({ image: true, translation: false, parsed: false });
  });
  it('persists type-specific layers and sentence layout, discarding malformed fields', () => {
    localStorage.setItem('neuink.reader.preferences', JSON.stringify({ reflowComponents: { content: {
      figure: { original: false, parsed: true, translation: 'true' }, paragraph: { translation: true, translationView: 'sentences' }, alien: { parsed: true },
    } } }));
    const preferences = readStoredReaderPreferences();
    expect(preferences.reflowComponents.content).toEqual({ figure: { original: false, parsed: true }, paragraph: { translation: true, translationView: 'sentences' } });
    persistReaderPreferences(preferences);
    expect(readStoredReaderPreferences()).toEqual(preferences);
  });
  it('overrides only explicitly selected segment fields while inheriting subsequent type changes', () => {
    const result = resolveReflowContent('chart', 'source', { original: false, translation: true, parsed: true }, { parsed: false });
    expect(result).toMatchObject({ image: false, translation: true, parsed: false });
  });
  it('persists the fourth display mode without changing the original bilingual layout', () => {
    const preferences = readStoredReaderPreferences();
    persistReaderPreferences(withReflowTranslationMode(preferences, 'sentences'));
    expect(readStoredReaderPreferences().reflowTranslationMode).toBe('sentences');
    expect(resolveReflowContent('paragraph', 'sentences').translationView).toBe('sentences');
    expect(resolveReflowContent('paragraph', 'bilingual').translationView).toBe('paragraph');
    const bilingual = withReflowTranslationMode(readStoredReaderPreferences(), 'bilingual');
    expect(resolveReflowContent('paragraph', 'bilingual', bilingual.reflowComponents.content?.paragraph).translationView).toBe('paragraph');
  });
  it.each([
    ['hidden', false], ['hidden', true], ['original', false],
    ['original', true], ['sentences', false], ['sentences', true],
  ] as const)('persists original display %s and translation %s independently', (original, translation) => {
    const updated = withReflowDisplayOptions(readStoredReaderPreferences(), original, translation);
    persistReaderPreferences(updated);
    const restored = readStoredReaderPreferences();
    expect(reflowDisplayOptions(restored)).toEqual({ original, translation });
    const content = resolveReflowContent('paragraph', restored.reflowTranslationMode, restored.reflowComponents.content?.paragraph);
    expect(content.parsed).toBe(original !== 'hidden');
    expect(content.translation).toBe(translation);
    expect(content.translationView).toBe(original === 'sentences' ? 'sentences' : 'paragraph');
  });
  it('migrates legacy original flags by type without conflating images with parsed text', () => {
    expect(resolveReflowContent('paragraph', 'source', { original: false })).toMatchObject({ image: false, parsed: false });
    expect(resolveReflowContent('table', 'source', { original: true }, { image: false, parsed: true })).toMatchObject({ image: false, parsed: true });
    expect(resolveReflowContent('figure', 'source', { original: false }, { image: false, parsed: true })).toMatchObject({ image: true, parsed: false });
    expect(resolveReflowContent('paragraph', 'source', { image: true })).toMatchObject({ image: true, parsed: true });
  });
});

it('keeps customized figure and table settings when switching the paragraph layout', () => {
  const initial = readStoredReaderPreferences();
  const content = { figure: { image: false, parsed: true, translation: false }, table: { image: true, parsed: false } };
  const next = withReflowTranslationMode({ ...initial, reflowComponents: { ...initial.reflowComponents, content } }, 'sentences');
  expect(next.reflowComponents.content).toMatchObject(content);
  expect(reflowDisplayOptions(next)).toEqual({ original: 'sentences', translation: true });
});

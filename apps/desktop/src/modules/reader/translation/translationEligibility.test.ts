import { expect, it } from 'vitest';
import { hasTranslationText, preservesOriginalContent } from './translationEligibility';
it('preserves algorithms/code, tables, images and formulas but translates prose', () => {
  for (const type of ['code', 'table', 'figure', 'math'] as const) expect(preservesOriginalContent(type)).toBe(true);
  for (const type of ['paragraph', 'heading', 'list'] as const) expect(preservesOriginalContent(type)).toBe(false);
});

it('ignores invisible content and image-only blocks without losing captions or short text', () => {
  for (const text of ['', ' \n\u200b', '\u00a0\u2060\ufeff', '&#160; &nbsp;', '![figure](a.png)\n![](b.png)', '<img src="a.png">']) {
    expect(hasTranslationText(text)).toBe(false);
  }
  for (const text of ['图', 'x', 'β = 1', '![](a.png) Figure 1', '<img src="a.png"> 图注']) {
    expect(hasTranslationText(text)).toBe(true);
  }
});

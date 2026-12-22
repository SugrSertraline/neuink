import { placeTerms } from './CloudPlot';
import { expect, it } from 'vitest';
import { countPaperTerms, rankPaperTerms, type Passage } from './paperTerms';

const p = (text: string, segment_type: Passage['segment_type'] = 'paragraph'): Passage =>
  ({ text, segment_type, markdown: null });

it('counts only PDF prose, excluding keyword blocks, headers, math and references', () => {
  const counts = countPaperTerms([
    p('Keywords: hidden hidden'), p('关键词：忽略 忽略'), p('header header', 'page_header'),
    p('hidden hidden', 'math'), p('Index terms', 'heading'), p('hidden hidden'),
    p('Diffusion diffusion and attention. 神经网络 神经网络'), p('References', 'heading'),
    p('hidden hidden'),
  ]);
  expect(counts.get('diffusion')).toBe(2);
  expect(counts.has('hidden')).toBe(false);
  expect(counts.has('忽略')).toBe(false);
  expect(counts.has('header')).toBe(false);
  expect(counts.has('and')).toBe(false);
  expect([...counts.keys()].some(word => /[神经网络]/.test(word))).toBe(true);
});

it('merges repeated words across papers with exact source counts and a markdown fallback', () => {
  const ranked = rankPaperTerms(new Map([
    ['a', countPaperTerms([p('diffusion attention single')])],
    ['b', countPaperTerms([{ ...p(''), markdown: 'Attention diffusion diffusion' }])],
  ]));
  expect(ranked.map(t => [t.word, t.count])).toEqual([['diffusion', 3], ['attention', 2]]);
  expect(ranked[0].sources).toEqual([{ id: 'b', hits: 2 }, { id: 'a', hits: 1 }]);
});

it('sizes frequent words more prominently without overlapping other words', () => {
  const boxes = placeTerms(Array.from({ length: 32 }, (_, i) => ({
    word: i === 2 ? 'internationalization' : '模型' + i, count: 33 - i, sources: [],
  })));
  expect(boxes.length).toBeGreaterThan(10);
  expect(boxes[0].size).toBeGreaterThan(3 * boxes[boxes.length - 1].size);
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => {
    expect(Math.abs(a.x - b.x) * 2 >= a.w + b.w || Math.abs(a.y - b.y) * 2 >= a.h + b.h).toBe(true);
  }));
});

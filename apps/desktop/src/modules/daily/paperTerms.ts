/// <reference lib="es2022.intl" />
import type { SourceSegment } from '@/shared/types/domain';

export type Passage = Pick<SourceSegment, 'segment_type' | 'text' | 'markdown'>;
export type TermCounts = Map<string, number>;
const ignored = new Set((
  'the and are for with that this those these from into was were will would could should can may might has have had been being not also ' +
  'our their its his her they them she you your each which who when where what why how then than but all any one two three other more most ' +
  'there here some such between both over under through about first second only given due using used use based shown show shows see ' +
  'figure table fig results result paper study proposed method methods approach different respectively thus however therefore well ' +
  'after before during same while without compared further along across out per new following number values value obtain obtained ' +
  'https http www doi arxiv com org et al references abstract introduction keywords ' +
  '本文 我们 可以 通过 以及 对于 一种 进行 采用 基于 其中 这个 这些 一个 结果 表明 研究 方法 不同 具有 因此 主要 分别 所示 ' +
  '提出 使用 之间 由于 但是 可能 如果 需要 作为 得到 该文 此外 这样 相关 例如 说明 同时 发现 存在 设计 进一步 分析 参考文献 关键词'
).split(' '));

export function countPaperTerms(passages: Passage[]): TermCounts {
  const counts: TermCounts = new Map();
  const split = new Intl.Segmenter('zh', { granularity: 'word' });
  let skipKeywords = false;
  for (const part of passages) {
    if (part.segment_type !== 'heading' && part.segment_type !== 'paragraph') continue;
    const text = (part.text.trim() || part.markdown?.trim() || '').normalize('NFKC').replace(/^#+\s*/, '');
    if (/^(?:[\d.]+\s*)?(?:references|bibliography|参考文献|引用文献)\s*[:.]?$/i.test(text)) break;
    if (/^(?:key\s*words?|index terms|关键词|关键字)\s*:?\s*$/i.test(text)) { skipKeywords = true; continue; }
    if (part.segment_type === 'heading') { skipKeywords = false; continue; }
    if (skipKeywords) { skipKeywords = false; continue; }
    for (const line of text.split(/\r?\n/)) {
      if (/^\s*(?:key\s*words?\b|index terms\b|关键词|关键字)/i.test(line)) continue;
      const clean = line.split(/(?:\bkey\s*words?\b|\bindex terms\b|关键词|关键字)\s*[:—–]/i, 1)[0].replace(/https?:\/\/\S+|\S+@\S+|\$[^$]*\$/gi, ' ');
      for (const { segment, isWordLike } of split.segment(clean)) {
        if (!isWordLike || segment.length < 2 || segment.length > 30) continue;
        if (!/^(?:\p{Script=Han}{2,10}|[a-zA-Z][a-zA-Z0-9]{2,}|[A-Z]{2})$/u.test(segment)) continue;
        const word = segment.toLowerCase();
        if (ignored.has(word)) continue;
        counts.set(word, (counts.get(word) ?? 0) + 1);
      }
    }
  }
  return counts;
}

export function rankPaperTerms(papers: Map<string, TermCounts>) {
  const totals = new Map<string, number>();
  for (const counts of papers.values()) {
    for (const [word, count] of counts) totals.set(word, (totals.get(word) ?? 0) + count);
  }
  return [...totals].filter(([, count]) => count >= 2)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, 32)
    .map(([word, count]) => ({ word, count, sources: [...papers].flatMap(([id, counts]) =>
      counts.has(word) ? [{ id, hits: counts.get(word)! }] : []).sort((a, b) => b.hits - a.hits) }));
}

export type SourceQuoteMatch = 'unique' | 'multiple' | 'missing';

const lineEndHyphen = /([A-Za-z])-[^\S\r\n]*\r?\n[^\S\r\n]*(?=[A-Za-z])/g;
const whitespace = (text: string) => text.replace(/\s+/g, ' ').trim();
const canonical = (text: string) => text.normalize('NFC').replace(/[\uFB00-\uFB06]/g, ligature => ligature.normalize('NFKC'));

// Recognize code and math before interpreting any markup inside them.
const markdownTokens = new RegExp([
  /(?:^|\n)[ \t]*(?<fence>```+|~~~+)[^\n]*\n(?<block>[\s\S]*?)\n[ \t]*\k<fence>[ \t]*(?=\n|$)/.source,
  /(?<!`)(?<ticks>`+)(?!`)(?<code>[^\n]+?)(?<!`)\k<ticks>(?!`)/.source,
  /\$\$[\s\S]+?\$\$|\$[^$\n]+\$/.source,
  /!?\[(?<label>[^\]\n]+)\]\((?:[^()\n]|\([^()\n]*\))*\)/.source,
  /^[ \t]*(?:>[ \t]*|#{1,6}[ \t]+|[-+*][ \t]+|\d+[.)][ \t]+)+/.source,
  /(?<mark>\*{1,3}|(?<![\p{L}\p{N}_])_{1,3})(?=\S)(?<emphasis>[^\n]*?\S)\k<mark>(?![\p{L}\p{N}*_])/u.source,
].join('|'), 'gmu');

function stripMarkdown(text: string): string {
  let plain = '', offset = 0;
  for (const match of text.matchAll(markdownTokens)) {
    const { block, code, label, emphasis } = match.groups!;
    plain += text.slice(offset, match.index);
    if (block !== undefined) plain += `\n${block}\n`;
    else if (code !== undefined) plain += code;
    else if (label !== undefined || emphasis !== undefined) plain += stripMarkdown(label ?? emphasis);
    else if (match[0].startsWith('$')) plain += match[0];
    offset = match.index + match[0].length;
  }
  return plain + text.slice(offset);
}

export function normalizeSourceQuote(text: string, fallback = false): string {
  const plain = canonical(stripMarkdown(text));
  const joined = plain.replace(lineEndHyphen, fallback ? '$1' : '$1-');
  return whitespace(fallback ? joined.replace(/[\u{1D400}-\u{1D7FF}]/gu, symbol => symbol.normalize('NFKC')) : joined);
}

function countMatches(text: string, quote: string): SourceQuoteMatch {
  if (!quote) return 'missing';
  const start = text.indexOf(quote);
  if (start < 0) return 'missing';
  return text.indexOf(quote, start + 1) < 0 ? 'unique' : 'multiple';
}

export function sourceQuoteMatch(segmentText: string, quote: string, { legacyPrefix = true } = {}): SourceQuoteMatch {
  const exact = countMatches(normalizeSourceQuote(segmentText), normalizeSourceQuote(quote));
  if (exact !== 'missing') return exact;
  const fallback = countMatches(normalizeSourceQuote(segmentText, true), normalizeSourceQuote(quote, true));
  if (fallback !== 'missing') return fallback;

  // Old scans recorded the first 240 Unicode characters before stripping Markdown.
  // Require the actual compacted raw prefix when truncation cut a markup token.
  const compact = whitespace(canonical(segmentText));
  const excerpt = whitespace(canonical(quote));
  return legacyPrefix && Array.from(quote).length === 240 && compact.startsWith(excerpt)
    ? countMatches(compact, excerpt) : 'missing';
}

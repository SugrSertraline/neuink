import { expect, it } from 'vitest';
import { normalizeSourceQuote, sourceQuoteMatch } from './sourceQuoteMatch';

it.each([
  ['Introduction. Chosen phrase. Conclusion.', 'Chosen phrase', 'unique'],
  ['Chosen phrase, then chosen phrase, then Chosen phrase.', 'Chosen phrase', 'multiple'],
  ['banana', 'ana', 'multiple'],
  ['', 'Chosen phrase', 'missing'],
  ['Source text', '  ', 'missing'],
  ['> ## A **bold** and _italic_ label with `value` and [visible text](https://example.test).\n- A list line', 'A bold and italic label with value and visible text. A list line', 'unique'],
  ['The ﬂow remains efﬁcient.', 'flow remains efficient', 'unique'],
  ['The cafe\u0301 is open.', 'café', 'unique'],
  ['A self-\nattention layer', 'self-attention', 'unique'],
  ['A self-attention layer', 'selfattention', 'missing'],
  ['An archi-\ntecture for training', 'architecture', 'unique'],
  ['The quantity $x²$ is retained', 'x2', 'missing'],
  ['Step ① is skipped', 'Step 1', 'missing'],
  ['The value $𝑥$ is retained', '$x$', 'unique'],
  ['Plain x = 1 and mathematical 𝑥 = 1', 'x =', 'unique'],
])('matches %s against %s as %s', (text, quote, status) => {
  expect(sourceQuoteMatch(text, quote)).toBe(status);
});

it('retains formula contents and code operations', () => {
  expect(normalizeSourceQuote('Math $v_{i*j}$ and `x ** y`')).toBe('Math $v_{i*j}$ and x ** y');
  expect(normalizeSourceQuote('```js\nconst a = "**value**";\n```')).toBe('const a = "**value**";');
});

it.each(['**', '[', '`'])('accepts only a legacy raw prefix clipped inside %s markup', marker => {
  const tail = marker === '[' ? ' label](https://example.test)' : marker;
  const complete = 'a'.repeat(238) + ' ' + marker + 'visible content' + tail + ' after';
  const excerpt = complete.slice(0, 240);
  expect(sourceQuoteMatch(complete, excerpt)).toBe('unique');
  expect(sourceQuoteMatch(complete, excerpt, { legacyPrefix: false })).toBe('missing');
  expect(sourceQuoteMatch('unrelated ' + complete, excerpt)).toBe('missing');
});

it('recognizes an old excerpt whose 240th character was a space inside markup', () => {
  const complete = '**' + 'a'.repeat(237) + ' ' + 'continued emphasis**';
  expect(sourceQuoteMatch(complete, complete.slice(0, 240))).toBe('unique');
});

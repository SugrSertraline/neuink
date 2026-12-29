import { expect, it } from 'vitest';
import { combineNotes, noteBlocks } from './noteMergeBlocks';

it.each([
  ['ab\ncd', 'ab\n'],
  ['a\r\nb\r\n', 'a\nb\n'],
  ['\n', ''],
  ['a', 'a\n'],
  ['', '插入\n\n正文\n'],
  ['a\nb\nc\n', 'a\n\nb\nc'],
  ['x'.repeat(520000), 'y'],
])('round trips the exact text of both sides', (left, right) => {
  const blocks = noteBlocks(left, right);
  expect(combineNotes(blocks, { start: 'left', parts: {} })).toBe(left);
  expect(combineNotes(blocks, { start: 'right', parts: {} })).toBe(right);
});

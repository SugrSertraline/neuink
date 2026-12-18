import { describe, expect, it } from 'vitest';
import { blockNoteConnector } from './blockNoteConnector';
const block = { left: 200, right: 400, top: 200, bottom: 400 };
describe('block note facing edge', () => {
  it('changes the outgoing edge when dragged across the source', () => {
    expect(blockNoteConnector({ left: 0, right: 100, top: 220, bottom: 320 }, block)?.side).toBe('right');
    expect(blockNoteConnector({ left: 500, right: 600, top: 220, bottom: 320 }, block)?.side).toBe('left');
  });
  it('uses vertical edges above and below the source', () => {
    expect(blockNoteConnector({ left: 220, right: 320, top: 0, bottom: 100 }, block)?.side).toBe('bottom');
    expect(blockNoteConnector({ left: 220, right: 320, top: 500, bottom: 600 }, block)?.side).toBe('top');
  });
  it('does not draw a line through overlapping content', () => {
    expect(blockNoteConnector(block, block)).toBeNull();
  });
});

it('bends the arrow even when the note and text share a center line', () => {
  const result = blockNoteConnector({ left: 0, right: 100, top: 250, bottom: 350 }, block);
  expect(result?.path).toMatch(/^M 100 300 C .* L 189 300$/);
  expect(result?.path.match(/\d+(?:\.\d+)?/g)?.some((v, i) => i % 2 && Number(v) < 280)).toBe(true);
  expect(result?.bar).toBe('M 195 202 L 195 398');
});

it('leaves the head a straight approach before a mirrored stop for steep arrows', () => {
  const left = blockNoteConnector({ left: 0, right: 144, top: 0, bottom: 80 }, block);
  const right = blockNoteConnector({ left: 456, right: 620, top: 0, bottom: 80 }, block);
  expect(left?.path).toMatch(/173 300 L 189 300$/);
  expect(right?.path).toMatch(/427 300 L 411 300$/);
  expect(right?.bar).toBe('M 405 202 L 405 398');
});

it('fits a narrow gutter, limits the stop to the source height, and skips touching edges', () => {
  const small = { ...block, bottom: 216 };
  const note = { left: 0, right: 176, top: 0, bottom: 40 };
  expect(blockNoteConnector(note, small)?.path).toMatch(/L 192 208$/);
  expect(blockNoteConnector(note, small)?.bar).toMatch(/^M [\d.]+ 200 L [\d.]+ 216$/);
  expect(blockNoteConnector({ ...note, right: 200 }, small)).toBeNull();
});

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
  expect(result?.path).toBe('M 100 300 C 150 276, 150 276, 200 300');
});

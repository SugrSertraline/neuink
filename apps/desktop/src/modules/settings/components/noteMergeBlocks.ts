import { buildNoteReviewDiff } from '@/modules/assistant/review/noteReviewDiff';

export type NoteSide = 'left' | 'right';
export type NoteBlock = {
  id: number;
  left: string;
  right: string;
  leftLine: number;
  rightLine: number;
  context: boolean;
};

// Use the existing bounded diff but match complete lines including the exact
// line endings. Joining selected blocks must never insert or remove a newline.
export function noteBlocks(left: string, right: string): NoteBlock[] {
  const whole = () => [{ id: 0, left, right, leftLine: 1, rightLine: 1, context: left === right }];
  if (left.length + right.length > 512_000) return whole();
  const split = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const a = split(left), b = split(right);
  if (a.length + b.length > 12000) return whole();
  const tokens = new Map<string, number>();
  function encode(lines: string[]) {
    return lines.map(line => {
      if (!tokens.has(line)) tokens.set(line, tokens.size);
      return tokens.get(line);
    }).join('\n');
  }
  const diff = buildNoteReviewDiff(encode(a), encode(b));
  if (diff.length > 300) return whole();
  let x = 0, y = 0;
  return diff.map((part, id) => {
    const n = part.kind === 'context' ? part.text.split('\n').length : 0;
    const nextX = x + (part.kind === 'context' ? n : part.beforeCount);
    const nextY = y + (part.kind === 'context' ? n : part.afterCount);
    const block = {
      id, left: a.slice(x, nextX).join(''), right: b.slice(y, nextY).join(''),
      leftLine: x + 1, rightLine: y + 1, context: part.kind === 'context',
    };
    x = nextX;
    y = nextY;
    return block;
  });
}

export type NoteChoices = { start: NoteSide; parts: Partial<Record<number, NoteSide>> };
export function combineNotes(blocks: NoteBlock[], choices: NoteChoices) {
  return blocks.map(block => block[choices.parts[block.id] ?? choices.start]).join('');
}

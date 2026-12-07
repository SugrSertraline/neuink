import type { IdeationState, PaperCard, IdeationDraft, IdeationDraftSnapshot } from '@/shared/ipc/ideationApi';
import type { IdeationUpdate } from './ideationUtils';
import { sameIdeationData } from './sameIdeationData';

// Match the draft limits at the workspace IPC boundary.
export const maxDraftCards = 300;
export const maxDraftRelations = 600;

type CardContent = Pick<PaperCard, 'kind' | 'title' | 'body'>;
export function samePaperCardContent(a: CardContent, b: CardContent) {
  return a.kind === b.kind && a.title === b.title && a.body === b.body;
}

export function removePaperCard(state: IdeationState, cardId: string): IdeationState {
  const nodes = new Set(state.placements.filter(node => node.card_id === cardId).map(node => node.id));
  return { ...state, cards: state.cards.filter(card => card.id !== cardId), placements: state.placements.filter(node => !nodes.has(node.id)), links: state.links?.filter(link => !nodes.has(link.from) && !nodes.has(link.to)) };
}

export function upsertPaperCard(state: IdeationState, card: PaperCard): IdeationState {
  return { ...state, cards: state.cards.some(item => item.id === card.id)
    ? state.cards.map(item => item.id === card.id ? card : item) : [...state.cards, card] };
}

export function reviewPaperCard(state: IdeationState, card: PaperCard): IdeationState {
  const existing = state.cards.find(item => item.id === card.id);
  return upsertPaperCard(state, { ...(existing ?? card), origin: 'ai_reviewed' });
}

export function changeDraftCard(draft: IdeationDraft, cardId: string, replacement: PaperCard | null): IdeationDraft {
  if (!replacement) return removeDraftCards(draft, new Set([cardId]));
  return { ...draft, cards: draft.cards.map(card => card.id === cardId ? replacement : card) };
}

export function removeDraftCards(draft: IdeationDraft, ids: ReadonlySet<string>): IdeationDraft {
  return { ...draft, cards: draft.cards.filter(card => !ids.has(card.id)),
    relations: draft.relations?.filter(link => !ids.has(link.from) && !ids.has(link.to)) };
}

export async function clearDraftShadows(
  updateDraft: (entryId: string, change: (snapshot: IdeationDraftSnapshot) => IdeationDraft | null) => Promise<IdeationDraftSnapshot>,
  entryId: string,
  ids: ReadonlySet<string>,
) {
  return updateDraft(entryId, ({ draft }) => draft?.cards.some(card => ids.has(card.id)) ? removeDraftCards(draft, ids) : null);
}

export const draftCleanupNotice = '卡片已确认入库，旧草稿清理失败，不影响使用。';

function undoRows<T extends { id: string }>(current: T[], before: T[], after: T[]): T[] {
  const oldRows = new Map(before.map(row => [row.id, row]));
  const written = new Map(after.map(row => [row.id, row]));
  const currentIds = new Set(current.map(row => row.id));
  const restored = current.flatMap(row => {
    const previous = oldRows.get(row.id);
    if (!sameIdeationData(row, written.get(row.id)) || sameIdeationData(previous, row)) return [row];
    return previous ? [previous] : [];
  });
  before.forEach((row, index) => {
    if (!written.has(row.id) && !currentIds.has(row.id)) restored.splice(index, 0, row);
  });
  return restored;
}

/** Roll back only the rows still bearing this operation's optimistic change. */
export async function savePaperCardChange(update: IdeationUpdate, save: () => Promise<boolean>, change: Parameters<IdeationUpdate>[0]) {
  const undo: Parameters<IdeationUpdate>[0][] = [];
  update(current => {
    const next = change(current);
    if (!sameIdeationData(current, next)) {
      undo.push(latest => {
        const cards = undoRows(latest.cards, current.cards, next.cards);
        const cardIds = new Set(cards.map(card => card.id));
        const removedCards = new Set(latest.cards.filter(card => !cardIds.has(card.id)).map(card => card.id));
        const placements = undoRows(latest.placements, current.placements, next.placements).filter(node => !removedCards.has(node.card_id));
        const nodeIds = new Set(placements.map(node => node.id));
        const removedNodes = new Set(latest.placements.filter(node => !nodeIds.has(node.id)).map(node => node.id));
        const links = latest.links || current.links || next.links
          ? undoRows(latest.links ?? [], current.links ?? [], next.links ?? []).filter(link => !removedNodes.has(link.from) && !removedNodes.has(link.to))
          : undefined;
        return { ...latest, cards, placements, links };
      });
    }
    return next;
  });
  if (await save()) return;
  undo.forEach(rollback => update(rollback));
  throw new Error('卡片库保存失败');
}

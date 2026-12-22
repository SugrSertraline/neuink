import type {
  AssistantComposerSnapshot,
  AssistantContextItem
} from '@/shared/types/assistant';

export function orderedAssistantContextItems(
  items: AssistantContextItem[],
  snapshot: AssistantComposerSnapshot
) {
  const itemById = new Map(items.map((item) => [item.id, item]));
  const ordered: AssistantContextItem[] = [];
  const seen = new Set<string>();
  const add = (item: AssistantContextItem | undefined) => {
    if (!item || seen.has(item.id)) return;
    seen.add(item.id);
    ordered.push({ ...item });
  };

  for (const mention of snapshot.mentions) add(itemById.get(mention.id));
  for (const item of items) add(item);
  return ordered;
}

export function externalAssistantContextItems(
  items: AssistantContextItem[],
  snapshot: AssistantComposerSnapshot
) {
  const inlineIds = new Set(snapshot.mentions.map((mention) => mention.id));
  return items.filter((item) => !inlineIds.has(item.id));
}

export function hasPersistableAssistantContext(
  items: AssistantContextItem[],
  snapshot?: AssistantComposerSnapshot | null
) {
  return items.length > 0 || (snapshot?.mentions.length ?? 0) > 0 || snapshot?.executionMode === 'plan';
}

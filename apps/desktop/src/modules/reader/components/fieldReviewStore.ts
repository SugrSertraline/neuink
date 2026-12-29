import type { FieldSuggestion } from '@/modules/library/components/aiFieldCompletion';

export type FieldReview = {
  state: 'pending' | 'empty' | 'confirmed';
  rows: FieldSuggestion[];
  notice?: string;
  canonical?: string;
  dismissed?: boolean;
};

const changes = new EventTarget();
const fallback = new Map<string, FieldReview>();

// Each paper has its own record. Opening a tab never scans the whole library.
export const fieldReviewKey = (root: string, id: string, hash?: string | null) =>
  'neuink.paperFields.v1:' + JSON.stringify([root, id, hash || null]);

export function readFieldReview(key: string): FieldReview | null {
  const cached = fallback.get(key);
  if (cached) return cached;
  try {
    const item = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!item || !['pending', 'empty', 'confirmed'].includes(item.state) || !Array.isArray(item.rows)) return null;
    if (!item.rows.every((row: FieldSuggestion) => row && typeof row.name === 'string' &&
      typeof row.value === 'string' && typeof row.quote === 'string')) return null;
    return item;
  } catch { return null; }
}

export function saveFieldReview(key: string, review: FieldReview) {
  let durable = true;
  try {
    localStorage.setItem(key, JSON.stringify(review));
    fallback.delete(key);
  } catch {
    fallback.set(key, review);
    durable = false;
  }
  changes.dispatchEvent(new CustomEvent(key, { detail: review }));
  return durable;
}

export function subscribeFieldReview(key: string, update: (review: FieldReview) => void) {
  const listener = (event: Event) => update((event as CustomEvent<FieldReview>).detail);
  changes.addEventListener(key, listener);
  return () => changes.removeEventListener(key, listener);
}

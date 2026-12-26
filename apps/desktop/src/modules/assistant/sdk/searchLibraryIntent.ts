import { asObject, isPlainObject, optionalString } from './toolValues';

const SEARCH_LIBRARY_QUESTION_LIMIT = 240;

/** Top-level `question`, or a stable question synthesized from `planned_tasks`. */
export function resolveSearchLibraryQuestion(input: unknown): string {
  const object = asObject(input);
  const explicit = optionalString(object.question);
  if (explicit) return explicit;
  const questions = (Array.isArray(object.planned_tasks) ? object.planned_tasks : []).flatMap((entry) => {
    const question = optionalString(asObject(entry).question);
    return question ? [question] : [];
  });
  if (questions.length === 0) {
    throw new Error('question is required (or provide non-empty planned_tasks).');
  }
  if (questions.length === 1) return questions[0];
  const joined = questions.slice(0, 3).join('；');
  return joined.length > SEARCH_LIBRARY_QUESTION_LIMIT
    ? joined.slice(0, SEARCH_LIBRARY_QUESTION_LIMIT)
    : joined;
}

/**
 * Explicit entry targets supplied by a search_library call.
 * Returns null when a target field is malformed, so callers cannot claim coverage.
 */
export function searchLibraryExplicitTargets(input: unknown): Set<string> | null {
  const object = asObject(input);
  const targets = new Set<string>();
  const readField = (value: unknown) => {
    if (value === undefined) return true;
    if (!Array.isArray(value)) return false;
    for (const item of value) {
      if (typeof item !== 'string' || !item.trim()) return false;
      targets.add(item.trim());
    }
    return true;
  };
  if (!readField(object.scope_entry_ids) || !readField(object.target_entry_ids)) return null;
  if (object.planned_tasks !== undefined) {
    if (!Array.isArray(object.planned_tasks)) return null;
    for (const task of object.planned_tasks) {
      if (!isPlainObject(task)) return null;
      if (!readField(task.target_entry_ids)) return null;
    }
  }
  return targets;
}

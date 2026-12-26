import type { AssistantToolTraceEvent } from '@/shared/ipc/assistantApi';
import { resolveSearchLibraryQuestion, searchLibraryExplicitTargets } from './searchLibraryIntent';
import { asObject, isPlainObject, optionalString } from './toolValues';

export const CORRECTED_INVALID_ARGUMENT_SUMMARY = '调用参数已纠正，后续调用已成功。';

const PDF_TOOL_SUFFIXES = ['read_pdf_pages', 'search_pdf_text'] as const;
const SEMANTIC_FIELDS = new Set([
  'question', 'query', 'instruction', 'title', 'kind', 'action', 'target', 'url', 'mode'
]);
const IGNORED_ID_NAMESPACES = new Set([
  'tool_call', 'call', 'request', 'run', 'conversation', 'session', 'thread', 'root', 'message'
]);

type OperationIdentity = {
  ids: Map<string, Set<string>>;
  semantics: Map<string, string>;
};

function normalizeKey(key: string) {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

function idNamespace(key: string): string | undefined {
  let normalized = normalizeKey(key);
  normalized = normalized.replace(/^(?:target_|scope_|selected_)/, '');
  const match = /^(?:(.+?)_)?(id|ids|uid|uids)$/.exec(normalized);
  if (!match) return undefined;
  const namespace = match[1] ?? 'id';
  return IGNORED_ID_NAMESPACES.has(namespace) ? undefined : namespace;
}

function idValues(value: unknown): string[] | null {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : null;
  if (typeof value === 'number' && Number.isFinite(value)) return [String(value)];
  if (!Array.isArray(value)) return null;
  const values: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim()) return null;
    values.push(item.trim());
  }
  return values.length > 0 ? values : null;
}

function stableValue(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value.trim());
  if (Array.isArray(value)) return `[${value.map(stableValue).join(',')}]`;
  if (isPlainObject(value)) {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableValue(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? String(value);
}

function identityFromInput(input: unknown, strictIds: boolean): OperationIdentity | null {
  const object = asObject(input);
  const identity: OperationIdentity = { ids: new Map(), semantics: new Map() };
  for (const [key, value] of Object.entries(object)) {
    const namespace = idNamespace(key);
    if (namespace) {
      const values = idValues(value);
      if (!values) {
        if (strictIds) return null;
        continue;
      }
      const tokens = identity.ids.get(namespace) ?? new Set<string>();
      for (const token of values) tokens.add(token);
      identity.ids.set(namespace, tokens);
      continue;
    }
    const field = normalizeKey(key);
    if (SEMANTIC_FIELDS.has(field)) identity.semantics.set(field, stableValue(value));
  }
  return identity.ids.size > 0 || identity.semantics.size > 0 ? identity : null;
}

/**
 * Tool events record the model-facing input; MCP successes wrap their arguments after
 * host normalization. Unwrap only that success wrapper before comparing operation identity.
 */
function successInput(toolName: string, input: unknown): unknown {
  const object = asObject(input);
  if (toolName.startsWith('mcp.') && typeof object.tool_name === 'string' && isPlainObject(object.args)) {
    return object.args;
  }
  return object;
}

function isPdfToolName(toolName: string) {
  return PDF_TOOL_SUFFIXES.some(suffix => toolName.endsWith(suffix));
}

function searchLibraryRetryCovers(failed: AssistantToolTraceEvent, succeeded: AssistantToolTraceEvent): boolean {
  let question: string;
  try {
    question = resolveSearchLibraryQuestion(failed.input);
  } catch {
    return false;
  }
  const succeededQuestion = optionalString(asObject(succeeded.input).question);
  if (!succeededQuestion || succeededQuestion !== question) return false;
  const targets = searchLibraryExplicitTargets(failed.input);
  if (targets === null) return false;
  // Explicit targets need evidence; a targetless search is identified by its question.
  if (targets.size === 0) return true;
  const covered = new Set<string>();
  for (const source of succeeded.sources ?? []) {
    if (typeof (source as { entry_id?: unknown }).entry_id === 'string') {
      covered.add((source as { entry_id: string }).entry_id);
    }
  }
  return [...targets].every(target => covered.has(target));
}

/**
 * A corrected retry must cover the failed call's target IDs and primary intent fields.
 * Tools without comparable identity are left unrecovered instead of guessing completion.
 */
function genericRetryCovers(failed: AssistantToolTraceEvent, succeeded: AssistantToolTraceEvent): boolean {
  const failure = identityFromInput(failed.input, true);
  if (!failure) return false;
  const success = identityFromInput(successInput(failed.toolName, succeeded.input), false);
  if (!success) return false;
  for (const [field, value] of failure.semantics) {
    if (success.semantics.get(field) !== value) return false;
  }
  for (const [namespace, tokens] of failure.ids) {
    const covered = success.ids.get(namespace);
    if (!covered || ![...tokens].every(token => covered.has(token))) return false;
  }
  return true;
}

function retryCovers(failed: AssistantToolTraceEvent, succeeded: AssistantToolTraceEvent): boolean {
  if (failed.toolName === 'search_library') return searchLibraryRetryCovers(failed, succeeded);
  // read_pdf_pages coverage needs the existing page-level audit; an arbitrary later read
  // of the same entry does not prove that the rejected page range was scanned.
  if (isPdfToolName(failed.toolName)) return false;
  return genericRetryCovers(failed, succeeded);
}

/**
 * A schema-rejected call never executes. Mark it corrected only when a later success of
 * the same tool covers the failed call's operation identity. The rejected attempt stays
 * in the trace; PDF coverage remains governed by the page-aware audit, not this matcher.
 */
export function recoverCorrectedInvalidArgumentRetries(events: readonly AssistantToolTraceEvent[]): AssistantToolTraceEvent[] {
  return events.map((event, index) => {
    if (event.status !== 'error' || event.recovered || event.failureCode !== 'TOOL_INVALID_ARGUMENTS') return event;
    const covered = events.some((later, laterIndex) =>
      laterIndex > index && later.status === 'done' && later.toolName === event.toolName && retryCovers(event, later));
    return covered ? { ...event, recovered: true, summary: CORRECTED_INVALID_ARGUMENT_SUMMARY } : event;
  });
}

import { arxivGateMessage } from '@/shared/lib/arxivGateStatus';
import { readAgentImageView } from '@/shared/ipc/agentImageApi';
import type { BrowserTabTarget } from '@/shared/ipc/browserApi';
import { jsonSchema, tool, type JSONSchema7, type ToolSet } from 'ai';
import { AgentLocalLimitError, AgentStoppedError } from '../agent-core/agent';
import { createAgentToolFailure, isAgentToolFailure } from '../agent-core/toolFailure';
import { createBrowserTabTool } from './browserTabTool';
import { createContextReferenceTool } from './contextReferenceTool';
import { buildDiagramArtifact } from './diagramArtifact';
import {
  extractConversationImageIds,
  type DynamicImageRuntimeState
} from './dynamicImageBlocks';
import { createImageReadTool, parseNormalizedRegion } from './imageTools';
import { PDF_TOOL_NAMES } from './pdfTools';
import { assertResearchRetry } from './researchRecovery';
import { resolveSearchLibraryQuestion } from './searchLibraryIntent';
import { bindPaperSelections, resolvePaperSelections } from '../research/researchPaperSelection';
import { loadAssistantToolCatalog } from './toolCatalog';
import {
  safeToolErrorEvent,
  ToolPreconditionError,
  toolPreflight,
  trackToolFailures
} from './toolFailurePolicy';

import type {
  AssistantContextSnapshot,
  AssistantToolTraceEvent,
  ConversationMessage,
  ConversationSourceLink,
  LlmProfile,
  ScopeSnapshot
} from '@/shared/ipc/assistantApi';
import { readNote } from '@/shared/ipc/workspaceApi';
import { canonicalAssistantToolId } from '@/shared/lib/assistantToolNames';
import type {
  AgentInvocationPlan,
  AssistantActiveNote,
  AssistantContext,
  AssistantEntryMetaProposal,
  AssistantEntryMetaTarget,
  AssistantImageAttachment,
  AssistantNoteProposal,
  AssistantTagProposal,
  AssistantTaskPlan
} from '@/shared/types/assistant';

import { executeTool, runningSummary } from './toolExecution';
import {
  clampTopK,
  entryIdOrSingleScope,
  mcpToolIdsForAgent,
  normalizeToolInput,
  proposalToolInput,
  publicInput
} from './toolInput';
import { buildNoteProposal, noteProposalSummary } from './toolNoteProposal';
import { numberMarkdownLines, readCurrentNoteOutput } from './toolOutput';
import {
  assertModelToolNameAvailable,
  assertValidModelToolNames,
  modelInputSchema,
  mcpModelToolName,
  noteProposalInputSchema,
  proposalToolDescription,
  readCurrentNoteInputSchema,
  runSubagentInputSchema,
  tagProposalInputSchema,
  toolDescription
} from './toolSchema';
import {
  asObject,
  errorMessage,
  noteSnapshotKey,
  optionalString,
  rememberReadNote,
  requiredEnum,
  requiredString,
  stringArray,
  trimToBudget
} from './toolValues';

import {
  auditAgentToolPermissions,
  buildAgentSystemPrompt,
  resolveAllowedSubagents
} from '@/shared/lib/agentRuntimeSettings';
import type { AgentExecutionSelection, AgentRuntimeSettings, AgentToolId } from '@/shared/types/agentRuntime';

import { RunBudget, type AgentLoopGuard } from '../agent-core';
import type { ApplicationActions } from '../runtime/applicationActions';
import type { DurableExecution } from '../runtime/durableExecution';
import { stableHash } from '../runtime/evidenceLedger';
import { SourceLedger } from '../runtime/sourceLedger';
import { resolveModelProfile, runJsonModelTask } from './modelTasks';
import {
  HOP2_RESOLVE_TASK_DESCRIPTION,
  HOP2_RESOLVE_TASK_NAME,
  MAX_RETRIEVAL_TASKS,
  PLANNER_TASK_DESCRIPTION,
  PLANNER_TASK_NAME,
  QUESTION_TYPES,
  fallbackDirectPlan,
  planRetrieval,
  resolveDependentTaskQuery,
  validatePlanningOutput,
  type PlanResolution,
  type QuestionType
} from './retrievalPlanning';
import { runSearchLibrary, type DependentTaskResolveInput, type PlanInput, type SearchOptions } from './searchLibrary';
import { createSearchLibraryBatch, type UnifiedRetrievalConfig } from './searchLibraryBatch';
import { frozenScopeFromSnapshot, scopeRequestFromToolInput } from './searchScope';
import { PLANNING_READ_TOOLS } from '../runtime/executionPolicy';
import { runSubagentTask } from '../runtime/subagent';
import { assistantContextCharBudget } from './contextBudget';
import { buildEntryMetaProposal } from './entryMetaProposal';
import {
  ENTRY_META_PROPOSAL_TOOL_DESCRIPTION,
  entryMetaProposalInputSchema,
  entryMetaProposalSummary
} from './entryMetaProposalTool';

const SUPPORTED_TOOL_NAMES = new Set([
  'read_context_reference',
  'read_image',
  ...PDF_TOOL_NAMES,
  'search_papers', 'arxiv_search', 'search_web', 'read_webpage', 'import_papers',
  'search_segments',
  'search_library',
  'read_segment_content',
  'read_entry_assistant_context',
  'get_entry_outline',
  'search_sciverse_evidence',
  'read_sciverse_content',
  'search_sciverse_metadata',
  'get_sciverse_metadata_catalog',
  'search_sciverse_paper_schema',
  'get_sciverse_paper_schema'
]);

export function scopedEnabledToolIds(
  agentToolIds: AgentToolId[],
  activeExecution?: AgentExecutionSelection | null,
  invocationPlan?: AgentInvocationPlan | null
) {
  const planned = invocationPlan ? new Set(invocationPlan.enabledToolIds) : null;
  const candidates = [...new Set(agentToolIds)];

  return candidates.filter((toolId) => {
    if (invocationPlan?.executionMode === 'plan' && !PLANNING_READ_TOOLS.has(toolId)) return false;
    if (planned && !planned.has(toolId)) {
      return false;
    }
    if (toolId.startsWith('mcp.')) {
      return isAllowedMcpTool(toolId, activeExecution);
    }
    return true;
  });
}

function isAllowedMcpTool(
  toolId: AgentToolId,
  activeExecution?: AgentExecutionSelection | null
) {
  if (!toolId.startsWith('mcp.')) {
    return true;
  }
  const [, serverId] = toolId.split('.');
  if (!serverId) {
    return false;
  }
  return activeExecution?.agent.allowedMcpServerIds?.includes(serverId) ?? false;
}

/** Optional retrieval options the model supplies once; every sub-question inherits them. */
/** Cancellation from the model call and from the run. Either one stops the search. */
function combinedAbortSignal(...signals: Array<AbortSignal | undefined>): AbortSignal | undefined {
  const present = signals.filter((signal): signal is AbortSignal => signal !== undefined);
  return present.length > 1 ? AbortSignal.any(present) : present[0];
}

const SEARCH_LIBRARY_FAILED_COPY = '资料库检索失败，本次未返回证据。';

/** Without a host-built retrieval scope, `search_library` asks for clarification. It never falls back to the legacy scope. */
const UNRESOLVED_RETRIEVAL_SCOPE: ScopeSnapshot = {
  tag_ids: [], tag_names: [], entry_ids: [], entry_titles: [], scope_intent: 'unresolved'
};

function searchLibraryOptions(object: JsonObject): SearchOptions {
  return {
    english_query: optionalString(object.english_query) ?? undefined,
    sub_queries: stringArray(object.sub_queries).slice(0, 3),
    section_filter: optionalString(object.section_filter) ?? undefined,
    segment_types: stringArray(object.segment_types)
  };
}

type ToolEventHandler = (event: AssistantToolTraceEvent) => void;
type NoteProposalHandler = (proposal: AssistantNoteProposal) => void;
type EntryMetaProposalHandler = (proposal: AssistantEntryMetaProposal) => void;
type TagProposalHandler = (proposal: AssistantTagProposal) => void;
type CreateEntryHandler = (title: string) => Promise<AssistantEntryMetaTarget>;

type CreateAssistantToolsOptions = {
  historicalSourceMarkers?: ReadonlySet<number>;
  execution?: DurableExecution;
  actorId?: string;
  restoredState?: ToolRuntimeState;
  applicationActions?: ApplicationActions;
  abortSignal?: AbortSignal;
  budget?: RunBudget;
  sourceLedger?: SourceLedger;
  defaultProfile?: LlmProfile;
  activeExecution?: AgentExecutionSelection | null;
  availableEntries?: AssistantEntryMetaTarget[];
  assistantContext?: AssistantContext | null;
  contextSnapshot?: AssistantContextSnapshot | null;
  browserTabTarget?: BrowserTabTarget | null;
  contextBudget?: number;
  conversationId?: string;
  conversationHistory?: ConversationMessage[];
  images?: readonly AssistantImageAttachment[];
  dynamicImages?: DynamicImageRuntimeState;
  tagMentionScopes?: Record<string, ScopeSnapshot>;
  currentEntry?: {
    id: string;
    title: string;
  } | null;
  currentNote?: AssistantActiveNote | null;
  executionDepth?: number;
  initialSourceByMarker?: Map<number, ConversationSourceLink>;
  markerStart?: number;
  loopGuard?: AgentLoopGuard;
  /** Host-only opt-in for composed retrieval. Absent keeps the batch path. */
  unifiedRetrieval?: UnifiedRetrievalConfig | null;
  /**
   * When true (e.g. local CLI agents running without an external HTTP LLM profile),
   * the calling agent applies retrieval planning rules directly via `question_types`
   * and `planned_tasks` on `search_library`, without spawning a second planner process.
   */
  callerPlansRetrieval?: boolean;
  onCreateEntry?: CreateEntryHandler;
  onNoteProposal?: NoteProposalHandler;
  onEntryMetaProposal?: EntryMetaProposalHandler;
  onTagProposal?: TagProposalHandler;
  onToolEvent?: ToolEventHandler;
  profiles?: LlmProfile[];
  invocationPlan?: AgentInvocationPlan | null;
  plan?: AssistantTaskPlan;
  /** Explicit scope that `search_library` may search. Legacy `scope` is never used for retrieval. */
  retrievalScope?: ScopeSnapshot;
  root: string;
  runtimeSettings?: AgentRuntimeSettings | null;
  scope: ScopeSnapshot;
};

type AssistantToolRuntime = {
  availabilityNotes: string[];
  identityToolNames: string[];
  snapshot: () => ToolRuntimeState;
  events: AssistantToolTraceEvent[];
  observations: Array<{ output: unknown; toolName: string }>;
  sourceByMarker: Map<number, ConversationSourceLink>;
  toolNames: string[];
  /** Canonical trace name for a model-exposed tool alias (MCP servers use sanitized aliases). */
  canonicalToolName: (name: string) => string;
  tools: ToolSet;
};

export type ToolRuntimeState = {
  /** First-run capabilities: restoration may narrow availability, never expand it. */
  toolNames?: string[];
  events: AssistantToolTraceEvent[];
  observations: Array<{ output: unknown; toolName: string }>;
  createdEntries: Array<[string, AssistantEntryMetaTarget]>;
  readNotes: Array<[string, { markdown: string; title: string }]>;
};

type JsonObject = Record<string, unknown>;

type ToolEvidence = {
  entry_id: string;
  entry_title: string;
  marker: string;
  page: number;
  score?: number;
  segment_uid: string;
  snippet?: string;
  text?: string;
};

export async function createAssistantTools({
  historicalSourceMarkers,
  execution,
  actorId = 'main',
  restoredState,
  applicationActions,
  abortSignal,
  budget = new RunBudget(),
  sourceLedger,
  defaultProfile,
  activeExecution,
  availableEntries = [],
  assistantContext,
  contextSnapshot,
  browserTabTarget,
  contextBudget = assistantContextCharBudget(null),
  conversationId,
  conversationHistory = [],
  images = [],
  dynamicImages,
  tagMentionScopes = {},
  currentEntry,
  currentNote,
  executionDepth = 0,
  initialSourceByMarker,
  loopGuard,
  unifiedRetrieval,
  callerPlansRetrieval = false,
  onCreateEntry,
  onNoteProposal,
  onEntryMetaProposal,
  onTagProposal,
  onToolEvent,
  profiles = [],
  invocationPlan,
  plan,
  retrievalScope,
  root,
  runtimeSettings,
  scope
}: CreateAssistantToolsOptions): Promise<AssistantToolRuntime> {
  abortSignal?.throwIfAborted();
  const { descriptors, notes: availabilityNotes, events: initializationErrors } = await loadAssistantToolCatalog({
    root, signal: abortSignal, runtimeSettings, activeExecution, invocationPlan
  });
  const events: AssistantToolTraceEvent[] = (restoredState?.events ?? []).map(event => ({ ...event, toolName: canonicalAssistantToolId(event.toolName) }));
  const observations: Array<{ output: unknown; toolName: string }> = (restoredState?.observations ?? []).map(observation => ({ ...observation, toolName: canonicalAssistantToolId(observation.toolName) }));
  const ledger = sourceLedger ?? new SourceLedger(initialSourceByMarker);
  const sourceByMarker = ledger.sources;
  const addSource = (source: ConversationSourceLink) => {
    abortSignal?.throwIfAborted();
    return ledger.add(source);
  };

  const startedAtByToolId = new Map<string, number>();
  const emit = (event: AssistantToolTraceEvent) => {
    if (abortSignal?.aborted) return;
    event = safeToolErrorEvent(event);
    if (event.status === 'running') {
      if (!startedAtByToolId.has(event.id)) {
        startedAtByToolId.set(event.id, Date.now());
      }
    } else if (event.durationMs === undefined) {
      const startedAt = startedAtByToolId.get(event.id);
      if (startedAt !== undefined) {
        event = { ...event, durationMs: Math.max(0, Date.now() - startedAt) };
        startedAtByToolId.delete(event.id);
      }
    }
    const index = events.findIndex((current) => current.id === event.id);
    const nextEvent =
      index >= 0
        ? {
            ...events[index],
            ...event
          }
        : event;

    if (index >= 0) {
      events[index] = nextEvent;
    } else {
      events.push(nextEvent);
    }

    onToolEvent?.(nextEvent);
  };

  const tools: ToolSet = {};
  const canonicalToolNames = new Map<string, string>();
  for (const event of initializationErrors) emit(event);
  const createdEntryByTitle = new Map<string, AssistantEntryMetaTarget>(restoredState?.createdEntries);
  const readNoteSnapshots = new Map<string, { markdown: string; title: string }>(restoredState?.readNotes);

  const scopedToolIds = scopedEnabledToolIds(
    [
      ...(activeExecution?.agent.enabledToolIds ??
        (Array.from(SUPPORTED_TOOL_NAMES) as AgentToolId[])),
      ...mcpToolIdsForAgent(runtimeSettings, activeExecution)
    ],
    activeExecution,
    invocationPlan
  );
  const permissionAudit = auditAgentToolPermissions(
    scopedToolIds,
    activeExecution?.agent,
    runtimeSettings
  );
  const enabledToolIds = new Set<AgentToolId>(permissionAudit.allowedToolIds);

  if (enabledToolIds.has('read_context_reference')) {
    tools.read_context_reference = createContextReferenceTool({ assistantContext, contextSnapshot, history: conversationHistory,
      scopes: [scope, ...Object.values(tagMentionScopes)],
      signal: abortSignal, addSource, emit, observe: output => {
        observations.push({ output, toolName: 'read_context_reference' });
        loopGuard?.recordSuccess(output);
      } });
  }

  if (enabledToolIds.has('read_browser_tab') &&
      activeExecution?.agent.kind === 'main_assistant' && executionDepth === 0) {
    tools.read_browser_tab = createBrowserTabTool({
      target: browserTabTarget ?? null, contextBudget, abortSignal, loopGuard, emit,
      observe: output => observations.push({ output, toolName: 'read_browser_tab' })
    });
  }

  const allowedImageIds = extractConversationImageIds(conversationHistory, images, contextSnapshot);
  if (
    enabledToolIds.has('read_image') &&
    (!activeExecution || activeExecution.agent.kind === 'main_assistant') &&
    executionDepth === 0 &&
    (allowedImageIds.size > 0 || enabledToolIds.has('search_library'))
  ) {
    tools.read_image = createImageReadTool({
      root,
      conversationId,
      allowedImageIds,
      dynamicImages,
      signal: abortSignal,
      addSource,
      emit,
      observe: (output) => {
        observations.push({ output, toolName: 'read_image' });
        loopGuard?.recordSuccess(output);
      }
    });
  }

  // Host-owned read-only presentation capability. It does not write to the workspace.
  if (!activeExecution || activeExecution.agent.kind === 'main_assistant') {
    tools.present_diagram = tool<unknown, unknown>({
      description: 'Present a mind map or flowchart in Neuink. Supply nodes and, for a flowchart, edges as structured data. The host validates evidence markers and renders the diagram. Call this when the user requests a visual diagram; do not place raw Mermaid in the final answer.',
      inputSchema: jsonSchema<unknown>({
        type: 'object', additionalProperties: false, required: ['kind', 'title', 'nodes'],
        properties: {
          kind: { type: 'string', enum: ['mindmap', 'flowchart'] },
          title: { type: 'string', minLength: 1, maxLength: 120 },
          nodes: { type: 'array', minItems: 1, maxItems: 60, items: { type: 'object', additionalProperties: false,
            required: ['id', 'label'], properties: {
              id: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_]{0,31}$' },
              label: { type: 'string', minLength: 1, maxLength: 120 },
              parent_id: { type: 'string' },
              source_markers: { type: 'array', items: { type: 'integer', minimum: 1 } }
            } } },
          edges: { type: 'array', maxItems: 100, items: { type: 'object', additionalProperties: false,
            required: ['from', 'to'], properties: {
              from: { type: 'string' }, to: { type: 'string' }, label: { type: 'string', maxLength: 80 }
            } } }
        }
      } as JSONSchema7),
      execute: async (input, options) => {
        (options.abortSignal ?? abortSignal)?.throwIfAborted();
        try {
          const diagram = buildDiagramArtifact(input, new Set(sourceByMarker.keys()));
          emit({ id: options.toolCallId, input, status: 'done', toolName: 'present_diagram',
            summary: `已生成${diagram.kind === 'mindmap' ? '思维导图' : '流程图'}：${diagram.title}`,
            diagram, sources: diagram.sourceMarkers.map(marker => sourceByMarker.get(marker)!).filter(Boolean) });
          return { status: 'rendered', kind: diagram.kind, title: diagram.title,
            source_markers: diagram.sourceMarkers, mermaid: diagram.code };
        } catch (error) {
          emit({ id: options.toolCallId, input, status: 'error', toolName: 'present_diagram', error: errorMessage(error) });
          throw error;
        }
      }
    });
  }

  if (enabledToolIds.has('app_set_appearance') && applicationActions && activeExecution?.agent.kind === 'main_assistant') {
    tools.app_set_appearance = tool({
      needsApproval: true,
      description: 'Change the application visual style only when requested by the user. standard=标准, atelier=工作室, liquid-glass=液态玻璃. This reversible local preference never changes documents or model settings.',
      inputSchema: jsonSchema<{ appearance: 'standard' | 'atelier' | 'liquid-glass' }>({
        type: 'object', properties: { appearance: { type: 'string', enum: ['standard', 'atelier', 'liquid-glass'] } },
        required: ['appearance'], additionalProperties: false
      }),
      execute: async (input, options) => {
        (options.abortSignal ?? abortSignal)?.throwIfAborted();
        const appearance = toolPreflight(() => requiredEnum(asObject(input).appearance, 'appearance', ['standard', 'atelier', 'liquid-glass'] as const));
        loopGuard?.beforeToolCall('app_set_appearance', input);
        const result = applicationActions.setAppearance(appearance);
        emit({ id: options.toolCallId, toolName: 'app_set_appearance', status: 'done',
          summary: result.persisted ? `Appearance changed to ${result.current}.` : `Appearance changed for this session; preference could not be saved.` });
        return result;
      }
    });
  }

  const canPropose = activeExecution?.agent.permissions.canWriteProposals === true &&
    activeExecution.agent.sandbox !== 'read-only' && invocationPlan?.writePolicy === 'proposal_only';

  if (enabledToolIds.has('create_entry') && onCreateEntry &&
    activeExecution?.agent.kind === 'main_assistant' && activeExecution.agent.permissions.canWriteProposals &&
    activeExecution.agent.sandbox !== 'read-only' && (
      (invocationPlan?.writePolicy === 'workspace_write' && plan?.intent === 'entry_create') ||
      (invocationPlan?.executionMode === 'act' && invocationPlan.writePolicy === 'proposal_only')
    )) {
    tools.create_entry = tool<unknown, unknown>({
      needsApproval: true,
      description:
        'Create an Entry as an external side effect. Choose the title yourself from the conversation, then call this tool once. Do not use this tool when the user only asks for title suggestions.',
      inputSchema: jsonSchema<unknown>({
        additionalProperties: false,
        properties: {
          title: {
            description: 'The final Entry title chosen from the conversation.',
            minLength: 1,
            type: 'string'
          }
        },
        required: ['title'],
        type: 'object'
      } as JSONSchema7),
      execute: async (input, options) => {
        const object = asObject(input);
        const title = toolPreflight(() => requiredString(object.title, 'title'));
        const cached = createdEntryByTitle.get(title);
        if (cached) {
          emit({
            id: options.toolCallId,
            input: { title },
            status: 'done',
            summary: `Reused this run's Entry "${cached.title}" instead of creating a duplicate.`,
            toolName: 'create_entry'
          });
          return { entry_id: cached.id, idempotent_replay: true, kind: 'entry_created', title: cached.title };
        }
        const fingerprint = loopGuard?.beforeToolCall('create_entry', { title });
        emit({
          id: options.toolCallId,
          input: { title },
          status: 'running',
          summary: `Creating Entry "${title}".`,
          toolName: 'create_entry'
        });
        try {
          const entry = await onCreateEntry(title);
          createdEntryByTitle.set(title, entry);
          availableEntries.push(entry);
          loopGuard?.recordCreatedEntry(entry.id);
          loopGuard?.recordSuccess(entry);
          emit({
            id: options.toolCallId,
            input: { title },
            status: 'done',
            summary: `Created Entry "${entry.title}".`,
            toolName: 'create_entry'
          });
          return { entry_id: entry.id, kind: 'entry_created', title: entry.title };
        } catch (error) {
          if (fingerprint) loopGuard?.recordFailure(fingerprint);
          emit({
            error: errorMessage(error),
            id: options.toolCallId,
            input: { title },
            status: 'error',
            toolName: 'create_entry'
          });
          throw error;
        }
      }
    }) as ToolSet[string];
  }

  for (const descriptor of descriptors) {
    if (descriptor.name === 'import_papers' && (!canPropose || activeExecution?.agent.kind !== 'main_assistant')) continue;
    // `search_library` is a strict superset of legacy `search_segments` (adding planning,
    // unified routing, and visual rescue). Hide `search_segments` whenever `search_library`
    // is enabled unless a resumed execution explicitly froze `search_segments`.
    if (
      descriptor.name === 'search_segments' &&
      enabledToolIds.has('search_library') &&
      !restoredState?.toolNames?.includes('search_segments')
    ) {
      continue;
    }
    if (!SUPPORTED_TOOL_NAMES.has(descriptor.name) && !descriptor.name.startsWith('mcp.')) {
      continue;
    }
    if (!enabledToolIds.has(descriptor.name as AgentToolId)) {
      continue;
    }

    const exposedToolName = descriptor.name.startsWith('mcp.') ? mcpModelToolName(descriptor.name) : descriptor.name;
    canonicalToolNames.set(exposedToolName, descriptor.name);
    assertModelToolNameAvailable(tools, descriptor.name, exposedToolName);
    tools[exposedToolName] = tool<unknown, unknown>({
      // MCP declarations/annotations are not a trusted guarantee of read-only behavior.
      needsApproval: descriptor.name.startsWith('mcp.') || descriptor.name === 'import_papers',
      description: toolDescription(descriptor),
      inputSchema: jsonSchema<unknown>(modelInputSchema(descriptor)),
      execute: async (input, options) => {
        const toolName = descriptor.name;
        const toolCallId = options.toolCallId;
        let fingerprint: string | undefined;

        try {
          const normalizedInput = toolPreflight(() => normalizeToolInput(toolName, input, { root, scope }));
          toolPreflight(() => assertToolPrerequisites(toolName, normalizedInput, observations), 'TOOL_PREFLIGHT_FAILED');
          assertResearchRetry(toolName, normalizedInput, events);
          fingerprint = loopGuard?.beforeToolCall(toolName, normalizedInput);
          emit({
            id: toolCallId,
            input: publicInput(normalizedInput),
            status: 'running',
            summary: runningSummary(toolName, normalizedInput),
            toolName
          });

          const output = await executeTool(toolName, normalizedInput, {
            toolCallId,
            addSource,
            signal: options.abortSignal ?? abortSignal,
            contextBudget
          });
          (options.abortSignal ?? abortSignal)?.throwIfAborted();
          observations.push({ output: output.modelOutput, toolName });
          if (isAgentToolFailure(output.modelOutput)) {
            if (fingerprint) loopGuard?.recordFailure(fingerprint);
            if (output.modelOutput.arxivGate) emit({id:toolCallId,toolName,status:'error',
              arxivGate:output.modelOutput.arxivGate,error:arxivGateMessage(output.modelOutput.arxivGate)});
            return output.modelOutput;
          }
          loopGuard?.recordSuccess(output.modelOutput);

          emit({
            id: toolCallId,
            input: publicInput(normalizedInput),
            sources: output.sources,
            researchPapers: 'researchPapers' in output ? output.researchPapers : undefined,
            researchSearch: 'researchSearch' in output ? output.researchSearch : undefined,
            researchCacheSource: 'researchCacheSource' in output ? output.researchCacheSource : undefined,
            arxivGate: 'arxivGate' in output ? output.arxivGate : undefined,
            status: 'done',
            summary: output.summary,
            toolName
          });

          return output.modelOutput;
        } catch (error) {
          (options.abortSignal ?? abortSignal)?.throwIfAborted();
          if (fingerprint) loopGuard?.recordFailure(fingerprint);
          emit({
            error: errorMessage(error),
            id: toolCallId,
            input,
            status: 'error',
            toolName
          });
          throw error;
        }
      }
    }) as ToolSet[string];
  }

  if (enabledToolIds.has('read_current_note')) {
    tools.read_current_note = tool<unknown, unknown>({
    description:
      'Read an explicitly selected Markdown note body and metadata. Use this only after the user has selected or confirmed the target note.',
    inputSchema: jsonSchema<unknown>(readCurrentNoteInputSchema()),
    execute: async (input, options) => {
      loopGuard?.beforeToolCall('read_current_note', input);
      const toolCallId = options.toolCallId;

      try {
        emit({
          id: toolCallId,
          input: publicInput(input),
          status: 'running',
          summary: 'Reading the selected Markdown note.',
          toolName: 'read_current_note'
        });

        const output = await readCurrentNoteOutput({
          contextSnapshot,
          contextBudget,
          currentNote,
          root
        });
        (options.abortSignal ?? abortSignal)?.throwIfAborted();
        if ('snapshot' in output && output.snapshot) {
          const modelOutput = asObject(output.modelOutput);
          const entryId = optionalString(modelOutput.entry_id);
          const noteId = optionalString(modelOutput.note_id);
          if (entryId && noteId) {
            readNoteSnapshots.set(noteSnapshotKey(entryId, noteId), output.snapshot);
          }
        } else {
          rememberReadNote(readNoteSnapshots, output.modelOutput);
        }
        observations.push({ output: output.modelOutput, toolName: 'read_current_note' });
        loopGuard?.recordSuccess(output.modelOutput);

        emit({
          id: toolCallId,
          input: publicInput(input),
          status: 'done',
          summary: output.summary,
          toolName: 'read_current_note'
        });

        return output.modelOutput;
      } catch (error) {
        (options.abortSignal ?? abortSignal)?.throwIfAborted();
        emit({
          error: errorMessage(error),
          id: toolCallId,
          input,
          status: 'error',
          toolName: 'read_current_note'
        });
        throw error;
      }
    }
  }) as ToolSet[string];
  }

  if (enabledToolIds.has('read_note')) {
    tools.read_note = tool<unknown, unknown>({
      description:
        'Read one explicitly referenced Markdown note by Entry id and note id. Use ids from the Typed Mention Map; this does not depend on the currently open note.',
      inputSchema: jsonSchema<unknown>({
        additionalProperties: false,
        properties: {
          entry_id: { type: 'string' },
          note_id: { type: 'string' }
        },
        required: ['entry_id', 'note_id'],
        type: 'object'
      } as JSONSchema7),
      execute: async (input, options) => {
        const object = asObject(input);
        const entryId = entryIdOrSingleScope(object.entry_id, scope);
        const noteId = requiredString(object.note_id, 'note_id');
        loopGuard?.beforeToolCall('read_note', { entry_id: entryId, note_id: noteId });
        emit({
          id: options.toolCallId,
          input: { entry_id: entryId, note_id: noteId },
          status: 'running',
          summary: 'Reading an explicitly referenced Markdown note.',
          toolName: 'read_note'
        });
        const note = await readNote(root, entryId, noteId);
        (options.abortSignal ?? abortSignal)?.throwIfAborted();
        const markdown = trimToBudget(note.markdown, Math.min(36_000, contextBudget));
        readNoteSnapshots.set(noteSnapshotKey(entryId, noteId), {
          markdown: note.markdown,
          title: note.title
        });
        const output = {
          content_hash: stableHash(note.markdown),
          entry_id: entryId,
          kind: 'read_note',
          markdown,
          markdown_char_count: note.markdown.length,
          note_id: noteId,
          note_title: note.title,
          numbered_markdown: numberMarkdownLines(markdown),
          source_link_count: note.links.length,
          truncated: markdown.length < note.markdown.length
        };
        observations.push({ output, toolName: 'read_note' });
        loopGuard?.recordSuccess(output);
        emit({
          id: options.toolCallId,
          input: { entry_id: entryId, note_id: noteId },
          status: 'done',
          summary: `Read Markdown note "${note.title}".`,
          toolName: 'read_note'
        });
        return output;
      }
    }) as ToolSet[string];
  }

  if (enabledToolIds.has('search_library')) {
    const planSearchWithHttp = async (
      input: PlanInput,
      englishQuery?: string
    ): Promise<PlanResolution> => {
      let profile: LlmProfile;
      try {
        profile = resolveModelProfile(null, profiles, defaultProfile);
      } catch {
        if (callerPlansRetrieval) {
          return {
            status: 'planned',
            plan: {
              question_types: ['single'],
              scope_kind: 'unspecified',
              original_question: input.question.trim(),
              ...(englishQuery ? { english_query: englishQuery } : {}),
              retrieval_tasks: [],
              unresolved_targets: [],
              synthesis_task: undefined
            },
            attempts: 0
          };
        }
        return fallbackDirectPlan(input.question, 'no_model_configured');
      }
      return planRetrieval({
        question: input.question,
        scopeHint: input.scopeHint,
        papers: input.papers,
        libraryScope: input.libraryScope,
        runModel: async (system, prompt) =>
          runJsonModelTask({
            budget,
            abortSignal: input.abortSignal,
            settings: profile,
            name: PLANNER_TASK_NAME,
            description: PLANNER_TASK_DESCRIPTION,
            system,
            prompt
          }),
        abortSignal: input.abortSignal
      });
    };

    const resolveDependentTask = async (input: DependentTaskResolveInput) => {
      let profile: LlmProfile;
      try {
        profile = resolveModelProfile(null, profiles, defaultProfile);
      } catch {
        return null;
      }
      return resolveDependentTaskQuery({
        originalQuestion: input.originalQuestion,
        task: input.task,
        dependencyEvidence: input.dependencyEvidence,
        abortSignal: input.abortSignal,
        runModel: async (system, prompt) =>
          runJsonModelTask({
            budget,
            abortSignal: input.abortSignal,
            settings: profile,
            name: HOP2_RESOLVE_TASK_NAME,
            description: HOP2_RESOLVE_TASK_DESCRIPTION,
            system,
            prompt
          })
      });
    };

    tools.search_library = tool<unknown, unknown>({
      description:
        'Search the library for evidence answering a question. Supports optional caller-supplied question_types and planned_tasks so an agent can submit decomposed sub-questions directly in one batch; otherwise the host planner splits multi-target or cross-paper questions when configured. Returns evidence per sub-question with each task status (retrieved, empty, or failed). When one turn needs several papers, send one search_library call and set target_entry_ids on each planned_tasks item instead of several serial search_library calls. Pass image_id (and optional image_region) to use an attached or pinned image crop as the visual query.',
      inputSchema: jsonSchema<unknown>({
        type: 'object',
        additionalProperties: false,
        properties: {
          question: { type: 'string', description: 'The question to search for. Optional when planned_tasks contain non-empty questions; the host derives it from those sub-questions.' },
          image_id: { type: 'string', description: 'Optional attached or pinned image id to use as the visual search query (from <attached_images>, <image_indexes>, or <workspace_context>).' },
          image_region: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'integer', minimum: 0, maximum: 1000 }, description: 'Optional normalized [x1, y1, x2, y2] crop box in 0-1000 image coordinates for image_id.' },
          scope_entry_ids: { type: 'array', items: { type: 'string' }, description: 'Optional. Exact entry_id from Current Scope (not the paper title or filename). Omit for the current scope. An empty array searches nothing.' },
          target_entry_ids: { type: 'array', items: { type: 'string' }, description: 'Optional alias for scope_entry_ids. Exact entry_id from Current Scope (not the paper title or filename). Omit for the current scope.' },
          use_planning: { type: 'boolean', description: 'Optional; keep true (default) unless explicitly searching one atomic query without planning.' },
          question_types: {
            type: 'array',
            items: { type: 'string', enum: ['single', 'multi_target', 'cross_paper', 'global'] },
            description: 'Optional retrieval intent classification when you decompose the query yourself via planned_tasks.'
          },
          planned_tasks: {
            type: 'array',
            maxItems: MAX_RETRIEVAL_TASKS,
            description: 'Optional decomposed retrieval sub-tasks executed in one batch (preferred over nested planning for multi-aspect, cross-paper, or global questions). For several papers in one turn, put each paper in its own item via target_entry_ids instead of issuing separate search_library calls. Each item accepts only id, question, english_query, constraints and target_entry_ids; do not put top_k inside an item.',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['question'],
              properties: {
                id: { type: 'string', description: 'Optional short task id such as t1, t2.' },
                question: { type: 'string', description: 'Focused sub-question preserving necessary entities and constraints.' },
                english_query: { type: 'string', description: 'Optional English academic query for this sub-question.' },
                constraints: { type: 'array', items: { type: 'string' }, description: 'Optional short atomic constraints.' },
                target_entry_ids: { type: 'array', items: { type: 'string' }, description: 'Optional. Exact entry_id from Current Scope (not the paper title or filename) for this sub-question.' }
              }
            }
          },
          top_k: { type: 'integer', minimum: 1, description: 'Optional maximum segment hits for each sub-question; set it only at this top level, never inside planned_tasks. Default 8, automatically clamped to at most 12.' },
          english_query: { type: 'string', description: 'Optional English academic query for the original question, for a Chinese question about English papers.' },
          sub_queries: { type: 'array', items: { type: 'string' }, maxItems: 3, description: 'Optional additional focused queries, at most three (more than three rejects the whole call), applied to every sub-question.' },
          section_filter: { type: 'string', description: 'Optional section id or section path fragment.' },
          segment_types: { type: 'array', items: { type: 'string' }, description: 'Optional segment types such as paragraph, table, figure, math, or heading.' }
        }
      } as JSONSchema7),
      execute: async (input, options) => {
        const toolCallId = options.toolCallId;
        let fingerprint: string | undefined;
        try {
          const object = asObject(input);
          const question = toolPreflight(() => resolveSearchLibraryQuestion(object));
          const rawScopeEntryIds = object.scope_entry_ids ?? object.target_entry_ids;
          const scopeRequest = toolPreflight(() => scopeRequestFromToolInput(rawScopeEntryIds));
          const topK = clampTopK(object.top_k);
          const imageId = optionalString(object.image_id)?.trim() || undefined;
          if (imageId && !allowedImageIds.has(imageId)) {
            throw new Error('image_id is not available in this conversation');
          }
          const imageRegion = parseNormalizedRegion(object.image_region);
          if (imageRegion && !imageId) {
            throw new Error('image_region requires image_id');
          }
          const baseSearchOptions = searchLibraryOptions(object);
          const callerPlan = buildCallerPlanResolution(question, object, baseSearchOptions.english_query);
          // Caller-supplied planned_tasks always execute as a validated plan.
          const usePlanning = callerPlan !== null ? true : object.use_planning !== false;
          // Keep absent scope (null) distinct from an explicit empty scope ([]) and every option.
          fingerprint = loopGuard?.beforeToolCall('search_library', {
            question,
            scope_entry_ids: rawScopeEntryIds ?? null,
            use_planning: usePlanning,
            question_types: object.question_types ?? null,
            planned_tasks: object.planned_tasks ?? null,
            top_k: topK,
            image_id: imageId ?? null,
            image_region: imageRegion ?? null,
            options: baseSearchOptions
          });
          emit({
            id: toolCallId,
            input: publicInput({ question, use_planning: usePlanning, top_k: topK }),
            status: 'running',
            summary: '正在检索资料库…',
            toolName: 'search_library'
          });
          // Planner calls and batch searches stop on the model-call signal or the run signal.
          const searchSignal = combinedAbortSignal(options.abortSignal, abortSignal);
          let searchOptions = baseSearchOptions;
          if (imageId) {
            const view = await readAgentImageView({
              root,
              conversationId,
              imageId,
              ...(imageRegion ? { region: imageRegion } : {})
            });
            searchOptions = { ...baseSearchOptions, query_image_base64: view.base64Data };
          }
          const result = await runSearchLibrary({
            question,
            scopeRequest,
            usePlanning,
            topK,
            options: searchOptions,
            frozenScope: frozenScopeFromSnapshot(retrievalScope ?? UNRESOLVED_RETRIEVAL_SCOPE),
            libraryEntries: availableEntries.map((entry) => ({ id: entry.id, title: entry.title })),
            plan: callerPlan
              ? async () => callerPlan
              : (planInput) => planSearchWithHttp(planInput, searchOptions.english_query),
            searchBatch: createSearchLibraryBatch({ root, addSource, abortSignal: searchSignal, unifiedRetrieval }),
            resolveDependentTask,
            abortSignal: searchSignal
          });
          searchSignal?.throwIfAborted();
          for (const task of result.modelOutput.task_results ?? []) {
            for (const evidence of task.evidence) {
              if (evidence.image_id) allowedImageIds.add(evidence.image_id);
            }
          }
          observations.push({ output: result.modelOutput, toolName: 'search_library' });
          loopGuard?.recordSuccess(result.modelOutput);
          emit({
            id: toolCallId,
            input: publicInput({ question }),
            sources: result.sources,
            status: 'done',
            summary: result.summary,
            toolName: 'search_library'
          });
          return result.modelOutput;
        } catch (error) {
          if (fingerprint) loopGuard?.recordFailure(fingerprint);
          // Raw provider, root and input text stay out of the trace. Cancellation and quota stops still propagate.
          emit({
            error: SEARCH_LIBRARY_FAILED_COPY,
            id: toolCallId,
            status: 'error',
            toolName: 'search_library'
          });
          throw error;
        }
      }
    }) as ToolSet[string];
  }

  const proposalToolNames = [
    'note_propose_create',
    'note_propose_patch',
    'segment_note_propose_patch'
  ] as const;
  for (const toolName of proposalToolNames) {
    if (!canPropose || !enabledToolIds.has(toolName) || !onNoteProposal) continue;
    assertModelToolNameAvailable(tools, toolName);
    tools[toolName] = tool<unknown, unknown>({
      description: proposalToolDescription(toolName),
      inputSchema: jsonSchema<unknown>(noteProposalInputSchema()),
      execute: async (input, options) => {
        loopGuard?.beforeToolCall(toolName, input);
        const normalizedInput = proposalToolInput(toolName, input, plan);
        const createdEntries = toolName === 'note_propose_create' &&
          (!plan?.noteAction || plan.noteAction === 'create') ? [...createdEntryByTitle.values()] : [];
        const proposal = buildNoteProposal(normalizedInput, {
          assistantContext,
          availableEntries,
          contextSnapshot,
          currentEntry,
          currentNote,
          plan,
          readNoteSnapshots,
          // An approved create_entry result authorizes drafting a new note there.
          // It does not expand reads or permit edits to unrelated existing notes.
          scope: { ...scope, entry_ids: [...scope.entry_ids, ...createdEntries.map(entry => entry.id)],
            entry_titles: [...scope.entry_titles, ...createdEntries.map(entry => entry.title)] },
          sourceByMarker
        });
        const hasCurrentEvidence = [...sourceByMarker.keys()].some(marker => !historicalSourceMarkers?.has(marker))
          || events.some(event => event.status === 'done' && event.sources?.length);
        if (hasCurrentEvidence && proposal.markdown.trim() && proposal.sources.length === 0) {
          throw new ToolPreconditionError('inline_citations_required');
        }
        onNoteProposal(proposal);
        loopGuard?.recordSuccess({ proposal_id: proposal.id });
        emit({
          id: options.toolCallId,
          input: publicInput(normalizedInput),
          status: 'done',
          summary: noteProposalSummary(proposal),
          toolName
        });
        return {
          kind: 'note_proposal',
          proposal_id: proposal.id,
          summary: noteProposalSummary(proposal)
        };
      }
    }) as ToolSet[string];
  }

  if (canPropose && enabledToolIds.has('entry_propose_meta_patch') && onEntryMetaProposal && plan) {
    const toolName = 'entry_propose_meta_patch';
    assertModelToolNameAvailable(tools, toolName);
    tools[toolName] = tool<unknown, unknown>({
      description: ENTRY_META_PROPOSAL_TOOL_DESCRIPTION,
      inputSchema: jsonSchema<unknown>(entryMetaProposalInputSchema()),
      execute: async (input, options) => {
        loopGuard?.beforeToolCall(toolName, input);
        const proposal = buildEntryMetaProposal(input, {
          entries: availableEntries,
          plan,
          sourceByMarker
        });
        onEntryMetaProposal(proposal);
        loopGuard?.recordSuccess({ proposal_id: proposal.id });
        emit({
          id: options.toolCallId,
          input: publicInput(input),
          status: 'done',
          summary: entryMetaProposalSummary(proposal),
          toolName
        });
        return {
          kind: 'entry_meta_proposal',
          proposal_id: proposal.id,
          summary: entryMetaProposalSummary(proposal)
        };
      }
    }) as ToolSet[string];
  }

  if (canPropose && enabledToolIds.has('tag_propose_change') && onTagProposal) {
    const toolName = 'tag_propose_change';
    assertModelToolNameAvailable(tools, toolName);
    tools[toolName] = tool<unknown, unknown>({
      description:
        'Create a reviewable Tag change proposal. This never applies the Tag change directly.',
      inputSchema: jsonSchema<unknown>(tagProposalInputSchema()),
      execute: async (input, options) => {
        loopGuard?.beforeToolCall(toolName, input);
        const object = asObject(input);
        const action = requiredEnum(object.action, 'action', ['attach', 'create', 'detach', 'rename']);
        const proposal: AssistantTagProposal = {
          action,
          createdAt: new Date().toISOString(),
          entryIds: [...new Set(stringArray(object.entry_ids))],
          id: `tag-proposal-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          name: optionalString(object.name) ?? undefined,
          newName: optionalString(object.new_name) ?? undefined,
          rationale: optionalString(object.rationale) ?? undefined,
          status: 'pending',
          tagId: optionalString(object.tag_id) ?? undefined
        };
        if ((action === 'attach' || action === 'detach') && proposal.entryIds.length === 0) {
          throw new Error('Tag attach/detach proposals require entry_ids.');
        }
        if (proposal.entryIds.some(id => !availableEntries.some(entry => entry.id === id))) {
          throw new Error('标签提案包含未知条目，请先确认目标条目。');
        }
        if (action === 'create' && !proposal.name) throw new Error('创建标签需要名称。');
        if (action === 'rename' && (!proposal.tagId || !proposal.newName)) throw new Error('重命名标签需要明确的标签 ID 和新名称。');
        if ((action === 'attach' || action === 'detach') && !proposal.tagId && !proposal.name) throw new Error('请指定要添加或移除的标签。');
        proposal.entryTitles = Object.fromEntries(proposal.entryIds.map(id => [id, availableEntries.find(entry => entry.id === id)!.title]));
        onTagProposal(proposal);
        loopGuard?.recordSuccess({ proposal_id: proposal.id });
        emit({
          id: options.toolCallId,
          input: publicInput(input),
          status: 'done',
          summary: `Created a reviewable Tag ${action} proposal.`,
          toolName
        });
        return { kind: 'tag_proposal', proposal_id: proposal.id };
      }
    }) as ToolSet[string];
  }

  if (
    enabledToolIds.has('task_run_subagent') &&
    runtimeSettings &&
    activeExecution?.agent.permissions.canInvokeSubagents &&
    resolveAllowedSubagents(runtimeSettings, activeExecution.agent).length > 0 &&
    executionDepth < budget.maxDepth
  ) {
    tools.task_run_subagent = tool<unknown, unknown>({
      description:
        'Delegate a focused evidence search or reading task to an enabled Neuink evidence subagent.',
      inputSchema: jsonSchema<unknown>(runSubagentInputSchema(activeExecution)),
      execute: async (input, options) => {
        const toolCallId = options.toolCallId;
        loopGuard?.beforeToolCall('task_run_subagent', input);
        try {
          emit({
            id: toolCallId,
            input: publicInput(input),
            status: 'running',
            summary: 'Delegating a task to a subagent.',
            toolName: 'task_run_subagent'
          });

          const object = asObject(input);
          const agentId = requiredString(object.agent_id, 'agent_id');
          const instruction = requiredString(object.instruction, 'instruction');
          const resolvedAgent = resolveAllowedSubagents(runtimeSettings, activeExecution.agent).find(
            (candidate) => candidate.id === agentId
          );
          if (!resolvedAgent) {
            throw new Error('The selected subagent is not allowed for the current agent.');
          }

          const profile = resolveModelProfile(resolvedAgent.llmProfileId, profiles, defaultProfile);

          const result = await runSubagentTask({
            execution,
            actorId: `${actorId}/${toolCallId}`,
            abortSignal: options.abortSignal ?? abortSignal,
            budget,
            sourceLedger: ledger,
            executionDepth: executionDepth + 1,
            parentAgent: { ...activeExecution.agent, enabledToolIds: [...enabledToolIds] },
            profiles,
            agentId,
            contextSnapshot,
            conversationHistory,
            currentNote,
            instruction,
            question: optionalString(object.question) ?? instruction,
            retrievalScope: retrievalScope ?? UNRESOLVED_RETRIEVAL_SCOPE,
            root,
            runtimeSettings,
            scope,
            settings: profile,
            unifiedRetrieval
          });
          loopGuard?.recordSuccess(result);
          observations.push({ toolName: 'task_run_subagent', output: { externalSourceUrls: result.externalSourceUrls } });
          emit({
            id: toolCallId,
            input: publicInput(input),
            sources: result.sources,
            status: 'done',
            summary: `Subagent ${resolvedAgent.name} completed its delegated task.`,
            toolName: 'task_run_subagent'
          });

          return {
            answer: result.answer,
            agent_id: resolvedAgent.id,
            agent_name: resolvedAgent.name,
            kind: 'subagent_result',
            externalSourceUrls: result.externalSourceUrls,
            sources: result.sources,
            agent_summary: buildAgentSystemPrompt(resolvedAgent),
            trace: result.trace
          };
        } catch (error) {
          (options.abortSignal ?? abortSignal)?.throwIfAborted();
          if ((error instanceof AgentStoppedError && !(error instanceof AgentLocalLimitError))
            || (error instanceof Error && error.name === 'AbortError')) throw error;
          emit({
            error: errorMessage(error),
            id: toolCallId,
            input,
            status: 'error',
            toolName: 'task_run_subagent'
          });
          const failure = createAgentToolFailure('TOOL_EXECUTION_FAILED');
          if (error instanceof AgentLocalLimitError) failure.diagnostic = {
            output_length: '子任务输出达到长度上限，未完成结论。',
            context_capacity: '子任务上下文容量不足，未完成结论。',
            turn_limit: '子任务局部轮次已用完，交由主助手总结。'
          }[error.reason];
          return { ...failure, evidence: [...sourceByMarker].slice(-8).map(([marker, source]) => ({
            marker: `[S${marker}]`, quote: source.quote?.slice(0, 600)
          })) };
        }
      }
    }) as ToolSet[string];
  }

  assertValidModelToolNames(tools);
  if (restoredState?.toolNames) {
    const frozen = new Set(restoredState.toolNames);
    for (const name of Object.keys(tools)) if (!frozen.has(name)) delete tools[name];
  }
  const toolNames = Object.keys(tools);
  trackToolFailures(tools, emit, abortSignal);
  if (tools.import_papers) bindPaperSelections(tools.import_papers, input => resolvePaperSelections(events, input));
  const identityToolNames = restoredState?.toolNames ? [...restoredState.toolNames] : toolNames;
  return {
    availabilityNotes,
    identityToolNames,
    snapshot: () => ({ toolNames: [...identityToolNames], events, observations, createdEntries: [...createdEntryByTitle], readNotes: [...readNoteSnapshots] }),
    events,
    observations,
    sourceByMarker,
    toolNames,
    canonicalToolName: name => canonicalToolNames.get(name) ?? name,
    tools
  };
}

export { entryIdOrSingleScope } from './toolInput';

function assertToolPrerequisites(
  toolName: string,
  input: Record<string, unknown>,
  observations: Array<{ output: unknown; toolName: string }>
) {
  if (toolName !== 'read_sciverse_content') return;
  const searchedDocIds = new Set(
    observations
      .filter((observation) => observation.toolName === 'search_sciverse_evidence')
      .flatMap((observation) => {
        const output = asObject(observation.output);
        return Array.isArray(output.evidence)
          ? output.evidence.flatMap((item) => {
              const docId = optionalString(asObject(item).doc_id);
              return docId ? [docId] : [];
            })
          : [];
      })
  );
  const docId = requiredString(input.doc_id, 'doc_id');
  if (!searchedDocIds.has(docId)) {
    throw new ToolPreconditionError('source_search_required');
  }
}

const CALLER_QUESTION_TYPE_SET = new Set<string>(
  QUESTION_TYPES.filter((kind) => kind !== 'dependent_multihop')
);

/**
 * Validates optional caller-supplied `question_types` / `planned_tasks` on `search_library`
 * into a standard `PlanResolution`, allowing strong multi-turn local agents (Codex / Claude)
 * to execute decomposed retrieval batches directly without spawning a second planner process.
 */
function buildCallerPlanResolution(
  question: string,
  object: JsonObject,
  englishQuery?: string
): PlanResolution | null {
  const rawTypes = Array.isArray(object.question_types)
    ? object.question_types
        .filter((value): value is string => typeof value === 'string' && CALLER_QUESTION_TYPE_SET.has(value))
        .map((value) => value as QuestionType)
    : [];
  const rawTasks = Array.isArray(object.planned_tasks) ? object.planned_tasks : [];
  if (rawTypes.length === 0 && rawTasks.length === 0) return null;

  const usedIds = new Set<string>();
  const retrievalTasks = rawTasks.slice(0, MAX_RETRIEVAL_TASKS).flatMap((entry, index) => {
    const item = asObject(entry);
    const taskQuestion = optionalString(item.question);
    if (!taskQuestion) return [];
    let id = optionalString(item.id) ?? `t${index + 1}`;
    while (usedIds.has(id)) {
      id = `t${usedIds.size + 1}`;
    }
    usedIds.add(id);
    return [{
      id,
      question: taskQuestion,
      constraints: stringArray(item.constraints),
      depends_on: [],
      ...(optionalString(item.english_query) ? { english_query: optionalString(item.english_query) } : {}),
      target_entry_ids: stringArray(item.target_entry_ids)
    }];
  });

  const uniqueTypes = [...new Set(rawTypes)];
  const questionTypes: QuestionType[] = retrievalTasks.length > 0
    ? (uniqueTypes.length === 0 || (uniqueTypes.length === 1 && uniqueTypes[0] === 'single')
        ? ['multi_target']
        : uniqueTypes)
    : (uniqueTypes.length > 0 ? uniqueTypes : ['single']);

  // Decomposition types require at least one retrieval task under `validatePlanningOutput`.
  const needsDecompositionTask =
    retrievalTasks.length === 0 &&
    questionTypes.some((kind) => kind === 'multi_target' || kind === 'cross_paper' || kind === 'global') &&
    !questionTypes.includes('single');
  if (needsDecompositionTask) {
    retrievalTasks.push({
      id: 't1',
      question: question.trim(),
      constraints: [],
      depends_on: [],
      ...(englishQuery ? { english_query: englishQuery } : {}),
      target_entry_ids: []
    });
  }

  const candidate = {
    question_types: questionTypes,
    scope_kind: 'unspecified' as const,
    original_question: question.trim(),
    ...(englishQuery ? { english_query: englishQuery } : {}),
    retrieval_tasks: retrievalTasks,
    unresolved_targets: []
  };
  const validated = validatePlanningOutput(candidate, question);
  return validated.ok ? { status: 'planned', plan: validated.plan, attempts: 0 } : null;
}

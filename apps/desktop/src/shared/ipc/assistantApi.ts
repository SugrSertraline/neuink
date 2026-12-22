import { measuredInvoke as invoke } from '../lib/performanceLog';

import type { EntryId, NoteId, TagId } from '../types/domain';
import type {
  AssistantAgentRun,
  AssistantComposerSnapshot,
  AssistantContextItem,
  AssistantContextPlan,
  AssistantEntryMetaProposal,
  AssistantImageAttachment,
  AssistantNoteProposal,
  AssistantTaskState,
  AssistantTagProposal,
  AssistantTaskPlan
} from '../types/assistant';
import type { AgentRuntimeSettings } from '../types/agentRuntime';
import type { SearchMode, SearchResults } from './workspaceApi';

export type LlmApiProtocol = 'openai_compatible' | 'anthropic' | 'google';

export function resolveLlmApiProtocol(
  protocol: LlmApiProtocol | null | undefined
): LlmApiProtocol {
  return protocol ?? 'openai_compatible';
}

export type LlmSettings = {
  base_url: string;
  model: string;
  api_key: string | null;
  api_key_ref: string | null;
  max_context_length: number | null;
  temperature: number | null;
  top_p: number | null;
  max_output_tokens: number | null;
  api_protocol: LlmApiProtocol;
};

export type LlmProfile = {
  id: string;
  name: string;
  base_url: string;
  model: string;
  api_key: string | null;
  max_context_length: number | null;
  temperature: number | null;
  top_p: number | null;
  max_output_tokens: number | null;
  api_protocol: LlmApiProtocol;
};

export type LlmSettingsState = {
  model_routing?: import('../lib/modelRouting').ModelRouting;
  profiles: LlmProfile[];
  assistant_profile_id: string | null;
  assistant_profile: LlmProfile | null;
  translation_profile_id: string | null;
  translation_profile: LlmProfile | null;
};

type LlmSettingsListener = (settings: LlmSettingsState) => void;

const llmSettingsListeners = new Set<LlmSettingsListener>();

export function subscribeLlmSettings(listener: LlmSettingsListener) {
  llmSettingsListeners.add(listener);
  return () => {
    llmSettingsListeners.delete(listener);
  };
}

function publishLlmSettings(settings: LlmSettingsState) {
  for (const listener of llmSettingsListeners) {
    listener(settings);
  }
}

/**
 * `library`: no selection, the whole library (entry_ids mirrors it for legacy readers only).
 * `selection`: entry_ids is the exact selected set, possibly empty.
 * `unresolved`: a referenced Tag or Entry no longer exists; retrieval must ask for clarification.
 * Absent on snapshots written before this field existed.
 */
export type ScopeIntent = 'library' | 'selection' | 'unresolved';

export type ScopeSnapshot = {
  tag_ids: TagId[];
  tag_names: string[];
  entry_ids: EntryId[];
  entry_titles: string[];
  scope_intent?: ScopeIntent;
};

export type LocalConversationSourceLink = {
  provider?: 'local';
  entry_id: EntryId;
  entry_title: string;
  segment_uid: string;
  page_idx: number;
  quote: string;
};

export type SciverseConversationSourceLink = {
  provider: 'sciverse';
  doc_id: string;
  chunk_id?: string | null;
  title: string;
  quote: string;
  offset?: number | null;
  page_no?: number | null;
  score?: number | null;
  abstract?: string | null;
  authors?: string[];
  publication_year?: number | null;
  venue?: string | null;
  citation_count?: number | null;
  primary_topic?: string | null;
  doi?: string | null;
  access_is_oa?: boolean | null;
  access_oa_url?: string | null;
  access_license?: string | null;
  source_type?: string | null;
  resource_file_name?: string | null;
};

export type SciverseLibraryImportResult = {
  entryId: string;
  message: string;
  pdfPath?: string;
  remoteContentNoteTitle?: string;
  resourceAttempts?: string[];
  status:
    | 'already_exists'
    | 'created_metadata_only'
    | 'created_with_pdf'
    | 'created_with_remote_content';
};

export type ConversationSourceLink =
  | LocalConversationSourceLink
  | SciverseConversationSourceLink;

export function isSciverseConversationSource(
  source: ConversationSourceLink
): source is SciverseConversationSourceLink {
  return source.provider === 'sciverse';
}

export function isLocalConversationSource(
  source: ConversationSourceLink
): source is LocalConversationSourceLink {
  return !isSciverseConversationSource(source);
}

export function conversationSourceKey(source: ConversationSourceLink) {
  return isSciverseConversationSource(source)
    ? `sciverse:${source.doc_id}:${source.chunk_id ?? ''}:${source.offset ?? ''}`
    : `local:${source.entry_id}:${source.segment_uid}`;
}

export function conversationSourceSnapshotKey(source: ConversationSourceLink) {
  return JSON.stringify([conversationSourceKey(source), source.quote,
    isSciverseConversationSource(source) ? source.page_no : source.page_idx]);
}

export type ConversationRole = 'user' | 'assistant';

export type AssistantToolTraceEvent = {
  arxivGate?: import('@/shared/lib/arxivGateStatus').ArxivGateStatus;
  researchCacheSource?: import('./researchApi').PaperCacheSource;
  /** A rejected read or invalid-argument call was subsequently corrected; the original failure remains in the trace. */
  recovered?: boolean;
  /** Host classification for a non-executed invalid-argument call; used to recognize a corrected retry. */
  failureCode?: 'TOOL_INVALID_ARGUMENTS';
  diagram?: import('@/modules/assistant/sdk/diagramArtifact').AssistantDiagramArtifact;
  researchPapers?: import('./researchApi').ResearchPaper[];
  durationMs?: number;
  researchSearch?: import('@/modules/assistant/research/arxivSearchContext').ArxivSearchContext;
  error?: string;
  id: string;
  input?: unknown;
  sources?: ConversationSourceLink[];
  status: 'running' | 'done' | 'error';
  summary?: string;
  toolName: string;
};

export type AssistantConversationMemory = {
  observed_markers?: string[];
  /** Automatic compaction summarizes a prefix and keeps this complete recent suffix verbatim. */
  retained_context?: {
    version: 2;
    messages: import('ai').ModelMessage[];
    profileId: string;
    model: string;
    protocol: string;
  };
  decisions: string[];
  entities: string[];
  last_user_goal: string | null;
  message_count: number;
  open_items: string[];
  pending_proposal_count: number;
  source_count: number;
  summary: string;
  updated_at: string;
  user_preferences: string[];
};

export type AssistantMessagePart =
  | { type: 'model-transcript'; transcript: import('../types/modelTranscript').AssistantModelTranscript }
  | { type: 'local-agent'; provider: 'claude' | 'codex' | 'opencode'; sessionId: string; initialized: boolean;
      contextState?: import('../types/modelContext').NativeContextState }
  | { type: 'text'; markdown: string }
  | { type: 'images'; images: AssistantImageAttachment[] }
  | { type: 'reasoning'; text: string }
  | { type: 'context'; items: AssistantContextItem[] }
  | {
      composer?: AssistantComposerSnapshot | null;
      items: AssistantContextItem[];
      plan?: AssistantContextPlan | null;
      type: 'context-snapshot';
    }
  | { plan: AssistantTaskPlan; type: 'plan' }
  | { task: AssistantTaskState; type: 'task-state' }
  | { run: AssistantAgentRun; type: 'agent-run' }
  | { memory: AssistantConversationMemory; type: 'memory' }
  | {
      args?: unknown;
      recovered?: boolean;
      id: string;
      status: AssistantToolTraceEvent['status'];
      toolName: string;
      type: 'tool-call';
    }
  | {
      id: string;
      diagram?: import('@/modules/assistant/sdk/diagramArtifact').AssistantDiagramArtifact;
      sourceLinks?: ConversationSourceLink[];
      researchPapers?: import('./researchApi').ResearchPaper[];
      arxivGate?: import('@/shared/lib/arxivGateStatus').ArxivGateStatus;
      researchCacheSource?: import('./researchApi').PaperCacheSource;
      researchSearch?: import('@/modules/assistant/research/arxivSearchContext').ArxivSearchContext;
      summary: string;
      toolName: string;
      type: 'tool-result';
    }
  | { source: ConversationSourceLink; type: 'source' }
  | { proposal: AssistantNoteProposal; type: 'note-proposal' }
  | { proposal: AssistantEntryMetaProposal; type: 'entry-meta-proposal' }
  | { proposal: AssistantTagProposal; type: 'tag-proposal' }
  | { id?: string; message: string; toolName?: string; type: 'error' };

export type ConversationMessage = {
  /** UI projection supplied when opening a reply outside its conversation. */
  conversation_id?: string;
  message_id: string;
  role: ConversationRole;
  content: string;
  source_links: ConversationSourceLink[];
  note_proposals?: AssistantNoteProposal[];
  parts?: AssistantMessagePart[];
  tool_events?: AssistantToolTraceEvent[];
  created_at: string;
};

export type Conversation = {
  id: string;
  title: string;
  scope_snapshot: ScopeSnapshot;
  messages: ConversationMessage[];
  created_at: string;
  updated_at: string;
};

export type ConversationMeta = Omit<Conversation, 'messages'> & {
  context_items?: AssistantContextItem[];
  message_count: number;
};

export type AgentRunRecord = {
  answerPreview?: string | null;
  conversationId?: string | null;
  durationMs?: number | null;
  endedAt?: string | null;
  entryId?: string | null;
  failedNodeCount: number;
  messageId?: string | null;
  nodeCount: number;
  question?: string | null;
  run: AssistantAgentRun;
  runId: string;
  savedAt: string;
  startedAt: string;
  status: AssistantAgentRun['status'] | string;
  subagentNodeCount: number;
  toolNodeCount: number;
};

export type AgentRunRecordSummary = Omit<AgentRunRecord, 'run'>;

export type ApplyNoteProposalReceipt = {
  action: string;
  contentHash: string;
  entryId: EntryId;
  noteId: NoteId | null;
  proposalId: string;
  segmentUid: string | null;
  taskId: string;
};

export type ApplyNoteProposalResponse =
  | { kind: 'applied'; receipt: ApplyNoteProposalReceipt }
  | { kind: 'conflict'; currentContentHash: string };

export type ReadSegmentContentResponse = {
  entry_id: EntryId;
  entry_title: string;
  segment_uid: string;
  page_idx: number;
  text: string;
  segment_type?: import('../types/domain').SegmentType | null;
  has_image?: boolean;
  image_id?: string | null;
};

export type EntryAssistantSource = ConversationSourceLink;

export type TagRecommendation = {
  confidence: number;
  dimension: string;
  path: string;
  reason: string;
  source: 'existing' | 'new';
};

export type AnalyzeEntryTagsResponse = {
  recommendations: TagRecommendation[];
  policy_version: string;
};

export type ReadEntryAssistantContextResponse = {
  has_pdf?: boolean;
  parsed_segment_count?: number;
  entry_id: EntryId;
  entry_title: string;
  markdown: string;
  sources: EntryAssistantSource[];
};

export type GetEntryOutlineResponse = {
  entry_id: EntryId;
  entry_title: string;
  compact_summary?: string;
  sections: Array<{
    section_id: string;
    title: string;
    level: number;
    section_path: string;
    role: string;
    segment_count: number;
    start_page_idx?: number;
    end_page_idx?: number;
    table_count?: number;
    figure_count?: number;
  }>;
};

export type AssistantContextSnapshotPinnedSegment = {
  entryId: EntryId;
  segmentUid: string;
};

export type AssistantEntrySnapshot = {
  revision?: string;
  entry_id: EntryId;
  entry_title: string;
  has_pdf: boolean;
  parse_status: string | null;
};

export type AssistantNoteSnapshot = {
  body_loaded?: boolean;
  revision?: string;
  entry_id: EntryId;
  entry_title: string;
  note_id: NoteId;
  note_title: string;
  markdown: string;
  markdown_char_count: number;
  source_link_count: number;
  truncated: boolean;
};

export type AssistantDocumentSnapshot = {
  entry_id: EntryId;
  entry_title: string;
  markdown: string;
  markdown_char_count: number;
  sources: EntryAssistantSource[];
  truncated: boolean;
};

export type AssistantPinnedSegmentSnapshot = {
  entry_id: EntryId;
  entry_title: string;
  segment_uid: string;
  page_idx: number;
  text: string;
  text_char_count: number;
  truncated: boolean;
  segment_type?: import('../types/domain').SegmentType | null;
  has_image?: boolean;
  image_id?: string | null;
  visual_segment_uid?: string | null;
};

export type AssistantContextSnapshot = {
  metadata_only?: boolean;
  active_entry: AssistantEntrySnapshot | null;
  active_note: AssistantNoteSnapshot | null;
  document: AssistantDocumentSnapshot | null;
  pinned_segments: AssistantPinnedSegmentSnapshot[];
  warnings: string[];
};

export type AssistantToolDescriptor = {
  name: string;
  description: string;
  parameters_schema: unknown;
};

export type AgentRuntimeTraceEvent = {
  elapsed_ms: number;
  id: string;
  label: string;
  summary: string;
};

export async function getLlmSettings(): Promise<LlmSettingsState> {
  return invoke<LlmSettingsState>('get_llm_settings');
}

export async function saveLlmSettings(settings: {
  apiKey?: string;
  apiProtocol?: LlmApiProtocol;
  baseUrl: string;
  maxContextLength?: number;
  maxOutputTokens?: number;
  model: string;
  name: string;
  profileId?: string;
  temperature?: number;
  topP?: number;
}): Promise<LlmSettingsState> {
  const nextSettings = await invoke<LlmSettingsState>('save_llm_settings', {
    request: {
      profile_id: settings.profileId ?? null,
      name: settings.name,
      base_url: settings.baseUrl,
      model: settings.model,
      api_key: settings.apiKey ?? null,
      max_context_length: settings.maxContextLength ?? null,
      temperature: settings.temperature ?? null,
      top_p: settings.topP ?? null,
      max_output_tokens: settings.maxOutputTokens ?? null,
      api_protocol: resolveLlmApiProtocol(settings.apiProtocol)
    }
  });
  publishLlmSettings(nextSettings);
  return nextSettings;
}

export async function clearLlmSettings(): Promise<void> {
  await invoke<void>('clear_llm_settings');
  publishLlmSettings({
    assistant_profile: null,
    assistant_profile_id: null,
    profiles: [],
    translation_profile: null,
    translation_profile_id: null
  });
}

export async function deleteLlmProfile(profileId: string): Promise<LlmSettingsState> {
  const nextSettings = await invoke<LlmSettingsState>('delete_llm_profile', {
    request: {
      profile_id: profileId
    }
  });
  publishLlmSettings(nextSettings);
  return nextSettings;
}

export async function setTaskLlmProfile(
  task: 'assistant' | 'translation',
  profileId: string | null,
  routing?: import('../lib/modelRouting').ModelRouting
): Promise<LlmSettingsState> {
  const nextSettings = await invoke<LlmSettingsState>('set_task_llm_profile', {
    request: {
      task,
      routing,
      profile_id: profileId
    }
  });
  publishLlmSettings(nextSettings);
  return nextSettings;
}

export async function loadPrompt(name: string): Promise<string> {
  return invoke<string>('load_prompt', { request: { name } });
}

export async function invokeAssistantTool<T = unknown>(name: string, args: unknown): Promise<T> {
  return invoke<T>('invoke_tool', { request: { name, args } });
}

export async function listTools(): Promise<AssistantToolDescriptor[]> {
  return invoke<AssistantToolDescriptor[]>('list_tools');
}

export async function loadAgentRuntimeSettings(
  root: string
): Promise<AgentRuntimeSettings | null> {
  return invoke<AgentRuntimeSettings | null>('load_agent_runtime_settings', {
    request: {
      root
    }
  });
}

export async function saveAgentRuntimeSettings(
  root: string,
  settings: AgentRuntimeSettings
): Promise<void> {
  return invoke<void>('save_agent_runtime_settings', {
    request: {
      root,
      settings
    }
  });
}

export async function saveAgentRun(
  root: string,
  args: {
    answerPreview?: string | null;
    conversationId?: string | null;
    entryId?: string | null;
    messageId?: string | null;
    question?: string | null;
    run: AssistantAgentRun;
  }
): Promise<void> {
  return invoke<void>('save_agent_run', {
    request: {
      root,
      run: {
        runId: args.run.id,
        conversationId: args.conversationId ?? null,
        entryId: args.entryId ?? null,
        messageId: args.messageId ?? null,
        question: args.question ?? null,
        answerPreview: args.answerPreview ?? null,
        run: args.run
      }
    }
  });
}

export async function listAgentRuns(
  root: string,
  filters: {
    conversationId?: string | null;
    entryId?: string | null;
    limit?: number;
    startedAfter?: string | null;
    startedBefore?: string | null;
    status?: string | null;
  } = {}
): Promise<AgentRunRecordSummary[]> {
  return invoke<AgentRunRecordSummary[]>('list_agent_runs', {
    request: {
      root,
      conversationId: filters.conversationId ?? null,
      entryId: filters.entryId ?? null,
      startedAfter: filters.startedAfter ?? null,
      startedBefore: filters.startedBefore ?? null,
      status: filters.status ?? null,
      limit: filters.limit ?? 50
    }
  });
}

export async function readAgentRun(root: string, runId: string): Promise<AgentRunRecord> {
  return invoke<AgentRunRecord>('read_agent_run', {
    request: {
      root,
      runId
    }
  });
}

export async function deleteAgentRun(root: string, runId: string): Promise<void> {
  return invoke<void>('delete_agent_run', {
    request: {
      root,
      runId
    }
  });
}

export async function pruneAgentRuns(
  root: string,
  filters: { keepLatest?: number | null; status?: string | null } = {}
): Promise<{ deletedCount: number }> {
  return invoke<{ deletedCount: number }>('prune_agent_runs', {
    request: {
      root,
      keepLatest: filters.keepLatest ?? null,
      status: filters.status ?? null
    }
  });
}

export async function openPathInFileManager(path: string): Promise<void> {
  return invoke<void>('open_path_in_file_manager', {
    request: {
      path
    }
  });
}

export async function searchSegmentsTool(args: {
  mode?: SearchMode;
  query: string;
  root: string;
  scopeEntryIds?: EntryId[];
  topK?: number;
  englishQuery?: string;
  subQueries?: string[];
}): Promise<SearchResults> {
  return invokeAssistantTool<SearchResults>('search_segments', {
    root: args.root,
    query: args.query,
    mode: args.mode ?? 'hybrid',
    scope_entry_ids: args.scopeEntryIds ?? [],
    top_k: args.topK ?? 8,
    english_query: args.englishQuery ?? null,
    sub_queries: args.subQueries ?? []
  });
}

export async function getEntryOutlineTool(args: {
  root: string;
  entryId: EntryId;
}): Promise<GetEntryOutlineResponse> {
  return invokeAssistantTool<GetEntryOutlineResponse>('get_entry_outline', {
    root: args.root,
    entry_id: args.entryId
  });
}

export async function readSegmentContent(args: {
  entryId: EntryId;
  root: string;
  segmentUid: string;
}): Promise<ReadSegmentContentResponse> {
  return invoke<ReadSegmentContentResponse>('read_segment_content', {
    request: {
      root: args.root,
      entry_id: args.entryId,
      segment_uid: args.segmentUid
    }
  });
}

export async function readEntryAssistantContext(args: {
  entryId: EntryId;
  root: string;
}): Promise<ReadEntryAssistantContextResponse> {
  return invoke<ReadEntryAssistantContextResponse>('read_entry_assistant_context', {
    request: {
      root: args.root,
      entry_id: args.entryId
    }
  });
}

export async function analyzeEntryTags(args: {
  entryId: EntryId;
  instruction: string;
  root: string;
}): Promise<AnalyzeEntryTagsResponse> {
  return invoke<AnalyzeEntryTagsResponse>('analyze_entry_tags', {
    request: {
      root: args.root,
      entry_id: args.entryId,
      instruction: args.instruction
    }
  });
}

export async function getAssistantContextSnapshot(args: {
  metadataOnly?: boolean;
  activeEntryId?: EntryId | null;
  activeNote?: { entryId: EntryId; noteId: NoteId } | null;
  documentCharBudget?: number;
  noteCharBudget?: number;
  pinnedSegments?: AssistantContextSnapshotPinnedSegment[];
  root: string;
}): Promise<AssistantContextSnapshot> {
  return invoke<AssistantContextSnapshot>('get_assistant_context_snapshot', {
    request: {
      root: args.root,
      metadata_only: args.metadataOnly ?? false,
      active_entry_id: args.activeEntryId ?? null,
      active_note: args.activeNote
        ? {
            entry_id: args.activeNote.entryId,
            note_id: args.activeNote.noteId
          }
        : null,
      pinned_segments: (args.pinnedSegments ?? []).map((segment) => ({
        entry_id: segment.entryId,
        segment_uid: segment.segmentUid
      })),
      document_char_budget: args.documentCharBudget ?? null,
      note_char_budget: args.noteCharBudget ?? null
    }
  });
}

export async function applyNoteProposal(
  root: string,
  taskId: string,
  proposalId: string
): Promise<ApplyNoteProposalResponse> {
  return invoke<ApplyNoteProposalResponse>('apply_note_proposal', {
    request: { proposalId, root, taskId }
  });
}

const CONVERSATION_LIST_CACHE_TTL_MS = 30_000;
const CONVERSATION_LIST_CACHE_LIMIT = 4;
const conversationListCache = new Map<
  string,
  { expiresAt: number; items: ConversationMeta[] }
>();
const conversationListRequests = new Map<string, Promise<ConversationMeta[]>>();

export function getCachedConversations(root: string): ConversationMeta[] | null {
  const cached = conversationListCache.get(root);
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) {
    conversationListCache.delete(root);
    return null;
  }
  return cached.items;
}

export function invalidateConversationCache(root: string) {
  conversationListCache.delete(root);
}

function upsertCachedConversation(root: string, conversation: Conversation) {
  const cached = conversationListCache.get(root);
  if (!cached) {
    return;
  }
  const meta = conversationMeta(conversation);
  const items = [
    meta,
    ...cached.items.filter((item) => item.id !== conversation.id)
  ].sort((left, right) => right.updated_at.localeCompare(left.updated_at));
  conversationListCache.set(root, {
    expiresAt: Date.now() + CONVERSATION_LIST_CACHE_TTL_MS,
    items
  });
}

function removeCachedConversation(root: string, conversationId: string) {
  const cached = conversationListCache.get(root);
  if (!cached) {
    return;
  }
  conversationListCache.set(root, {
    expiresAt: Date.now() + CONVERSATION_LIST_CACHE_TTL_MS,
    items: cached.items.filter((item) => item.id !== conversationId)
  });
}

function conversationMeta(conversation: Conversation): ConversationMeta {
  const contextItems = [...conversation.messages]
    .reverse()
    .filter((message) => message.role === 'user')
    .flatMap((message) => message.parts ?? [])
    .find((part) => part.type === 'context');
  return {
    context_items: contextItems?.type === 'context' ? contextItems.items : [],
    created_at: conversation.created_at,
    id: conversation.id,
    message_count: conversation.messages.length,
    scope_snapshot: conversation.scope_snapshot,
    title: conversation.title,
    updated_at: conversation.updated_at
  };
}

export async function listConversations(
  root: string,
  options: { force?: boolean } = {}
): Promise<ConversationMeta[]> {
  pruneConversationListCache();
  const cached = conversationListCache.get(root);
  if (!options.force && cached && cached.expiresAt > Date.now()) {
    return cached.items;
  }

  const pending = conversationListRequests.get(root);
  if (pending) {
    return pending;
  }

  const request = invoke<ConversationMeta[]>('list_conversations', {
    request: { root }
  })
    .then((items) => {
      conversationListCache.set(root, {
        expiresAt: Date.now() + CONVERSATION_LIST_CACHE_TTL_MS,
        items
      });
      trimConversationListCache();
      return items;
    })
    .finally(() => {
      conversationListRequests.delete(root);
    });
  conversationListRequests.set(root, request);
  return request;
}

function pruneConversationListCache() {
  const now = Date.now();
  for (const [root, cached] of conversationListCache) {
    if (cached.expiresAt <= now) conversationListCache.delete(root);
  }
}

function trimConversationListCache() {
  while (conversationListCache.size > CONVERSATION_LIST_CACHE_LIMIT) {
    const oldest = conversationListCache.keys().next().value;
    if (typeof oldest !== 'string') return;
    conversationListCache.delete(oldest);
  }
}

export async function loadConversation(root: string, conversationId: string): Promise<Conversation> {
  return invoke<Conversation>('load_conversation', {
    request: {
      root,
      conversation_id: conversationId
    }
  });
}

export async function deleteConversation(root: string, conversationId: string): Promise<void> {
  await invoke<void>('delete_conversation', {
    request: {
      root,
      conversation_id: conversationId
    }
  });
  removeCachedConversation(root, conversationId);
}

export async function renameConversation(
  root: string,
  conversationId: string,
  title: string
): Promise<Conversation> {
  const conversation = await invoke<Conversation>('rename_conversation', {
    request: {
      root,
      conversation_id: conversationId,
      title
    }
  });
  upsertCachedConversation(root, conversation);
  return conversation;
}

export async function createConversation(
  root: string,
  title: string,
  scopeSnapshot: ScopeSnapshot
): Promise<Conversation> {
  const conversation = await invoke<Conversation>('create_conversation', {
    request: {
      root,
      title,
      scope_snapshot: scopeSnapshot
    }
  });
  upsertCachedConversation(root, conversation);
  return conversation;
}

export async function appendConversationMessages(
  root: string,
  conversationId: string,
  messages: Array<{
    content: string;
    note_proposals?: AssistantNoteProposal[];
    parts?: AssistantMessagePart[];
    role: ConversationRole;
    source_links?: ConversationSourceLink[];
    tool_events?: AssistantToolTraceEvent[];
  }>
): Promise<Conversation> {
  const conversation = await invoke<Conversation>('append_conversation_messages', {
    request: {
      root,
      conversation_id: conversationId,
      messages: messages.map((message) => ({
        role: message.role,
        content: message.content,
        source_links: message.source_links ?? [],
        tool_events: message.tool_events ?? [],
        note_proposals: message.note_proposals ?? [],
        parts: message.parts ?? []
      }))
    }
  });
  upsertCachedConversation(root, conversation);
  return conversation;
}

export async function updateConversationMessage(
  root: string,
  conversationId: string,
  messageId: string,
  patch: {
    content?: string;
    note_proposals?: AssistantNoteProposal[];
    parts?: AssistantMessagePart[];
    source_links?: ConversationSourceLink[];
    tool_events?: AssistantToolTraceEvent[];
  }
): Promise<Conversation> {
  const conversation = await invoke<Conversation>('update_conversation_message', {
    request: {
      root,
      conversation_id: conversationId,
      message_id: messageId,
      content: patch.content ?? null,
      source_links: patch.source_links ?? null,
      tool_events: patch.tool_events ?? null,
      note_proposals: patch.note_proposals ?? null,
      parts: patch.parts ?? null
    }
  });
  upsertCachedConversation(root, conversation);
  return conversation;
}

export async function listMcpTools(root: string, serverId: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const callId = crypto.randomUUID();
  const cancel = () => { void invoke('cancel_mcp_call', { callId }).catch(() => undefined); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const catalog = await invoke<{ tools: Array<{ name: string; description?: string; inputSchema: unknown }> }>(
      'list_mcp_tools', { root, serverId, callId }
    );
    signal?.throwIfAborted();
    return catalog;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}

export async function invokeMcpTool(name: string, args: Record<string, unknown>, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const callId = crypto.randomUUID();
  const cancel = () => { void invoke('cancel_mcp_call', { callId }).catch(() => undefined); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const result = await invokeAssistantTool<{ output?: unknown; summary?: string }>(name, { ...args, call_id: callId });
    signal?.throwIfAborted();
    return result;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV3, simulateReadableStream } from 'ai/test';
import { jsonSchema, tool, type ToolSet } from 'ai';
import { DEFAULT_AGENT_RUNTIME_SETTINGS } from '@/shared/lib/agentRuntimeSettings';
import { invokeAssistantTool, listTools, type LlmProfile } from '@/shared/ipc/assistantApi';
import { runResearchTool } from '@/shared/ipc/researchApi';
import { createAssistantTools } from './tools';
import { createNeuinkModel } from './provider';
import { answerWithGroundedAgent } from './qna';
import { agentExecutors, createAgentDriver } from './agentDriver';
import { finalizeVerifiedProposals } from '../runtime/verifiedProposal';
import { DurableExecution, canReplayAssistantTool } from '../runtime/durableExecution';
import { Agent, AgentLoopGuard, AgentLoopGuardError, createAgentLoopState, RunBudget } from '../agent-core';
import { saveAgentExecution, type AgentExecutionRecord } from '@/shared/ipc/agentExecutionApi';

vi.mock('@/shared/ipc/agentExecutionApi', () => ({ saveAgentExecution: vi.fn(async (_, record) => ({ ...record, revision: record.revision + 1 })) }));
vi.mock('@/shared/ipc/researchApi', async original => ({ ...await original<typeof import('@/shared/ipc/researchApi')>(), runResearchTool: vi.fn() }));

vi.mock('./provider', () => ({ createNeuinkModel: vi.fn(), generationSettings: () => ({}) }));
vi.mock('@/shared/ipc/assistantApi', async (original) => ({
  ...await original<typeof import('@/shared/ipc/assistantApi')>(),
  loadPrompt: vi.fn(async () => '{{question}}'),
  listTools: vi.fn(async () => [{ name: 'read_segment_content', description: 'Read evidence', parameters_schema: {
    type: 'object', properties: { entry_id: { type: 'string' }, segment_uid: { type: 'string' } }, required: ['entry_id', 'segment_uid']
  } }]),
  invokeAssistantTool: vi.fn(async () => ({ entry_id: 'entry', entry_title: 'Paper', segment_uid: 's1', page_idx: 2, text: 'The trial enrolled 42 participants.' }))
}));
const profile = { id: 'test', model: 'test', base_url: 'https://example.invalid', api_key: null } as LlmProfile;
const scope = { entry_ids: ['entry'], entry_titles: ['Paper'], tag_ids: [], tag_names: [] };

function fakeModel(turns: Array<{ text?: string; error?: Error; effect?: () => void; truncated?: boolean;
  call?: { name: string; args: unknown }; calls?: Array<{ name: string; args: unknown }> }>) {
  let index = 0;
  return new MockLanguageModelV3({ doStream: async () => {
    const turn = turns[index++];
    if (!turn) throw new Error('Unexpected provider turn');
    turn.effect?.();
    if (turn.error) throw turn.error;
    const calls = turn.calls ?? (turn.call ? [turn.call] : []);
    return { stream: simulateReadableStream({ chunks: [
      { type: 'stream-start', warnings: [] },
      ...(calls.length ? calls.map((call, callIndex) => ({ type: 'tool-call' as const,
        toolCallId: turn.calls ? `call-${index}-${callIndex}` : `call-${index}`, toolName: call.name, input: JSON.stringify(call.args) })) : [
        { type: 'text-start' as const, id: 'text' }, { type: 'text-delta' as const, id: 'text', delta: turn.text! }, { type: 'text-end' as const, id: 'text' }
      ]),
      { type: 'finish', finishReason: { unified: turn.truncated ? 'length' : calls.length ? 'tool-calls' : 'stop', raw: turn.truncated ? 'length' : calls.length ? 'tool_calls' : 'stop' },
        usage: { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 10, text: 10, reasoning: 0 } } }
    ] }) };
  } });
}
beforeEach(() => vi.clearAllMocks());

describe('production agent wiring', () => {
  it('overlaps a provider multi-call read turn and preserves distinct evidence citations', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const read: typeof invokeAssistantTool = async (_name, args) => {
      const uid = (args as { segment_uid: string }).segment_uid;
      if (uid === 's1') await gate;
      return { entry_id: 'entry', entry_title: 'Paper', segment_uid: uid, page_idx: uid === 's1' ? 0 : 1,
        text: 'The trial enrolled 42 participants.' } as never;
    };
    vi.mocked(invokeAssistantTool).mockImplementationOnce(read).mockImplementationOnce(read);
    const model = fakeModel([{ calls: ['s1', 's2'].map(segment_uid => ({ name: 'read_segment_content',
      args: { entry_id: 'entry', segment_uid } })) }, { text: '两个片段均报告了 42 名参与者 [S1] [S2]。' }]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const running = answerWithGroundedAgent({ question: '读取 s1 和 s2 两个片段的参与人数', root: 'fixture', scope, settings: profile });
    await vi.waitFor(() => expect(invokeAssistantTool).toHaveBeenCalledTimes(2), { timeout: 5000 });
    release();
    const result = await running;
    expect(new Set(result.sources.flatMap(source => 'segment_uid' in source ? [source.segment_uid] : []))).toEqual(new Set(['s1', 's2']));
    expect(model.doStreamCalls).toHaveLength(2);
    const continuation = JSON.stringify(model.doStreamCalls[1].prompt);
    expect(continuation.indexOf('call-1-0')).toBeLessThan(continuation.indexOf('call-1-1'));
  });
  it('persists a failed read, skips repeated denied URLs, searches another source and finishes', async () => {
    vi.mocked(listTools).mockResolvedValueOnce([
      { name: 'read_webpage', description: 'Read', parameters_schema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } },
      { name: 'search_web', description: 'Search', parameters_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } }
    ]);
    vi.mocked(runResearchTool).mockRejectedValueOnce(new Error('远程服务返回 HTTP 403'))
      .mockResolvedValueOnce({ results: [] });
    const model = fakeModel([
      { call: { name: 'read_webpage', args: { url: 'https://example.org/paper' } } },
      { call: { name: 'read_webpage', args: { url: 'https://example.org/paper#title' } } },
      { call: { name: 'search_web', args: { query: 'paper alternative public source' } } },
      { text: '原页面拒绝访问；替代检索未找到可验证结果，无法确认全文。' }
    ]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const loopGuard = new AgentLoopGuard(createAgentLoopState('Read paper'));
    const runtime = await createAssistantTools({ root: 'fixture', scope, loopGuard });
    const saved = vi.fn(async () => {});
    const agent = new Agent({ driver: createAgentDriver({ settings: profile, system: '', tools: runtime.tools }),
      tools: agentExecutors(runtime.tools), messages: [{ role: 'user' as const, content: 'Read paper' }],
      budget: new RunBudget(), saveCheckpoint: saved, canReplayTool: canReplayAssistantTool,
      beforeTurn: () => loopGuard.startTurn(), isFatal: error => error instanceof AgentLoopGuardError });
    expect(await agent.run()).toContain('原页面拒绝访问');
    expect(runResearchTool).toHaveBeenCalledTimes(2);
    expect(vi.mocked(runResearchTool).mock.calls.map(call => call[0])).toEqual(['read_webpage', 'search_web']);
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain('其他公开来源');
    expect(JSON.stringify(model.doStreamCalls[2].prompt)).toContain('TOOL_REPEAT_SKIPPED');
    expect(runtime.events.map(event => event.status)).toEqual(['error', 'error', 'done']);
    expect(saved).toHaveBeenCalled();
  });
  it.each(['read_webpage', 'search_web', 'search_papers'])('continues after a durable %s timeout instead of reporting uncertain writes', async name => {
    vi.mocked(createNeuinkModel).mockReturnValue(fakeModel([
      { call: { name, args: {} } }, { text: '暂时无法访问该来源，以下仅整理已知信息。' }
    ]));
    const execute = vi.fn(async (): Promise<unknown> => { throw new Error('远程连接失败或超时'); });
    const tools: ToolSet = { [name]: tool({ inputSchema: jsonSchema({ type: 'object', properties: {} }), execute }) };
    const agent = new Agent({ driver: createAgentDriver({ settings: profile, system: '', tools }), tools: agentExecutors(tools),
      messages: [{ role: 'user' as const, content: 'Search' }], budget: new RunBudget(),
      saveCheckpoint: async () => {}, canReplayTool: canReplayAssistantTool });
    expect(await agent.run()).toContain('仅整理已知');
    expect(execute).toHaveBeenCalledOnce();
    expect(JSON.stringify(agent.messages)).toContain('error-text');
  });
  it('asks the model to correct paper recommendations with IDs absent from actual retrieval', async () => {
    const model = fakeModel([
      { text: '```neuink-papers\n{"items":[{"ref":"research:invented","reason":"A claim"}]}\n```' },
      { text: '没有可验证的论文记录，无法给出推荐。' }
    ]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const result = await answerWithGroundedAgent({ question: '推荐论文', root: 'fixture', scope, settings: profile });
    expect(result.answer).toContain('没有可验证');
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain('not retrieved in this run');
    expect(invokeAssistantTool).not.toHaveBeenCalled();
  });
  it('returns an unavailable-tool error for disabled search and lets the model synthesize', async () => {
    const model = fakeModel([
      { call: { name: 'search_web', args: { query: 'ACL code completion' } } },
      { text: 'Web search is unavailable; no web search was performed.' }
    ]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const result = await answerWithGroundedAgent({ question: 'Search ACL papers', root: 'fixture', scope, settings: profile });
    expect(result.answer).toContain('unavailable');
    const continuation = JSON.stringify(model.doStreamCalls[1].prompt);
    expect(continuation).toContain('TOOL_NOT_AVAILABLE');
    expect(continuation).not.toContain('Tool arguments are invalid');
    expect(invokeAssistantTool).not.toHaveBeenCalled();
    expect(model.doStreamCalls[0].tools?.some(t => t.type === 'function' && t.name === 'search_web')).toBe(false);
  });
  it('corrects wrong paper-search fields without calling the service with invalid input', async () => {
    const model = fakeModel([
      { call: { name: 'search_papers', args: { query: 'ACL code', top_k: '10' } } },
      { call: { name: 'search_papers', args: { query: 'ACL code', limit: 10 } } },
      { text: 'Summary of the actual result' }
    ]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const execute = vi.fn(async (_input: unknown) => ({ papers: [] }));
    const tools: ToolSet = { search_papers: tool({ inputSchema: jsonSchema({
      type: 'object', additionalProperties: false, properties: { query: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 10 } }, required: ['query']
    }), execute }) };
    const agent = new Agent({ driver: createAgentDriver({ settings: profile, system: '', tools }), tools: agentExecutors(tools), messages: [{ role: 'user' as const, content: 'Search ACL papers' }], budget: new RunBudget() });
    expect(await agent.run()).toBe('Summary of the actual result');
    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0][0]).toEqual({ query: 'ACL code', limit: 10 });
    const continuation = JSON.stringify(model.doStreamCalls[1].prompt);
    expect(continuation).toContain('TOOL_INVALID_ARGUMENTS');
    expect(continuation).toContain('argumentErrors');
    expect(continuation).toContain('unexpected property');
  });
  it('forces synthesis after repeated unavailable calls instead of spending all twelve turns', async () => {
    const model = fakeModel([
      ...Array.from({ length: 3 }, () => ({ call: { name: 'search_web', args: { query: 'ACL' } } })),
      { text: 'Search unavailable; no results to verify.' }
    ]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const agent = new Agent({ driver: createAgentDriver({ settings: profile, system: '', tools: {} }), tools: {}, messages: [{ role: 'user' as const, content: 'Search ACL papers' }], budget: new RunBudget() });
    expect(await agent.run()).toContain('unavailable');
    expect(model.doStreamCalls).toHaveLength(4);
    // AI SDK omits tool_choice entirely when the declaration list is empty.
    expect(model.doStreamCalls[3].tools).toBeUndefined();
    expect(JSON.stringify(model.doStreamCalls[3].prompt)).toContain('No more tool calls are permitted');
  });
  it('spends the final turn summarizing rather than making another search', async () => {
    const model = fakeModel([
      { call: { name: 'search_web', args: { query: 'ACL' } } },
      { text: 'Partial results, with limitations.' }
    ]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const execute = vi.fn(async () => ({ results: [] }));
    const tools: ToolSet = { search_web: tool({ inputSchema: jsonSchema({ type: 'object', properties: { query: { type: 'string' } } }), execute }) };
    const agent = new Agent({ driver: createAgentDriver({ settings: profile, system: '', tools }), tools: agentExecutors(tools), messages: [{ role: 'user' as const, content: 'Search ACL papers' }], budget: new RunBudget(), maxTurns: 2 });
    expect(await agent.run()).toContain('Partial');
    expect(execute).toHaveBeenCalledOnce();
    expect(model.doStreamCalls[1].tools).toEqual(model.doStreamCalls[0].tools);
    expect(model.doStreamCalls[1].toolChoice).toEqual({ type: 'none' });
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain('Give the final answer now');
  });
  it('reserves a correction turn and never streams a textual tool envelope as the answer', async () => {
    const raw = '<tool_call><function=search_papers><parameter=query>traffic graph</parameter></function></tool_call>';
    const model = fakeModel([
      ...Array.from({ length: 9 }, () => ({ call: { name: 'read_note', args: {} } })),
      { text: raw }, { text: '已根据读到的资料给出结论。' }
    ]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const onDelta = vi.fn();
    const execute = vi.fn(async () => ({ text: 'evidence' }));
    const tools: ToolSet = { read_note: tool({ inputSchema: jsonSchema({ type: 'object', properties: {} }), execute }) };
    const agent = new Agent({ driver: createAgentDriver({ settings: profile, system: '', tools, onDelta }),
      tools: agentExecutors(tools), messages: [{ role: 'user' as const, content: 'Summarize' }],
      budget: new RunBudget(), maxTurns: 12, synthesisReserveTurns: 2,
      verify: text => text ? undefined : '请根据已经取得的资料回答。' });
    expect(await agent.run()).toBe('已根据读到的资料给出结论。');
    expect(execute).toHaveBeenCalledTimes(9);
    expect(model.doStreamCalls[9].tools).toEqual(model.doStreamCalls[0].tools);
    expect(model.doStreamCalls[9].toolChoice).toEqual({ type: 'none' });
    expect(JSON.stringify(model.doStreamCalls[10].prompt)).toContain('请根据已经取得的资料回答');
    expect(onDelta.mock.calls.flat().join('')).not.toContain('<tool_call>');
    expect(JSON.stringify(agent.messages)).not.toContain('<tool_call>');
  });
  it('keeps declarations stable after six searches and rejects further calls before execution', async () => {
    const model = fakeModel([
      ...Array.from({ length: 7 }, (_, i) => ({ call: { name: 'search_web', args: { query: `ACL variant ${i}` } } })),
      { text: 'Summary with incomplete coverage.' }
    ]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const execute = vi.fn(async () => ({ results: [] }));
    const tools: ToolSet = { search_web: tool({ inputSchema: jsonSchema({ type: 'object', properties: { query: { type: 'string' } } }), execute }) };
    const agent = new Agent({ driver: createAgentDriver({ settings: profile, system: '', tools }), tools: agentExecutors(tools),
      messages: [{ role: 'user' as const, content: 'Search ACL papers' }], budget: new RunBudget() });
    expect(await agent.run()).toContain('incomplete');
    expect(execute).toHaveBeenCalledTimes(6);
    expect(model.doStreamCalls[6].tools).toEqual(model.doStreamCalls[0].tools);
    expect(JSON.stringify(model.doStreamCalls[7].prompt)).toContain('TOOL_NOT_AVAILABLE');
  });
  it('never executes a provider tool call during forced final synthesis', async () => {
    vi.mocked(createNeuinkModel).mockReturnValue(fakeModel([{ call: { name: 'write', args: {} } }]));
    const execute = vi.fn(async () => 'written');
    const tools: ToolSet = { write: tool({ inputSchema: jsonSchema({ type: 'object', properties: {} }), execute }) };
    const agent = new Agent({ driver: createAgentDriver({ settings: profile, system: '', tools }), tools: agentExecutors(tools),
      messages: [{ role: 'user' as const, content: 'Write' }], budget: new RunBudget(), maxTurns: 1 });
    await expect(agent.run()).rejects.toThrow('未执行这些操作');
    expect(execute).not.toHaveBeenCalled();
  });
  it('waits for structured choices, then still requires separate write approval', async () => {
    const model = fakeModel([
      { call: { name: 'ask_user', args: { title: '选择输出', previewMarkdown: '## 研究问题\n\n## 方法', questions: [
        { id: 'output', title: '如何继续？', multiple: false, options: [{ id: 'entry', label: '新建条目' }, { id: 'chat', label: '仅回答' }] }
      ] } } },
      { call: { name: 'create_entry', args: { title: 'WireWay' } } }, { text: '已完成。' }
    ]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const settings = structuredClone(DEFAULT_AGENT_RUNTIME_SETTINGS);
    let answer!: (value: import('../runtime/userInput').UserInputAnswers) => void;
    let confirm!: (value: boolean) => void;
    const requestInput = vi.fn((_request: import('../runtime/userInput').UserInputRequest) => new Promise<import('../runtime/userInput').UserInputAnswers>(resolve => { answer = resolve; }));
    const approval = vi.fn(() => new Promise<boolean>(resolve => { confirm = resolve; }));
    const create = vi.fn(async (title: string) => ({ id: 'new', title, description: '', updatedAt: '' }));
    const result = answerWithGroundedAgent({ root: 'fixture', question: '准备资料', scope, settings: profile,
      activeExecution: { agent: settings.mainAssistant }, runtimeSettings: settings,
      invocationPlan: { executionMode: 'act', enabledToolIds: ['create_entry'], mainAssistantId: 'main-assistant', missing: [], mode: 'agent_execute', rationale: '', subagentTasks: [], writePolicy: 'proposal_only' },
      requestUserInput: requestInput, requestToolApproval: approval, onCreateEntry: create });
    await vi.waitFor(() => expect(requestInput).toHaveBeenCalledOnce());
    expect(model.doStreamCalls).toHaveLength(1);
    expect(requestInput.mock.calls[0][0]).toMatchObject({ title: '选择输出', previewMarkdown: '## 研究问题\n\n## 方法' });
    expect(create).not.toHaveBeenCalled();
    answer({ output: { selected: ['entry'], text: '请继续' } });
    await vi.waitFor(() => expect(approval).toHaveBeenCalledOnce());
    expect(create).not.toHaveBeenCalled();
    confirm(true);
    const completed = await result;
    expect(completed.answer).toBe('已完成。');
    expect(completed.toolEvents).toContainEqual(expect.objectContaining({ toolName: 'ask_user', status: 'done', summary: expect.stringContaining('新建条目') }));
    expect(create).toHaveBeenCalledTimes(1);
    const secondPrompt = JSON.stringify(model.doStreamCalls[1].prompt);
    expect(secondPrompt).toContain('writeApproved');
    expect(secondPrompt).toContain('false');
  });
  it('waits for explicit host confirmation before creating an entry through the real tool registry', async () => {
    const model = fakeModel([{ call: { name: 'create_entry', args: { title: 'Confirmed entry' } } }, { text: 'Created.' }]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const settings = structuredClone(DEFAULT_AGENT_RUNTIME_SETTINGS);
    let confirm!: (value: boolean) => void;
    const requestApproval = vi.fn(() => new Promise<boolean>(resolve => { confirm = resolve; }));
    const create = vi.fn(async (title: string) => ({ id: 'created', title, description: '', updatedAt: '' }));
    const pending = answerWithGroundedAgent({
      activeExecution: { agent: settings.mainAssistant }, runtimeSettings: settings,
      invocationPlan: { executionMode: 'act', enabledToolIds: ['create_entry'], mainAssistantId: 'main-assistant', missing: [], mode: 'agent_execute', rationale: '', subagentTasks: [], writePolicy: 'proposal_only' },
      question: 'Create an entry', root: 'fixture', scope, settings: profile, requestToolApproval: requestApproval, onCreateEntry: create
    });
    await vi.waitFor(() => expect(requestApproval).toHaveBeenCalledOnce());
    expect(create).not.toHaveBeenCalled();
    expect(requestApproval.mock.calls[0]).toEqual([{ toolName: 'create_entry', toolCallId: 'call-1', input: { title: 'Confirmed entry' } }, undefined]);
    confirm(true);
    expect((await pending).answer).toBe('Created.');
    expect(create).toHaveBeenCalledExactlyOnceWith('Confirmed entry');
  });
  it('returns missing citation placement to the model and accepts only the corrected note', async () => {
    const args = { action: 'create', target: 'markdown_note', entry_id: 'entry', title: 'Trial', source_markers: ['S1'] };
    const model = fakeModel([
      { call: { name: 'read_segment_content', args: { entry_id: 'entry', segment_uid: 's1' } } },
      { call: { name: 'note_propose_create', args: { ...args, markdown: '42 participants.' } } },
      { call: { name: 'note_propose_create', args: { ...args, markdown: '42 participants [S1].\n\nFollow-up questions.' } } },
      { text: 'Prepared a note [S1].' }
    ]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const runtimeSettings = structuredClone(DEFAULT_AGENT_RUNTIME_SETTINGS);
    const result = await answerWithGroundedAgent({
      activeExecution: { agent: runtimeSettings.mainAssistant }, runtimeSettings,
      invocationPlan: { enabledToolIds: ['read_segment_content', 'note_propose_create'],
        mainAssistantId: 'main-assistant', missing: [], mode: 'agent_execute', rationale: '',
        subagentTasks: [], writePolicy: 'proposal_only' },
      question: 'Prepare a grounded note.', root: 'fixture', scope, settings: profile,
      plan: { citationPolicy: 'required', capabilities: [], intent: 'note_create', noteAction: 'create',
        needsNoteProposal: true, target: { kind: 'markdown_note', entryId: 'entry' } } as never
    });
    expect(result.noteProposals).toHaveLength(1);
    expect(result.noteProposals![0].markdown).toBe('42 participants [S1].\n\nFollow-up questions.');
    expect(JSON.stringify(model.doStreamCalls[2].prompt)).toContain('TOOL_PREFLIGHT_FAILED');
    expect(JSON.stringify(model.doStreamCalls[2].prompt)).toContain('no inline citation');
    expect(JSON.stringify(model.doStreamCalls[2].prompt)).toContain('beside its supported claim');
    expect(invokeAssistantTool).toHaveBeenCalledTimes(1);
  });
  it('never executes a tool call from a length-truncated provider response', async () => {
    vi.mocked(createNeuinkModel).mockReturnValue(fakeModel([
      { truncated: true, call: { name: 'write', args: {} } }, { text: 'No action was taken.' }
    ]));
    const execute = vi.fn(async () => 'written');
    const tools: ToolSet = { write: tool({ inputSchema: jsonSchema({ type: 'object', properties: {} }), execute }) };
    const agent = new Agent({ driver: createAgentDriver({ settings: profile, system: '', tools }),
      tools: agentExecutors(tools), messages: [{ role: 'user' as const, content: 'Write' }], budget: new RunBudget() });
    expect(await agent.run()).toBe('No action was taken.');
    expect(execute).not.toHaveBeenCalled();
  });
  it('resumes persisted evidence and pending proposals without rereading or proposing twice', async () => {
    const runtimeSettings = structuredClone(DEFAULT_AGENT_RUNTIME_SETTINGS);
    const options = {
      activeExecution: { agent: runtimeSettings.mainAssistant }, runtimeSettings,
      invocationPlan: { enabledToolIds: ['read_segment_content', 'note_propose_create'], requiredToolIds: ['read_segment_content', 'note_propose_create'],
        mainAssistantId: 'main-assistant', missing: [], mode: 'agent_execute', rationale: '', subagentTasks: [], writePolicy: 'proposal_only' },
      question: 'Read and draft a note.', root: 'fixture', scope, settings: profile,
      plan: { citationPolicy: 'required', capabilities: [], intent: 'note_create', noteAction: 'create', needsNoteProposal: true,
        target: { kind: 'markdown_note', entryId: 'entry' } }
    } as unknown as Parameters<typeof answerWithGroundedAgent>[0];
    const first = fakeModel([
      { call: { name: 'read_segment_content', args: { entry_id: 'entry', segment_uid: 's1' } } },
      { call: { name: 'note_propose_create', args: { action: 'create', target: 'markdown_note', entry_id: 'entry', title: 'Trial note', markdown: '42 participants [S1].', source_markers: ['S1'] } } }
    ]);
    vi.mocked(createNeuinkModel).mockReturnValue(first);
    const budget = new RunBudget();
    const record: AgentExecutionRecord = { id: 'execution-1', conversationId: 'conversation', revision: 0, status: 'running', updatedAt: '', payload: {} };
    await expect(answerWithGroundedAgent({ ...options, budget, execution: new DurableExecution('fixture', record, budget) })).rejects.toThrow('Unexpected provider turn');
    const saves = vi.mocked(saveAgentExecution).mock.calls;
    const persisted = structuredClone(saves[saves.length - 1][1]);
    const restoredBudget = new RunBudget();
    restoredBudget.restore(persisted.payload.budget as ReturnType<RunBudget['snapshot']>);
    const second = fakeModel([{ text: 'The note is ready for review [S1].' }]);
    vi.mocked(createNeuinkModel).mockReturnValue(second);
    const result = await answerWithGroundedAgent({ ...options, budget: restoredBudget, execution: new DurableExecution('fixture', persisted, restoredBudget) });
    expect(invokeAssistantTool).toHaveBeenCalledTimes(1);
    expect(second.doStreamCalls).toHaveLength(1);
    expect(result.noteProposals).toHaveLength(1);
    expect(result.noteProposals![0].sources[0]).toMatchObject({ marker: 'S1', pageIdx: 2, segmentUid: 's1' });
    expect(restoredBudget.turns).toBe(4);
    expect(restoredBudget.toolCalls).toBe(2);
  });
  it('reads a paper and produces a pending note with verifiable local Source Link coordinates', async () => {
    const model = fakeModel([
      { call: { name: 'read_segment_content', args: { entry_id: 'entry', segment_uid: 's1' } } },
      { call: { name: 'note_propose_create', args: { action: 'create', target: 'markdown_note', entry_id: 'entry', title: 'Trial note', markdown: '42 participants [S1].', source_markers: ['S1'] } } },
      { text: 'Prepared a note for review [S1].' }
    ]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const runtimeSettings = structuredClone(DEFAULT_AGENT_RUNTIME_SETTINGS);
    const result = await answerWithGroundedAgent({
      activeExecution: { agent: runtimeSettings.mainAssistant }, runtimeSettings,
      invocationPlan: { enabledToolIds: ['read_segment_content', 'note_propose_create'], requiredToolIds: ['read_segment_content', 'note_propose_create'],
        mainAssistantId: 'main-assistant', missing: [], mode: 'agent_execute', rationale: '', subagentTasks: [], writePolicy: 'proposal_only' },
      question: 'Read the paper and prepare a note.', root: 'fixture', scope, settings: profile,
      plan: { citationPolicy: 'required', capabilities: [], intent: 'note_create', noteAction: 'create', needsNoteProposal: true,
        target: { kind: 'markdown_note', entryId: 'entry' } } as never
    });
    expect(result.agentLoopState?.status).toBe('awaiting_approval');
    expect(result.noteProposals).toHaveLength(1);
    expect(result.noteProposals![0].sources[0]).toMatchObject({ entryId: 'entry', segmentUid: 's1', pageIdx: 2, marker: 'S1' });
    const verified = finalizeVerifiedProposals(result.noteProposals!, 'task')[0];
    expect(verified.proposalDigest).toBeTruthy();
    const tampered = finalizeVerifiedProposals([{ ...result.noteProposals![0], markdown: 'changed' }], 'task')[0];
    expect(tampered.proposalDigest).not.toBe(verified.proposalDigest);
    expect(invokeAssistantTool).toHaveBeenCalledTimes(1); // No workspace write during generation.
  });

  it('uses the same loop for a child and carries its actual evidence into the parent answer', async () => {
    const model = fakeModel([
      { call: { name: 'task_run_subagent', args: { agent_id: 'evidence-agent', instruction: 'Read entry/s1 and cite it.' } } },
      { call: { name: 'read_segment_content', args: { entry_id: 'entry', segment_uid: 's1' } } },
      { text: '42 participants [S1].' },
      { text: 'The paper reports 42 participants [S1].' }
    ]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    const runtimeSettings = structuredClone(DEFAULT_AGENT_RUNTIME_SETTINGS);
    runtimeSettings.subagents[0].enabled = true;
    const result = await answerWithGroundedAgent({
      activeExecution: { agent: runtimeSettings.mainAssistant }, runtimeSettings,
      invocationPlan: { enabledToolIds: ['task_run_subagent', 'read_segment_content'], requiredToolIds: ['task_run_subagent'],
        mainAssistantId: 'main-assistant', missing: [], mode: 'agent_execute', rationale: '', subagentTasks: [], writePolicy: 'chat_only' },
      question: 'Delegate evidence reading.', root: 'fixture', scope, settings: profile,
      plan: { citationPolicy: 'required', capabilities: [], intent: 'paper_qa' } as never
    });
    expect(result.answer).toContain('[S1]');
    expect(result.sources).toEqual([{ entry_id: 'entry', entry_title: 'Paper', page_idx: 2, segment_uid: 's1', quote: 'The trial enrolled 42 participants.' }]);
    expect(result.agentLoopState?.status).toBe('completed');
    expect(model.doStreamCalls).toHaveLength(4);
    expect(invokeAssistantTool).toHaveBeenCalledExactlyOnceWith('read_segment_content', { root: 'fixture', entry_id: 'entry', segment_uid: 's1' });
    const parentContinuation = model.doStreamCalls[3].prompt;
    expect(JSON.stringify(parentContinuation)).toContain('42 participants [S1]');
  });
  it('resumes the same interrupted child actor with its saved source ledger and budget', async () => {
    const controller = new AbortController();
    const runtimeSettings = structuredClone(DEFAULT_AGENT_RUNTIME_SETTINGS);
    runtimeSettings.subagents[0].enabled = true;
    const options = {
      activeExecution: { agent: runtimeSettings.mainAssistant }, runtimeSettings,
      invocationPlan: { enabledToolIds: ['task_run_subagent', 'read_segment_content'], requiredToolIds: ['task_run_subagent'],
        mainAssistantId: 'main-assistant', missing: [], mode: 'agent_execute', rationale: '', subagentTasks: [], writePolicy: 'chat_only' },
      question: 'Delegate evidence reading.', root: 'fixture', scope, settings: profile,
      plan: { citationPolicy: 'required', capabilities: [], intent: 'paper_qa' }
    } as unknown as Parameters<typeof answerWithGroundedAgent>[0];
    vi.mocked(createNeuinkModel).mockReturnValue(fakeModel([
      { call: { name: 'task_run_subagent', args: { agent_id: 'evidence-agent', instruction: 'Read entry/s1 and cite it.' } } },
      { call: { name: 'read_segment_content', args: { entry_id: 'entry', segment_uid: 's1' } } },
      { effect: () => controller.abort(new Error('User stopped')), error: new Error('User stopped') }
    ]));
    const budget = new RunBudget();
    const record: AgentExecutionRecord = { id: 'execution-child', conversationId: 'conversation', revision: 0, status: 'running', updatedAt: '', payload: {} };
    const execution = new DurableExecution('fixture', record, budget);
    await expect(answerWithGroundedAgent({ ...options, budget, execution, abortSignal: controller.signal })).rejects.toThrow('User stopped');
    await execution.flush();
    const saved = structuredClone(record);
    const restoredBudget = new RunBudget();
    restoredBudget.restore(saved.payload.budget as ReturnType<RunBudget['snapshot']>);
    const second = fakeModel([{ text: '42 participants [S1].' }, { text: 'The trial had 42 participants [S1].' }]);
    vi.mocked(createNeuinkModel).mockReturnValue(second);
    const result = await answerWithGroundedAgent({ ...options, budget: restoredBudget,
      execution: new DurableExecution('fixture', saved, restoredBudget) });
    expect(invokeAssistantTool).toHaveBeenCalledTimes(1);
    expect(second.doStreamCalls).toHaveLength(2);
    expect(result.sources[0]).toMatchObject({ segment_uid: 's1', page_idx: 2 });
    expect(restoredBudget.toolCalls).toBe(2);
    expect(restoredBudget.turns).toBe(5);
  });

  it('validates JSON-schema arguments before touching the application service', async () => {
    const execute = vi.fn(async () => 'saved');
    const tools: ToolSet = { change: tool({ inputSchema: jsonSchema({ type: 'object', properties: { value: { type: 'integer' } }, required: ['value'], additionalProperties: false }), execute }) };
    const run = agentExecutors(tools).change;
    await expect(run({ value: 'wrong' }, { id: '1' })).rejects.toThrow('Invalid arguments');
    expect(execute).not.toHaveBeenCalled();
    expect(await run({ value: 3 }, { id: '2' })).toBe('saved');
    expect(execute).toHaveBeenCalledOnce();
  });

  it('fails instead of inventing citation sources or switching to a fallback pipeline', async () => {
    const model = fakeModel([{ text: 'Claim [S999]' }, { text: 'Claim [S999]' }, { text: 'Claim [S999]' }]);
    vi.mocked(createNeuinkModel).mockReturnValue(model);
    await expect(answerWithGroundedAgent({ question: 'Question', root: 'fixture', scope, settings: profile })).rejects.toThrow('未满足');
    expect(invokeAssistantTool).not.toHaveBeenCalled();
    expect(model.doStreamCalls).toHaveLength(3);
  });
});

it('recovers an empty provider stream through a single non-streaming request', async () => {
  const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 4, text: 4, reasoning: 0 } };
  const model = new MockLanguageModelV3({
    doStream: async () => ({ stream: simulateReadableStream({ chunks: [
      { type: 'stream-start', warnings: [] },
      { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage }
    ] }) }),
    doGenerate: async () => ({ content: [{ type: 'text', text: '正常回答' }], finishReason: { unified: 'stop', raw: 'stop' }, usage, warnings: [] })
  });
  vi.mocked(createNeuinkModel).mockReturnValue(model);
  const driver = createAgentDriver({ settings: profile, system: '', tools: {} });
  const result = await driver.turn([{ role: 'user', content: '你好' }]);
  expect(result.text).toBe('正常回答');
  expect(model.doStreamCalls).toHaveLength(1);
  expect(model.doGenerateCalls).toHaveLength(1);
});

it('reports an empty model response after one compatibility retry, not a citation failure', async () => {
  const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 0, text: 0, reasoning: 0 } };
  const model = new MockLanguageModelV3({
    doStream: async () => ({ stream: simulateReadableStream({ chunks: [
      { type: 'stream-start', warnings: [] }, { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage }
    ] }) }),
    doGenerate: async () => ({ content: [], finishReason: { unified: 'stop', raw: 'stop' }, usage, warnings: [] })
  });
  vi.mocked(createNeuinkModel).mockReturnValue(model);
  const driver = createAgentDriver({ settings: profile, system: '', tools: {} });
  await expect(driver.turn([{ role: 'user', content: '你好' }])).rejects.toThrow('模型服务未返回有效回答');
  expect(model.doStreamCalls).toHaveLength(1);
  expect(model.doGenerateCalls).toHaveLength(1);
});

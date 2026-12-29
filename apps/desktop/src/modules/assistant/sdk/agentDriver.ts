import { ASSISTANT_READ_FAILURES } from '@/shared/lib/assistantReadFailure';
import { asSchema, generateText, streamText, type ModelMessage, type ToolSet } from 'ai';
import Ajv from 'ajv';
import Ajv2020 from 'ajv/dist/2020';
import { resolveLlmApiProtocol, type LlmProfile } from '@/shared/ipc/assistantApi';
import type { AgentDriver, AgentTool, AgentToolCall } from '../agent-core/agent';
import { AgentLocalLimitError, AgentStoppedError, AgentToolNotExecutedError } from '../agent-core/agent';
import { createAgentToolFailure, isAgentToolFailure } from '../agent-core/toolFailure';
import { createNeuinkModel, generationSettings } from './provider';
import {
  estimatePendingDynamicImageTokens,
  projectDynamicImageBlocks,
  type DynamicImageRuntimeState
} from './dynamicImageBlocks';
import { throwIfUnsupportedMultimodalError } from './multimodalError';
import type { RunBudget } from '../agent-core';
import { createContextProjector, type ProjectionState } from './contextProjection';
import { estimateTokensFromText, modelContextTokens, COMPACTION_TRIGGER_RATIO } from './contextBudget';
import type { ConversationSummary } from './conversationSummary';
import type { AssistantContextUsage } from '@/shared/types/modelTranscript';
import type { RequestToolApproval } from '../runtime/toolApproval';
import { availableTurnTools, toolCallError } from './toolAvailability';
import { researchFailureMessage } from './researchRecovery';
import { canReplayAssistantTool } from '../runtime/durableExecution';
import { arxivGateStatus, arxivGateMessage } from '@/shared/lib/arxivGateStatus';
import { toolPaperSelections } from '../research/researchPaperSelection';
import { isPotentialRawModelToolCall, isRawModelToolCall } from './modelToolCallMarkup';
import { prepareTurnControl } from '../context/request';
import { safeArgumentErrors } from './argumentFeedback';

/** AI SDK is a single-turn provider adapter, never the owner of our agent loop. */
export function createAgentDriver(options: {
  budget?: RunBudget;
  settings: LlmProfile;
  system: string;
  tools: ToolSet;
  onTurn?: () => void;
  onDelta?: (text: string) => void;
  onReasoningDelta?: (text: string) => void;
  /** Durable compaction boundary, keyed per actor by the caller. */
  projection?: { restored?: unknown; onState?: (state: ProjectionState) => void };
  entryContextReadLimit?: number;
  /** Canonical transcript index where this task begins; historical results are context only. */
  runStartIndex?: number;
  initialMemory?: ConversationSummary | null;
  initialUsage?: AssistantContextUsage;
  onUsage?: (usage: AssistantContextUsage) => void;
  dynamicImages?: DynamicImageRuntimeState;
}): AgentDriver<ModelMessage> & { projectionState(): ProjectionState | undefined; contextUsage(): AssistantContextUsage | undefined } {
  const declarations: ToolSet = Object.fromEntries(Object.entries(options.tools).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, definition]) => {
    const { execute: _execute, needsApproval: _approval, ...declaration } = definition;
    return [name, declaration];
  }));
  const projector = createContextProjector(options.settings, options.budget, { ...options.projection,
    initialMemory: options.initialMemory, initialUsage: options.initialUsage,
    requestIndex: options.runStartIndex ? options.runStartIndex - 1 : 0 });
  const turnAvailability = (messages: readonly ModelMessage[], finalTurn = false) => {
    const permitted = options.budget?.writesBlocked
      ? Object.fromEntries(Object.entries(declarations).filter(([name]) => canReplayAssistantTool(name))) : declarations;
    return availableTurnTools(permitted, messages.slice(options.runStartIndex ?? 0), finalTurn, options.entryContextReadLimit);
  };
  return {
    prepare(messages, turnOptions) {
      const availability = turnAvailability(messages, turnOptions.finalTurn);
      return prepareTurnControl(availability.finish, Object.keys(declarations).filter(name =>
        !Object.prototype.hasOwnProperty.call(availability.tools, name)));
    },
    projectionState: projector.snapshot,
    contextUsage: projector.contextUsage,
    async turn(messages, signal, turnOptions) {
      const requestLength = messages.length;
      const availability = turnAvailability(messages, turnOptions?.finalTurn);
      const system = options.system;
      const toolsDeclaration = JSON.stringify(await Promise.all(Object.entries(declarations).map(async ([name, definition]) =>
        ({ name, description: definition.description, parameters: await asSchema(definition.inputSchema).jsonSchema }))));
      const overheadTokens = estimateTokensFromText(system + toolsDeclaration);
      if (overheadTokens >= modelContextTokens(options.settings.max_context_length) * COMPACTION_TRIGGER_RATIO)
        throw new AgentLocalLimitError('context_capacity', '系统指令和工具声明超过上下文容量。');
      // Compaction is bookkeeping, including on the final synthesis turn; only its token budget applies.
      const pendingImageTokens = estimatePendingDynamicImageTokens(messages, options.dynamicImages);
      const projected = await projector.project(
        messages,
        0,
        signal,
        true,
        overheadTokens + pendingImageTokens
      );
      const { messages: hydratedMessages, hasDynamicImages } = await projectDynamicImageBlocks({
        messages: projected,
        protocol: resolveLlmApiProtocol(options.settings.api_protocol),
        runtime: options.dynamicImages
      });
      options.budget?.assertTokenBudget();
      const requestSignal = signal
        ? AbortSignal.any([signal, AbortSignal.timeout(120_000)])
        : AbortSignal.timeout(120_000);
      options.onTurn?.();
      const request = {
        ...generationSettings(options.settings),
        system,
        messages: hydratedMessages,
        tools: declarations,
        toolChoice: availability.finish ? 'none' as const : 'auto' as const,
        abortSignal: requestSignal,
        onError: () => undefined, // Never let SDK diagnostics log credentials or raw request bodies.
        maxRetries: 0
      };
      const response = streamText({ ...request, model: createNeuinkModel(options.settings) });
      let text = '';
      let streamedChars = 0;
      const calls: AgentToolCall[] = [];
      try {
        for await (const part of response.fullStream) {
          requestSignal.throwIfAborted();
          if (part.type === 'text-delta') {
            text += part.text;
            if (!isPotentialRawModelToolCall(text)) {
              options.onDelta?.(text.slice(streamedChars));
              streamedChars = text.length;
            }
          }
          if (part.type === 'reasoning-delta') options.onReasoningDelta?.(part.text);
          if (part.type === 'error') throw part.error;
          if (part.type === 'tool-call') calls.push({
            id: part.toolCallId, name: part.toolName, input: part.input,
            error: part.invalid || !Object.prototype.hasOwnProperty.call(availability.tools, part.toolName)
              ? toolCallError(part.toolName, part.error, availability.tools) : undefined,
            errorCode: part.invalid || !Object.prototype.hasOwnProperty.call(availability.tools, part.toolName)
              ? Object.prototype.hasOwnProperty.call(availability.tools, part.toolName)
              ? 'TOOL_INVALID_ARGUMENTS' : 'TOOL_NOT_AVAILABLE' : undefined
          });
        }
      } catch (error) {
        throwIfUnsupportedMultimodalError(error, hasDynamicImages);
        throw error;
      }
      requestSignal.throwIfAborted();
      // Preserve provider reasoning/signatures and tool-call metadata, not just text.
      let result = await response.response;
      let finishReason = await response.finishReason;
      const usage = await response.usage;
      options.budget?.usage(usage.inputTokens, usage.outputTokens);
      // An empty stream is a provider/transport failure, not a citation violation.
      // No tool was requested or executed, so retrying this model turn cannot replay effects.
      if (!text.trim() && !calls.length && finishReason !== 'length') {
        options.budget?.turn();
        const recovered = await generateText({
          model: createNeuinkModel(options.settings), ...generationSettings(options.settings),
          system, messages: projected, tools: availability.tools,
          toolChoice: availability.finish ? 'none' : 'auto', abortSignal: requestSignal, maxRetries: 0
        });
        requestSignal.throwIfAborted();
        options.budget?.usage(recovered.usage.inputTokens, recovered.usage.outputTokens);
        text = recovered.text;
        result = recovered.response;
        finishReason = recovered.finishReason;
        for (const call of recovered.toolCalls) calls.push({
          id: call.toolCallId, name: call.toolName, input: call.input,
          error: call.invalid ? toolCallError(call.toolName, call.error, availability.tools) : undefined,
          errorCode: call.invalid ? Object.prototype.hasOwnProperty.call(availability.tools, call.toolName)
            ? 'TOOL_INVALID_ARGUMENTS' : 'TOOL_NOT_AVAILABLE' : undefined
        });
        if (!text.trim() && !calls.length && finishReason !== 'length') {
          throw new AgentStoppedError(ASSISTANT_READ_FAILURES.emptyModel);
        }
      }
      projector.recordUsage(usage.inputTokens, requestLength);
      const contextUsage = projector.contextUsage();
      if (contextUsage) {
        contextUsage.cacheReadTokens = usage.inputTokenDetails?.cacheReadTokens;
        contextUsage.cacheWriteTokens = usage.inputTokenDetails?.cacheWriteTokens;
      }
      if (contextUsage) options.onUsage?.(contextUsage);
      if (availability.finish && calls.length) {
        throw new AgentStoppedError('模型在总结阶段仍尝试调用工具，已安全停止，未执行这些操作。');
      }
      if (finishReason === 'length') {
        for (const call of calls) {
          call.error = 'Model output was truncated. Reissue a complete tool call; no action was executed.';
          call.errorCode = 'TOOL_INVALID_ARGUMENTS';
        }
        if (!calls.length) throw new AgentLocalLimitError('output_length', '模型输出达到长度上限，未把不完整回答标记为完成。');
      }
      if (isRawModelToolCall(text)) {
        // A textual tool envelope is neither a tool call nor a user-facing answer.
        return { text: '', calls, messages: calls.length
          ? result.messages.filter(message => message.role === 'assistant') : [] };
      }
      if (streamedChars < text.length) options.onDelta?.(text.slice(streamedChars));
      return { text, calls, messages: result.messages.filter((message) => message.role === 'assistant') };
    },
    instruction: (text) => ({ role: 'user', content: text }),
    result: (call, output, failed) => ({
      role: 'tool',
      content: [{ type: 'tool-result', toolCallId: call.id, toolName: call.name,
        output: failed
          ? { type: 'error-text', value: modelToolFailure(call.name, output) }
          : { type: 'json', value: JSON.parse(JSON.stringify(output ?? null)) }
      }]
    })
  };
}

function modelToolFailure(name: string, output: unknown): string {
  const failure = isAgentToolFailure(output) ? output : createAgentToolFailure('TOOL_EXECUTION_FAILED');
  const argumentHints = failure.argumentErrors?.length
    ? `\n参数校验提示：\n${failure.argumentErrors.map(item => `- ${item}`).join('\n')}`
    : '';
  // The core's fixed envelope also carries host-bounded partial imports or child evidence.
  const gate=arxivGateStatus(failure.arxivGate);
  if(gate) return JSON.stringify(failure)+'\n'+arxivGateMessage(gate)+'\n'+
    'Explain this arXiv failure and the approximate retry delay in your final answer. Do not retry arXiv with another query or tool during cooldown. Use already retrieved results and disclose partial coverage.'+argumentHints;
  const detail = `${failure.diagnostic ? `${failure.message}\n诊断分类：${failure.diagnostic}` : failure.message}${argumentHints}`;
  return `${JSON.stringify(failure)}\n${researchFailureMessage(name, detail)}`;
}

export function agentExecutors(tools: ToolSet, requestApproval?: RequestToolApproval): Record<string, AgentTool> {
  // allErrors lets safeArgumentErrors report every schema violation in one model-visible response.
  const options = { strict: false, allErrors: true, logger: false as const, validateFormats: false };
  const draft7 = new Ajv(options);
  const draft2020 = new Ajv2020(options);
  return Object.fromEntries(Object.entries(tools).map(([name, definition]) => {
    const validate = async (input: unknown) => {
      const schema = await asSchema(definition.inputSchema).jsonSchema;
      if (JSON.stringify(schema).length > 65_536) throw new AgentToolNotExecutedError('Tool schema exceeds size limit.', 'TOOL_PREFLIGHT_FAILED');
      const validator = schema.$schema?.includes('draft-07') ? draft7 : draft2020;
      if (!validator.validate(schema, input)) {
        // Only schema diagnostics, never raw argument values (which may contain private content).
        const fields = Object.keys(schema.properties ?? {}).join(', ');
        throw new AgentToolNotExecutedError(`工具参数不符合声明（INVALID_TOOL_INPUT / Invalid arguments for ${name}）: ${validator.errorsText()}. Allowed fields: ${fields}. Use the declared types; no action was executed.`,
          'TOOL_INVALID_ARGUMENTS', safeArgumentErrors(validator.errors));
      }
    };
    // Keep direct executor calls fail-closed too: only prepare returns the effectful closure.
    const execute: AgentTool = async (input, context) => {
      const prepared = await execute.prepare!(input, context);
      return prepared(input, context);
    };
    execute.prepare = async (input, context) => {
      context.signal?.throwIfAborted();
      if (!definition.execute) throw new AgentToolNotExecutedError(`Tool has no executor: ${name}`, 'TOOL_NOT_AVAILABLE');
      let frozenInput: unknown;
      try {
        frozenInput = structuredClone(input);
        await validate(frozenInput);
      } catch (error) {
        context.signal?.throwIfAborted();
        if (error instanceof AgentStoppedError || error instanceof AgentToolNotExecutedError) throw error;
        throw new AgentToolNotExecutedError(undefined, 'TOOL_INVALID_ARGUMENTS');
      }
      if (definition.needsApproval) {
        if (!requestApproval) throw new AgentToolNotExecutedError('此操作需要用户确认，当前入口无法确认，未执行任何修改。', 'TOOL_APPROVAL_UNAVAILABLE');
        let approved: boolean;
        try {
          approved = await requestApproval({ toolCallId: context.id, toolName: name, input: structuredClone(frozenInput),
            paperSelections: name === 'import_papers' ? toolPaperSelections(definition, frozenInput) : undefined }, context.signal);
        } catch (error) {
          context.signal?.throwIfAborted();
          if (error instanceof AgentStoppedError || error instanceof AgentToolNotExecutedError) throw error;
          throw new AgentToolNotExecutedError(undefined, 'TOOL_APPROVAL_UNAVAILABLE');
        }
        if (!approved) {
          throw new AgentStoppedError('用户已拒绝本次操作，任务已停止，未执行待确认操作。');
        }
      }
      context.signal?.throwIfAborted();
      let consumed = false;
      return async (_input, callContext) => {
        callContext.signal?.throwIfAborted();
        if (consumed || callContext.id !== context.id) throw new AgentToolNotExecutedError('确认只能用于本次操作，不能重复使用。', 'TOOL_REPEAT_SKIPPED');
        consumed = true;
        return definition.execute!(frozenInput, { toolCallId: context.id, abortSignal: callContext.signal, messages: [] });
      };
    };
    return [name, execute];
  }));
}

import type { ApplicationActions } from '../runtime/applicationActions';
import { rejectedAnswerContent } from './rejectedAnswerContent';
import { appendExecutionReasoning, executionTimelineFromParts, recordExecutionTool, type AssistantExecutionItem } from './assistantExecutionTimeline';
import { requestToolApproval } from '../runtime/toolApproval';
import { AgentStoppedError } from '../agent-core/agent';
import { requestUserInput } from '../runtime/userInput';
import { runLocalAgentHarness } from '../local-agent/runner';
import { visibleAssistantAnswer } from '../sdk/assistantAnswerMarkup';
import {
  resolveImageSummaryProfile,
  scheduleAsyncImageIndexes
} from '../sdk/imageSummary';
import {
  ingestPendingComposerImages,
  pendingImagesToOptimisticAttachments,
  type PendingComposerImage
} from './useAssistantComposerImages';
import type { AssistantModelTranscript } from '@/shared/types/modelTranscript';
import { selectionLocalProvider, createLocalSession, conversationLocalSession } from '../local-agent/session';
import type {
  Dispatch,
  MutableRefObject,
  SetStateAction,
} from "react";

import type { LibraryEntry } from "@/modules/library/components/LibrarySidebar";
import {
  appendConversationMessages,
  createConversation,
  listConversations,
  saveAgentRun,
  updateConversationMessage,
  type AssistantToolTraceEvent,
  type Conversation,
  type ConversationMessage,
  type ConversationMeta,
  type LlmProfile,
  type ScopeSnapshot,
} from "@/shared/ipc/assistantApi";
import type {
  AssistantActiveNote,
  AssistantActiveSegment,
  AssistantActiveSurfaceSnapshot,
  AssistantComposerSnapshot,
  AssistantContext,
  AssistantContextInput,
  AssistantContextItem,
  AssistantContextPlan,
  AssistantImageAttachment,
  AssistantNoteProposal,
} from "@/shared/types/assistant";
import type { TagMeta } from "@/shared/types/domain";

import { AssistantHarnessError, runAssistantHarness } from "../harness/engine";
import { acknowledgeExecution } from '../harness/durableHarness';
import {
  assistantRunBaseScope,
  buildConversationMentionScope,
  buildMentionScope,
  buildTagMentionScopes,
  composerMentionsFromMessages,
  mergeScopeSnapshots,
  mergeScopeWithContextEntries,
  retrievalRunScope,
} from "./assistantScope";
import {
  buildAssistantMessageParts as buildBaseMessageParts,
  createOptimisticMessage,
  createOptimisticMessageId,
  mergeToolTraceEvent,
  updateConversationMessageLocally,
} from "./assistantPanelState";

import {
  findAssistantBackgroundRun, finishAssistantBackgroundRun, getAssistantBackgroundRun,
  setAssistantBackgroundRun, syncAssistantBackgroundRunState,
} from './assistantBackgroundRuns';
export { getAssistantBackgroundRun, setAssistantBackgroundRun, subscribeAssistantBackgroundRun } from './assistantBackgroundRuns';

const STREAM_RENDER_INTERVAL_MS = 50;

export type QueuedAssistantDraft = {
  activeEntry: { id: string; title: string } | null;
  activeNote: AssistantActiveNote | null;
  activeSegment: AssistantActiveSegment | null;
  activeSurface: AssistantActiveSurfaceSnapshot;
  contextItems: AssistantContextItem[];
  contextPlan: AssistantContextPlan | null;
  pendingImages?: PendingComposerImage[];
  question: string;
  scope: ScopeSnapshot;
  snapshot: AssistantComposerSnapshot;
};

type AssistantRunControllerOptions = {
  resumeExecutionId?: string;
  applicationActions?: ApplicationActions;
  conversation: Conversation | null;
  entries: LibraryEntry[];
  forceNextScroll: () => void;
  imageSummaryProfile?: LlmProfile | null;
  messageContextItems: AssistantContextItem[];
  noteProposalsByMessageId: Record<string, AssistantNoteProposal[]>;
  onAddAssistantContext: (context: AssistantContextInput) => void;
  onCreateAssistantEntry: (title: string) => Promise<LibraryEntry>;
  pendingImages?: PendingComposerImage[];
  profiles: LlmProfile[];
  resetComposer: boolean;
  root: string;
  runAbortControllerRef: MutableRefObject<AbortController | null>;
  runEntry: { id: string; title: string } | null;
  runNote: AssistantActiveNote | null;
  runSegment: AssistantActiveSegment | null;
  runSurface: AssistantActiveSurfaceSnapshot;
  scope: ScopeSnapshot;
  selectedProfile: LlmProfile;
  setBusy: (busy: boolean) => void;
  setComposerResetKey: Dispatch<SetStateAction<number>>;
  setConversation: Dispatch<SetStateAction<Conversation | null>>;
  setConversations: Dispatch<SetStateAction<ConversationMeta[]>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setHistoryOpen: Dispatch<SetStateAction<boolean>>;
  setNoteProposalsByMessageId: Dispatch<
    SetStateAction<Record<string, AssistantNoteProposal[]>>
  >;
  setOptimisticMessages: Dispatch<SetStateAction<ConversationMessage[]>>;
  setStreamingMessageId: Dispatch<SetStateAction<string | null>>;
  setToolEventsByMessageId: Dispatch<
    SetStateAction<Record<string, AssistantToolTraceEvent[]>>
  >;
  submittedComposerSnapshot: AssistantComposerSnapshot;
  submittedContextPlan: AssistantContextPlan | null;
  tags: TagMeta[];
  toolEventsByMessageId: Record<string, AssistantToolTraceEvent[]>;
  trimmedQuestion: string;
};

export async function runAssistantPanelTask({
  resumeExecutionId,
  applicationActions,
  conversation,
  entries,
  forceNextScroll,
  imageSummaryProfile,
  messageContextItems,
  noteProposalsByMessageId,
  onAddAssistantContext,
  onCreateAssistantEntry,
  pendingImages = [],
  profiles,
  resetComposer,
  root,
  runAbortControllerRef,
  runEntry,
  runNote,
  runSegment,
  runSurface,
  scope,
  selectedProfile,
  setBusy,
  setComposerResetKey,
  setConversation,
  setConversations,
  setError,
  setHistoryOpen,
  setNoteProposalsByMessageId,
  setOptimisticMessages,
  setStreamingMessageId,
  setToolEventsByMessageId,
  submittedComposerSnapshot,
  submittedContextPlan,
  tags,
  toolEventsByMessageId,
  trimmedQuestion,
}: AssistantRunControllerOptions) {
  // A different conversation may run concurrently, but one conversation has one writer.
  if (conversation && findAssistantBackgroundRun(root, conversation.id)) {
    setError('这个对话仍在运行，请等待完成或先停止。');
    return;
  }
  const runContext: AssistantContext = { items: messageContextItems };
  setBusy(true);
  setError(null);
  forceNextScroll();
  if (resetComposer) {
    setComposerResetKey((key) => key + 1);
  }
  const runAbortController = new AbortController();
  runAbortControllerRef.current = runAbortController;
  setAssistantBackgroundRun({
    abortController: runAbortController,
    conversation,
    conversationId: conversation?.id ?? null,
    error: null,
    noteProposalsByMessageId,
    question: trimmedQuestion,
    root,
    startedAt: Date.now(),
    taskKind: 'conversation',
    streamingMessageId: null,
    toolEventsByMessageId,
  });
  if (runAbortController.signal.aborted) {
    if (runAbortControllerRef.current === runAbortController) runAbortControllerRef.current = null;
    setBusy(false);
    return;
  }
  let persistedConversationId: string | null = null;
  let persistedAssistantMessageId: string | null = null;
  let streamedAnswer = "";
  let streamedReasoning = "";
  let executionTimeline: AssistantExecutionItem[] = [];
  let assistantToolEvents: AssistantToolTraceEvent[] = [];
  let assistantModelTranscript: AssistantModelTranscript | undefined;
  let assistantNoteProposals: AssistantNoteProposal[] = [];
  let streamRenderTimer: number | null = null;
  let draftPersistPromise: Promise<void> = Promise.resolve();
  let acceptingEvents = true;
  let resultDelivered = false;
  const localProvider = conversationLocalSession(conversation)?.provider ?? selectionLocalProvider(selectedProfile.id);
  let localSession = localProvider ? createLocalSession(conversation,localProvider) : null;
  const buildAssistantMessageParts = (input: Parameters<typeof buildBaseMessageParts>[0]) => {
    const parts = buildBaseMessageParts(input);
    if (localSession) parts.push({ ...localSession });
    return parts;
  };
  try {
    const conversationMessages = conversation?.messages ?? [];
    const baseScope = assistantRunBaseScope({
      conversationScope: conversation?.scope_snapshot,
      currentScope: scope,
    });
    const runScope = mergeScopeWithContextEntries(
      mergeScopeSnapshots(
        baseScope,
        buildConversationMentionScope({
          entries,
          messages: conversationMessages,
          tags,
        }),
      ),
      runContext,
    );
    // Retrieval uses only this submission's explicit scope. Conversation history feeds the legacy
    // run scope above, and it never widens or narrows what `search_library` may search.
    const retrievalScope = retrievalRunScope({
      contextItems: runContext.items,
      currentScope: scope,
      mentionScope: buildMentionScope({
        entries,
        mentions: submittedComposerSnapshot.mentions,
        tags,
      }),
    });
    const conversationTitle =
      trimmedQuestion.slice(0, 48) ||
      (pendingImages[0]?.fileName ? `图片：${pendingImages[0].fileName.slice(0, 42)}` : "图片提问");
    const optimisticImages = pendingImagesToOptimisticAttachments(pendingImages);
    const assistantMessageId = createOptimisticMessageId("assistant");
    let lastDraftPersistedAt = 0;

    setOptimisticMessages([
      createOptimisticMessage(
        "user",
        trimmedQuestion,
        [],
        undefined,
        messageContextItems,
        submittedComposerSnapshot,
        submittedContextPlan,
        optimisticImages,
      ),
      createOptimisticMessage("assistant", "", [], assistantMessageId),
    ]);
    setStreamingMessageId(assistantMessageId);

    const currentConversation =
      conversation ??
      (await createConversation(
        root,
        conversationTitle,
        runScope,
      ));
    persistedConversationId = currentConversation.id;
    setConversation(currentConversation);
    syncAssistantBackgroundRunState({
      abortController: runAbortController,
      conversation: currentConversation,
    });
    setHistoryOpen(false);

    // Finish background image parsing/ingestion after user clicks Send (never blocks the Send button).
    const ingestedImages: AssistantImageAttachment[] = pendingImages.length
      ? await ingestPendingComposerImages(root, currentConversation.id, pendingImages)
      : [];
    if (ingestedImages.length > 0 && !localSession) {
      scheduleAsyncImageIndexes({
        root,
        conversationId: currentConversation.id,
        images: ingestedImages,
        settings: resolveImageSummaryProfile(imageSummaryProfile, selectedProfile),
      });
    }

    const resumedAssistant = resumeExecutionId ? currentConversation.messages.find(message =>
      message.parts?.some(part => part.type === 'model-transcript' && part.transcript.runId === resumeExecutionId
        && part.transcript.outcome !== 'completed')) : undefined;
    if (resumedAssistant) {
      assistantToolEvents = resumedAssistant.tool_events ?? [];
      executionTimeline = executionTimelineFromParts(resumedAssistant.parts ?? [], assistantToolEvents);
      streamedReasoning = executionTimeline.flatMap(item => item.type === 'reasoning' ? [item.text] : []).join('');
    }
    const seededConversation = resumedAssistant ? currentConversation : await appendConversationMessages(
      root,
      currentConversation.id,
      [
        {
          role: "user",
          content: trimmedQuestion,
          parts: buildAssistantMessageParts({
            composerSnapshot: submittedComposerSnapshot,
            content: trimmedQuestion,
            contextItems: messageContextItems,
            contextPlan: submittedContextPlan,
            images: ingestedImages,
          }),
        },
        {
          role: "assistant",
          content: "",
          parts: buildAssistantMessageParts({ content: "" }),
        },
      ],
    );
    persistedAssistantMessageId = resumedAssistant?.message_id ??
      [...seededConversation.messages]
        .reverse()
        .find((message) => message.role === "assistant")?.message_id ?? null;
    setConversation(seededConversation);
    setOptimisticMessages([]);
    setStreamingMessageId(persistedAssistantMessageId ?? assistantMessageId);
    syncAssistantBackgroundRunState({
      abortController: runAbortController,
      conversation: seededConversation,
      streamingMessageId: persistedAssistantMessageId ?? assistantMessageId,
    });
    setConversations(await listConversations(root));

    const persistAssistantDraft = (force = false) => {
      if (!persistedAssistantMessageId) {
        return;
      }
      const now = Date.now();
      if (!force && now - lastDraftPersistedAt < 1_000) {
        return;
      }
      lastDraftPersistedAt = now;
      const draftContent = visibleAssistantAnswer(streamedAnswer);
      const draftReasoning = streamedReasoning;
      const draftTimeline = executionTimeline;
      const draftToolEvents = assistantToolEvents;
      const draftNoteProposals = assistantNoteProposals;
      const draftTranscript = assistantModelTranscript;
      draftPersistPromise = draftPersistPromise
        .catch(() => undefined)
        .then(async () => {
          if (!persistedAssistantMessageId) {
            return;
          }
          const updated = await updateConversationMessage(
            root,
            currentConversation.id,
            persistedAssistantMessageId,
            {
              content: draftContent,
              note_proposals: draftNoteProposals,
              parts: buildAssistantMessageParts({
                content: draftContent,
                modelTranscript: draftTranscript,
                noteProposals: draftNoteProposals,
                reasoning: draftReasoning,
                executionTimeline: draftTimeline,
                toolEvents: draftToolEvents,
              }),
              tool_events: draftToolEvents,
            },
          );
          setConversation((current) =>
            current?.id === updated.id ? updated : current,
          );
          syncAssistantBackgroundRunState({
            abortController: runAbortController,
            conversation: updated,
          });
        });
      // The next draft/final save still observes this rejection, but a paused stream
      // must not leave a rejected promise unhandled while waiting for the model.
      void draftPersistPromise.catch(() => undefined);
    };

    const flushStreamingDraft = () => {
      if (!acceptingEvents || runAbortController.signal.aborted) return;
      if (streamRenderTimer !== null) {
        window.clearTimeout(streamRenderTimer);
        streamRenderTimer = null;
      }
      const visibleAnswer = visibleAssistantAnswer(streamedAnswer);
      const draftParts = buildAssistantMessageParts({
        content: visibleAnswer,
        modelTranscript: assistantModelTranscript,
        noteProposals: assistantNoteProposals,
        reasoning: streamedReasoning,
        executionTimeline,
        toolEvents: assistantToolEvents,
      });
      const messageId = persistedAssistantMessageId ?? assistantMessageId;
      const applyDraft = (current: Conversation | null) =>
        updateConversationMessageLocally(
          current,
          messageId,
          {
            content: visibleAnswer,
            note_proposals: assistantNoteProposals,
            parts: draftParts,
            tool_events: assistantToolEvents,
          },
          currentConversation.id,
        );
      setConversation(applyDraft);
      syncAssistantBackgroundRunState({
        abortController: runAbortController,
        conversation: applyDraft(getAssistantBackgroundRun(runAbortController)?.conversation ?? null),
        noteProposalsByMessageId: {
          ...(getAssistantBackgroundRun(runAbortController)?.noteProposalsByMessageId ?? {}),
          [messageId]: assistantNoteProposals,
        },
        toolEventsByMessageId: {
          ...(getAssistantBackgroundRun(runAbortController)?.toolEventsByMessageId ?? {}),
          [messageId]: assistantToolEvents,
        },
      });
      persistAssistantDraft();
    };

    const scheduleStreamingDraft = () => {
      if (streamRenderTimer !== null) {
        return;
      }
      streamRenderTimer = window.setTimeout(
        flushStreamingDraft,
        STREAM_RENDER_INTERVAL_MS,
      );
    };

    const runEntries = entries;
    const execute = localSession ? (options: Parameters<typeof runAssistantHarness>[0]) => runLocalAgentHarness(options, localSession!, session => {
      if (!acceptingEvents || runAbortController.signal.aborted) return;
      localSession = session;
      persistAssistantDraft(true);
    }) : runAssistantHarness;
    const grounded = await execute({
      onModelTranscript: transcript => {
        if (!acceptingEvents) return;
        assistantModelTranscript = transcript;
        persistAssistantDraft(true);
      },
      resumeExecutionId,
      applicationActions,
      requestUserInput: async (request, signal) => {
        try { return await requestUserInput(root, currentConversation.id)(request, signal); }
        catch (error) { if (!signal?.aborted) runAbortController.abort(error); throw error; }
      },
      requestToolApproval: async (request, signal) => {
        const approved = await requestToolApproval(root, currentConversation.id)(request, signal);
        if (!approved) runAbortController.abort(new AgentStoppedError('用户已拒绝本次操作，任务已停止，未执行待确认操作。'));
        return approved;
      },
      abortSignal: runAbortController.signal,
      availableEntries: runEntries.map((entry) => ({
        description: entry.fields.description ?? "",
        id: entry.id,
        title: entry.title,
        updatedAt: entry.updatedAt,
      })),
      availableNotes: runEntries.flatMap((entry) =>
        entry.contents.map((note) => ({
          entryId: entry.id,
          entryTitle: entry.title,
          noteId: note.note_id,
          title: note.title,
        })),
      ),
      availableTags: tags.map((tag) => ({
        id: tag.id,
        name: tag.name,
        parentId: tag.parent_id,
      })),
      assistantContext: runContext,
      contextPlan: submittedContextPlan,
      composerSnapshot: submittedComposerSnapshot,
      conversationId: currentConversation.id,
      conversationHistory: currentConversation.messages,
      images: ingestedImages,
      currentEntry: runEntry,
      currentNote: runNote,
      currentSegment: runSegment,
      currentSurface: runSurface,
      destinationEntryId: null,
      mentionScope: runScope,
      tagMentionScopes: buildTagMentionScopes({
        entries,
        tagIds: [
          ...composerMentionsFromMessages(conversationMessages),
          ...submittedComposerSnapshot.mentions,
        ].flatMap((mention) =>
          mention.kind === "tag" && mention.tagId ? [mention.tagId] : [],
        ),
        tags,
      }),
      onCreateEntry: async (title) => {
        const entry = await onCreateAssistantEntry(title);
        onAddAssistantContext({
          entryId: entry.id,
          entryTitle: entry.title,
          id: `entry:${entry.id}`,
          kind: "entry",
        });
        return {
          description: entry.fields.description ?? "",
          id: entry.id,
          title: entry.title,
          updatedAt: entry.updatedAt,
        };
      },
      onDelta: (delta) => {
        if (!acceptingEvents || runAbortController.signal.aborted) return;
        streamedAnswer += delta;
        scheduleStreamingDraft();
      },
      onAnswerReset: () => {
        if (!acceptingEvents || runAbortController.signal.aborted) return;
        streamedAnswer = "";
        scheduleStreamingDraft();
      },
      onReasoningDelta: (delta) => {
        if (!acceptingEvents || runAbortController.signal.aborted) return;
        streamedReasoning += delta;
        executionTimeline = appendExecutionReasoning(executionTimeline, delta);
        scheduleStreamingDraft();
      },
      onNoteProposal: undefined,
      onToolEvent: (event) => {
        if (!acceptingEvents || runAbortController.signal.aborted) return;
        assistantToolEvents = mergeToolTraceEvent(assistantToolEvents, event);
        executionTimeline = recordExecutionTool(executionTimeline, event.id);
        const messageId = persistedAssistantMessageId ?? assistantMessageId;
        const visibleAnswer = visibleAssistantAnswer(streamedAnswer);
        const draftParts = buildAssistantMessageParts({
          content: visibleAnswer,
          noteProposals: assistantNoteProposals,
          reasoning: streamedReasoning,
          executionTimeline,
          toolEvents: assistantToolEvents,
        });
        const applyDraft = (current: Conversation | null) =>
          updateConversationMessageLocally(
            current,
            messageId,
            {
              content: visibleAnswer,
              note_proposals: assistantNoteProposals,
              parts: draftParts,
              tool_events: assistantToolEvents,
            },
            currentConversation.id,
          );
        setToolEventsByMessageId((current) => ({
          ...current,
          [messageId]: assistantToolEvents,
        }));
        setConversation(applyDraft);
        syncAssistantBackgroundRunState({
          abortController: runAbortController,
          conversation: applyDraft(
            getAssistantBackgroundRun(runAbortController)?.conversation ?? null,
          ),
          noteProposalsByMessageId:
            getAssistantBackgroundRun(runAbortController)?.noteProposalsByMessageId ?? {},
          toolEventsByMessageId: {
            ...(getAssistantBackgroundRun(runAbortController)?.toolEventsByMessageId ?? {}),
            [messageId]: assistantToolEvents,
          },
        });
        persistAssistantDraft();
      },
      question: trimmedQuestion,
      profiles,
      retrievalScope,
      root,
      scope: runScope,
      settings: selectedProfile,
    });

    acceptingEvents = false;
    if (streamRenderTimer !== null) {
      window.clearTimeout(streamRenderTimer);
      streamRenderTimer = null;
    }

    const finalToolEvents = grounded.toolEvents ?? assistantToolEvents;
    const finalNoteProposals = grounded.noteProposals ?? assistantNoteProposals;
    const finalEntryMetaProposals = grounded.entryMetaProposals ?? [];
    const finalTagProposals = grounded.tagProposals ?? [];
    const assistantParts = buildAssistantMessageParts({
      agentRun: grounded.agentRun,
      content: grounded.answer,
      modelTranscript: grounded.modelTranscript ?? assistantModelTranscript,
      entryMetaProposals: finalEntryMetaProposals,
      memory: grounded.conversationMemory ?? null,
      noteProposals: finalNoteProposals,
      reasoning: streamedReasoning,
      executionTimeline,
      tagProposals: finalTagProposals,
      plan: grounded.plan,
      sourceLinks: grounded.sources,
      taskState: grounded.taskState,
      toolEvents: finalToolEvents,
    });

    await draftPersistPromise.catch(() => undefined);

    const updated = persistedAssistantMessageId
      ? await updateConversationMessage(
          root,
          currentConversation.id,
          persistedAssistantMessageId,
          {
            content: grounded.answer,
            note_proposals: finalNoteProposals,
            parts: assistantParts,
            source_links: grounded.sources,
            tool_events: finalToolEvents,
          },
        )
      : await appendConversationMessages(root, currentConversation.id, [
          {
            role: "assistant",
            content: grounded.answer,
            note_proposals: finalNoteProposals,
            parts: assistantParts,
            source_links: grounded.sources,
            tool_events: finalToolEvents,
          },
        ]);
    resultDelivered = true;
    const persistedAssistant = [...updated.messages]
      .reverse()
      .find((message) => message.role === "assistant");
    if (grounded.executionId) {
      try {
        await acknowledgeExecution(root, grounded.executionId,
          Boolean(finalNoteProposals.length || finalEntryMetaProposals.length || finalTagProposals.length));
      } catch {
        // The answer/proposals are already saved. Do not replace them with an error-only draft.
        setError('结果已经保存，但任务完成状态未能确认。继续任务只会取回已有结果，不会重做已完成的操作。');
      }
    }
    if (grounded.agentRun) {
      void saveAgentRun(root, {
        answerPreview: grounded.answer,
        conversationId: currentConversation.id,
        entryId: scope.entry_ids[0] ?? null,
        messageId:
          persistedAssistant?.message_id ?? persistedAssistantMessageId ?? null,
        question: trimmedQuestion,
        run: grounded.agentRun,
      }).catch((error) => {
        console.error("Failed to save agent run", error);
      });
    }
    if (persistedAssistant && finalToolEvents.length > 0) {
      setToolEventsByMessageId((current) => ({
        ...current,
        [persistedAssistant.message_id]: finalToolEvents,
      }));
    }
    if (persistedAssistant && finalNoteProposals.length > 0) {
      setNoteProposalsByMessageId((current) => ({
        ...current,
        [persistedAssistant.message_id]: finalNoteProposals,
      }));
    }
    setConversation(updated);
    syncAssistantBackgroundRunState({
      abortController: runAbortController,
      conversation: updated,
      noteProposalsByMessageId:
        persistedAssistant && finalNoteProposals.length > 0
          ? {
              ...(getAssistantBackgroundRun(runAbortController)?.noteProposalsByMessageId ?? {}),
              [persistedAssistant.message_id]: finalNoteProposals,
            }
          : (getAssistantBackgroundRun(runAbortController)?.noteProposalsByMessageId ?? {}),
      streamingMessageId: null,
      toolEventsByMessageId:
        persistedAssistant && finalToolEvents.length > 0
          ? {
              ...(getAssistantBackgroundRun(runAbortController)?.toolEventsByMessageId ?? {}),
              [persistedAssistant.message_id]: finalToolEvents,
            }
          : (getAssistantBackgroundRun(runAbortController)?.toolEventsByMessageId ?? {}),
    });
    setOptimisticMessages([]);
    setStreamingMessageId(null);
    setConversations(await listConversations(root));
  } catch (caught) {
    acceptingEvents = false;
    if (streamRenderTimer !== null) {
      window.clearTimeout(streamRenderTimer);
      streamRenderTimer = null;
    }
    // Drain already queued writes before saving the terminal state; otherwise a late
    // streaming draft can overwrite the error/result after this task has ended.
    await draftPersistPromise.catch(() => undefined);
    if (resultDelivered) {
      setError('结果已保存，但后续状态刷新失败。请重新打开对话查看，已保存的结果不会被覆盖。');
      return;
    }
    const failedAgentRun =
      caught instanceof AssistantHarnessError ? caught.agentRun : undefined;
    const stopped = runAbortController.signal.aborted;
    const stopMessage = '任务已停止，未继续执行后续操作。';
    const terminalError = stopped ? null : caught instanceof Error ? caught.message : String(caught);
    if (root && persistedConversationId && persistedAssistantMessageId) {
      const conversationId = persistedConversationId;
      const assistantMessageId = persistedAssistantMessageId;
      const errorMessage = caught instanceof Error ? caught.message : String(caught);
      const visibleAnswer = visibleAssistantAnswer(streamedAnswer);
      const fallbackContent = stopped ? [visibleAnswer, stopMessage].filter(Boolean).join('\n\n')
        : rejectedAnswerContent(errorMessage, assistantToolEvents) ?? visibleAnswer;
      const fallbackParts = buildAssistantMessageParts({
        agentRun: failedAgentRun,
        content: fallbackContent,
        modelTranscript: assistantModelTranscript
          ? { ...assistantModelTranscript, outcome: stopped ? 'cancelled' : 'failed' } : undefined,
        reasoning: streamedReasoning,
        executionTimeline,
        taskState:
          caught instanceof AssistantHarnessError ? caught.taskState : undefined,
        toolEvents: assistantToolEvents,
      });
      if (!stopped) fallbackParts.push({
        message: errorMessage,
        type: "error",
      });
      setConversation((current) =>
        updateConversationMessageLocally(
          current,
          assistantMessageId,
          { content: fallbackContent, parts: fallbackParts, tool_events: assistantToolEvents },
          conversationId,
        ),
      );
      syncAssistantBackgroundRunState({
        abortController: runAbortController,
        conversation: updateConversationMessageLocally(
          getAssistantBackgroundRun(runAbortController)?.conversation ?? null,
          assistantMessageId,
          { content: fallbackContent, parts: fallbackParts, tool_events: assistantToolEvents },
          conversationId,
        ),
        error: terminalError,
        streamingMessageId: null,
      });
      await updateConversationMessage(root, conversationId, assistantMessageId, {
        content: fallbackContent,
        parts: fallbackParts,
        tool_events: assistantToolEvents,
      }).catch(() => undefined);
      if (failedAgentRun) {
        void saveAgentRun(root, {
          answerPreview: errorMessage,
          conversationId,
          entryId: scope.entry_ids[0] ?? null,
          messageId: assistantMessageId,
          question: trimmedQuestion,
          run: failedAgentRun,
        }).catch((error) => {
          console.error("Failed to save failed agent run", error);
        });
      }
    }
    setOptimisticMessages([]);
    setStreamingMessageId(null);
    setError(terminalError);
    syncAssistantBackgroundRunState({ abortController: runAbortController,
      error: terminalError, streamingMessageId: null });
  } finally {
    for (const item of pendingImages) {
      if (item.revokeOnCleanup) {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
    acceptingEvents = false;
    if (streamRenderTimer !== null) {
      window.clearTimeout(streamRenderTimer);
    }
    finishAssistantBackgroundRun(runAbortController);
    if (runAbortControllerRef.current === runAbortController) {
      runAbortControllerRef.current = null;
    }
    setBusy(false);
  }
}

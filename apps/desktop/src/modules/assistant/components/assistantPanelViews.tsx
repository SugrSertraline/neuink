import {
  ArrowDown,
  FileDown,
  Loader2,
  Pencil,
  Trash2,
  X
} from 'lucide-react';
import type { ComponentProps, RefObject, UIEventHandler } from 'react';

import { Button } from '@/components/ui/button';
import type {
  AssistantToolTraceEvent,
  ConversationMessage,
  ConversationMeta
} from '@/shared/ipc/assistantApi';
import type { AssistantChatQuoteInput, AssistantNoteProposal } from '@/shared/types/assistant';

import { ChatMessage } from './ChatMessage';
import { ChatSelectionToolbar } from './ChatSelectionToolbar';
import { contextItemChipTitle } from './assistantContextTargets';
import { formatAssistantError, useAssistantDebug } from '@/shared/lib/assistantDebug';

type ChatMessageCallbacks = Pick<
  ComponentProps<typeof ChatMessage>,
  | 'onApplyEntryMetaProposal'
  | 'onApplyNoteProposal'
  | 'onApplyTagProposal'
  | 'onAddSciverseSource'
  | 'onCopyAnswer'
  | 'onOpenMessage'
  | 'onOpenSource'
  | 'onRegenerateNoteProposal'
  | 'onRejectEntryMetaProposal'
  | 'onRejectNoteProposal'
  | 'onRejectTagProposal'
  | 'onRetryAgentRun'
>;

type AssistantConversationHistoryProps = {
  busy: boolean;
  runningConversationIds?: string[];
  conversationId: string | null;
  error: string | null;
  items: ConversationMeta[];
  loading: boolean;
  onClose: () => void;
  onDelete: (item: ConversationMeta) => void;
  onExport: (item: ConversationMeta) => void;
  onOpen: (conversationId: string) => void;
  onRename: (item: ConversationMeta) => void;
  open: boolean;
};

export function AssistantConversationHistory({
  busy,
  runningConversationIds = [],
  conversationId,
  error,
  items,
  loading,
  onClose,
  onDelete,
  onExport,
  onOpen,
  onRename,
  open
}: AssistantConversationHistoryProps) {
  const debug = useAssistantDebug();
  if (!open) {
    return null;
  }

  return (
    <div className="absolute inset-2 z-50 flex min-h-0 flex-col overflow-hidden rounded-md border bg-popover shadow-xl">
      <div className="flex shrink-0 items-center justify-between border-b px-2 py-1.5">
        <span className="text-xs font-semibold">聊天历史</span>
        <Button
          aria-label="关闭聊天历史"
          size="icon-xs"
          type="button"
          variant="ghost"
          onClick={onClose}
        >
          <X aria-hidden="true" size={13} />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-1">
        {loading ? (
          <div className="flex items-center gap-2 px-2 py-3 text-xs text-muted-foreground">
            <Loader2 size={13} />
            正在加载聊天历史…
          </div>
        ) : error ? (
          <div className="rounded-md border border-destructive/25 bg-destructive/5 px-2 py-2 text-xs leading-5 text-destructive">
            {formatAssistantError(error, { debug, fallback: '聊天历史读取未完成，请稍后重试。' })}
          </div>
        ) : items.length > 0 ? (
          items.map((item) => {
            const running = runningConversationIds.includes(item.id);
            const historyContextItems = item.context_items ?? [];
            return (
              <div
                className={`mb-1 flex min-w-0 items-stretch gap-1 rounded-md ${
                  conversationId === item.id ? 'bg-muted text-primary' : ''
                }`}
                key={item.id}
              >
                <button
                  className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left text-xs leading-4 hover:bg-muted"
                  type="button"
                  onClick={() => onOpen(item.id)}
                >
                  <span className="line-clamp-2">{item.title}</span>
                  <span className="block text-[10px] text-muted-foreground">
                    {running ? '运行中 · ' : ''}{item.message_count} 条消息
                  </span>
                  {historyContextItems.length > 0 ? (
                    <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                      Context: {historyContextItems.map(contextItemChipTitle).join(' / ')}
                    </span>
                  ) : null}
                </button>
                <Button
                  aria-label={`重命名对话 ${item.title}`}
                  className="self-center text-muted-foreground"
                  disabled={busy || running}
                  size="icon-xs"
                  title="重命名对话"
                  type="button"
                  variant="ghost"
                  onClick={() => onRename(item)}
                >
                  <Pencil aria-hidden="true" size={12} />
                </Button>
                <Button
                  aria-label={`导出对话 ${item.title}`}
                  className="self-center text-muted-foreground"
                  disabled={busy || running}
                  size="icon-xs"
                  title="导出为笔记"
                  type="button"
                  variant="ghost"
                  onClick={() => onExport(item)}
                >
                  <FileDown aria-hidden="true" size={12} />
                </Button>
                <Button
                  aria-label={`删除对话 ${item.title}`}
                  className="mr-1 self-center text-muted-foreground hover:text-destructive"
                  disabled={busy || running}
                  size="icon-xs"
                  title="删除对话"
                  type="button"
                  variant="ghost"
                  onClick={() => onDelete(item)}
                >
                  <Trash2 aria-hidden="true" size={12} />
                </Button>
              </div>
            );
          })
        ) : (
          <div className="px-2 py-3 text-xs text-muted-foreground">No conversations</div>
        )}
      </div>
    </div>
  );
}

type AssistantMessageListProps = ChatMessageCallbacks & {
  awaitingApproval?: boolean;
  proposalsDisabled?: boolean;
  decidingProposalId?: string | null;
  contentRef: RefObject<HTMLDivElement>;
  endRef: RefObject<HTMLDivElement>;
  hiddenMessageCount: number;
  highlightedMessageId?: string | null;
  messageBatchSize: number;
  messagesAtBottom: boolean;
  noteProposalsByMessageId: Record<string, AssistantNoteProposal[]>;
  onCopySelection?: (text: string) => void;
  onLoadEarlier: () => void;
  onQuoteSelection?: (quote: AssistantChatQuoteInput) => void;
  onReturnToLatest: () => void;
  onScroll: UIEventHandler<HTMLDivElement>;
  quoteDisabled?: boolean;
  quoteDisabledTitle?: string;
  renderedMessages: ConversationMessage[];
  scrollRef: RefObject<HTMLDivElement>;
  streamingMessageId: string | null;
  toolEventsByMessageId: Record<string, AssistantToolTraceEvent[]>;
  visibleMessageCount: number;
};

export function AssistantMessageList({
  awaitingApproval,
  proposalsDisabled,
  decidingProposalId,
  contentRef,
  endRef,
  hiddenMessageCount,
  highlightedMessageId = null,
  messageBatchSize,
  messagesAtBottom,
  noteProposalsByMessageId,
  onApplyEntryMetaProposal,
  onApplyNoteProposal,
  onApplyTagProposal,
  onAddSciverseSource,
  onCopyAnswer,
  onCopySelection,
  onLoadEarlier,
  onOpenMessage,
  onOpenSource,
  onQuoteSelection,
  onRegenerateNoteProposal,
  onRejectEntryMetaProposal,
  onRejectNoteProposal,
  onRejectTagProposal,
  onRetryAgentRun,
  onReturnToLatest,
  onScroll,
  quoteDisabled = false,
  quoteDisabledTitle,
  renderedMessages,
  scrollRef,
  streamingMessageId,
  toolEventsByMessageId,
  visibleMessageCount
}: AssistantMessageListProps) {
  return (
    <div className="relative size-full min-h-0 min-w-0">
      <div
        className="size-full min-h-0 min-w-0 overflow-auto p-2"
        ref={scrollRef}
        onScroll={onScroll}
      >
        <div className="min-h-full" ref={contentRef}>
          {visibleMessageCount > 0 ? (
            <>
              {hiddenMessageCount > 0 ? (
                <div className="mb-2 flex justify-center">
                  <Button size="xs" type="button" variant="ghost" onClick={onLoadEarlier}>
                    加载更早的 {Math.min(messageBatchSize, hiddenMessageCount)} 条消息
                  </Button>
                </div>
              ) : null}
              {renderedMessages.map((message) => (
                <ChatMessage
                  awaitingApproval={awaitingApproval && message.message_id === streamingMessageId}
                  highlighted={message.message_id === highlightedMessageId}
                  proposalsDisabled={proposalsDisabled}
                  decidingProposalId={decidingProposalId}
                  key={message.message_id}
                  message={message}
                  noteProposals={
                    noteProposalsByMessageId[message.message_id] ?? message.note_proposals
                  }
                  streaming={message.message_id === streamingMessageId}
                  toolEvents={toolEventsByMessageId[message.message_id] ?? message.tool_events}
                  onApplyNoteProposal={onApplyNoteProposal}
                  onApplyEntryMetaProposal={onApplyEntryMetaProposal}
                  onApplyTagProposal={onApplyTagProposal}
                  onAddSciverseSource={onAddSciverseSource}
                  onCopyAnswer={onCopyAnswer}
                  onOpenMessage={onOpenMessage}
                  onOpenSource={onOpenSource}
                  onRegenerateNoteProposal={onRegenerateNoteProposal}
                  onRejectNoteProposal={onRejectNoteProposal}
                  onRejectEntryMetaProposal={onRejectEntryMetaProposal}
                  onRejectTagProposal={onRejectTagProposal}
                  onRetryAgentRun={onRetryAgentRun}
                />
              ))}
            </>
          ) : (
            <div data-material="sidebar-empty" className="grid h-full min-h-48 min-w-0 place-items-center overflow-hidden rounded-md border border-dashed bg-muted/20 p-4 text-center text-xs leading-5 text-muted-foreground">
              <span className="block max-w-[13.5rem] whitespace-normal break-words">
                Ask about the current content or pinned context.
              </span>
            </div>
          )}
          <div aria-hidden="true" className="h-px" ref={endRef} />
        </div>
      </div>
      {!messagesAtBottom && visibleMessageCount > 0 ? (
        <Button
          className="absolute bottom-3 right-3 gap-1 rounded-full shadow-md"
          size="xs"
          title="回到最新消息"
          type="button"
          variant="secondary"
          onClick={onReturnToLatest}
        >
          <ArrowDown size={13} aria-hidden="true" />
          最新消息
        </Button>
      ) : null}
      <ChatSelectionToolbar
        containerRef={contentRef}
        scrollRef={scrollRef}
        quoteDisabled={quoteDisabled}
        quoteDisabledTitle={quoteDisabledTitle}
        onCopy={onCopySelection}
        onQuote={onQuoteSelection}
      />
    </div>
  );
}

// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { useState, type ComponentProps } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useAssistantContextState } from '@/app/useAssistantContextState';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import type { Conversation, ConversationMessage } from '@/shared/ipc/assistantApi';
import { pdfBlockDrag, type PdfBlockDragItem } from '@/shared/lib/pdfBlockDrag';
import type { AssistantContextItem } from '@/shared/types/assistant';
import { AssistantPanel } from './AssistantPanel';
import type { AssistantComposerDraft } from './AssistantComposerEditor';
import { setAssistantBackgroundRun } from './assistantBackgroundRuns';
import { runAssistantHarness } from '../harness/engine';

const mocks = vi.hoisted(() => ({
  notify: vi.fn(),
  dismiss: vi.fn(),
  disks: new Map<string, Conversation>(),
  nextId: 0,
}));

vi.mock('@/shared/components/AppearanceProvider', () => ({
  useAppearance: () => ({ appearance: 'standard', setAppearance: vi.fn() }),
}));
vi.mock('@/shared/hooks/useToast', () => ({
  useToast: () => ({ notify: mocks.notify, dismiss: mocks.dismiss }),
}));
vi.mock('./ExecutionRecovery', () => ({ ExecutionRecovery: () => null }));
vi.mock('./useAssistantAutoScroll', () => ({
  useAssistantAutoScroll: () => ({
    containerRef: { current: null },
    contentRef: { current: null },
    endRef: { current: null },
    forceNextScroll: vi.fn(),
    pauseAutoScroll: vi.fn(),
    handleScroll: vi.fn(),
    isAtBottom: true,
  }),
}));
vi.mock('../harness/engine', () => ({
  runAssistantHarness: vi.fn(),
  AssistantHarnessError: class extends Error {},
}));
vi.mock('../harness/durableHarness', () => ({ acknowledgeExecution: vi.fn() }));
vi.mock('../local-agent/runner', () => ({ runLocalAgentHarness: vi.fn() }));
vi.mock('@/shared/ipc/localAgentApi', () => ({ detectLocalAgent: vi.fn() }));
vi.mock('@/shared/ipc/assistantApi', async (original) => ({
  ...(await original<typeof import('@/shared/ipc/assistantApi')>()),
  getLlmSettings: vi.fn(async () => ({
    profiles: [{ id: 'test', name: 'test', model: 'test' }],
    assistant_profile_id: 'test',
  })),
  subscribeLlmSettings: () => () => {},
  getCachedConversations: () => null,
  listConversations: vi.fn(async () =>
    [...mocks.disks.values()].map(({ messages, ...item }) => ({
      ...item,
      message_count: messages.length,
    }))
  ),
  loadConversation: vi.fn(async (_: string, id: string) => structuredClone(mocks.disks.get(id))),
  createConversation: vi.fn(async (_: string, title: string, scope: Conversation['scope_snapshot']) => {
    const item = {
      id: `conversation-${++mocks.nextId}`,
      title,
      scope_snapshot: scope,
      messages: [],
      created_at: '',
      updated_at: '',
    };
    mocks.disks.set(item.id, item);
    return structuredClone(item);
  }),
  appendConversationMessages: vi.fn(async (_: string, id: string, messages: ConversationMessage[]) => {
    const item = mocks.disks.get(id)!;
    item.messages.push(
      ...messages.map((message, index) => ({
        ...message,
        message_id: `${id}-${item.messages.length + index}`,
        created_at: '',
        source_links: [],
      }))
    );
    return structuredClone(item);
  }),
  updateConversationMessage: vi.fn(
    async (_: string, id: string, messageId: string, patch: Partial<ConversationMessage>) => {
      const item = mocks.disks.get(id)!;
      Object.assign(item.messages.find((message) => message.message_id === messageId)!, patch);
      return structuredClone(item);
    }
  ),
  saveAgentRun: vi.fn(async () => {}),
}));

type PendingRun = {
  options: Parameters<typeof runAssistantHarness>[0];
  finish: (value: Awaited<ReturnType<typeof runAssistantHarness>>) => void;
};

const pendingRuns: PendingRun[] = [];
const rangeRectsDescriptor = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects');

const paperEntry: LibraryEntry = {
  id: 'paper-1',
  title: '目标论文',
  contents: [],
  tagIds: [],
  tags: [],
  fields: {},
  createdAt: '',
  updatedAt: '',
  pdfFileName: 'paper-1.pdf',
  parseMessage: null,
  parseEndpoint: null,
  status: 'Parsed',
  progress: 100,
};

const externalEntryItem: AssistantContextItem = {
  id: 'entry:paper-ext',
  kind: 'entry',
  entryId: 'paper-ext',
  entryTitle: '外部附加论文',
  addedAt: '2026-01-01T00:00:00Z',
};

const draggedBlock: PdfBlockDragItem = {
  entryId: paperEntry.id,
  workspaceRoot: 'fixture',
  bbox: [100, 100, 800, 400],
  segment: {
    uid: 'block-4',
    bbox: [100, 100, 800, 400],
    page_idx: 3,
    segment_type: 'paragraph',
    text: 'Exact dragged evidence.',
    markdown: 'Exact dragged evidence.',
  } as PdfBlockDragItem['segment'],
};

HTMLElement.prototype.scrollIntoView = vi.fn();

beforeEach(() => {
  mocks.disks.clear();
  mocks.nextId = 0;
  pendingRuns.length = 0;
  mocks.notify.mockClear();
  mocks.dismiss.mockClear();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(224);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(384);
  vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value: () => {
      const rect = new DOMRect(0, 0, 1, 1);
      return { 0: rect, length: 1, item: () => rect };
    },
  });
  vi.mocked(runAssistantHarness).mockImplementation(
    (options) =>
      new Promise((resolve, reject) => {
        pendingRuns.push({ options, finish: resolve });
        options.abortSignal?.addEventListener('abort', () => reject(new Error('用户停止')), { once: true });
      })
  );
});

afterEach(() => {
  cleanup();
  setAssistantBackgroundRun(null);
  pdfBlockDrag.cancel();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (rangeRectsDescriptor) {
    Object.defineProperty(Range.prototype, 'getClientRects', rangeRectsDescriptor);
  } else {
    Reflect.deleteProperty(Range.prototype, 'getClientRects');
  }
});

it('clears inline and pinned segment mentions on send and queue without re-inserting them, while allowing re-add and manual removal', async () => {
  let latestContextItems: AssistantContextItem[] = [];
  let addExternalSegment!: (item: AssistantContextItem) => void;

  function Harness() {
    const { assistantContext, setAssistantContext, replaceAssistantContext } = useAssistantContextState();
    const [composerDraft, setComposerDraft] = useState<AssistantComposerDraft | null>(null);
    latestContextItems = assistantContext.items;
    addExternalSegment = (item) =>
      setAssistantContext((current) => ({
        items: [...current.items.filter((existing) => existing.id !== item.id), item],
      }));

    return (
      <TooltipProvider>
        <AssistantPanel
          {...({
            root: 'fixture',
            status: 'ready',
            activeEntry: null,
            activeTag: null,
            activeNote: null,
            activeSegment: null,
            activeSurface: { kind: 'library', surfaceKey: 'library', entryId: null, noteId: null, segmentUid: null, capturedAt: '', pane: 'left' },
            assistantContext,
            composerDraft,
            draftQuestion: null,
            entries: [paperEntry],
            tags: [],
            onComposerDraftChange: setComposerDraft,
            onReplaceAssistantContext: replaceAssistantContext,
            onClearAssistantContext: () => setAssistantContext({ items: [] }),
            onDraftQuestionConsumed: vi.fn(),
            onRemoveAssistantContextItem: (id: string) =>
              setAssistantContext((current) => ({ items: current.items.filter((item) => item.id !== id) })),
            onAddAssistantContext: vi.fn(),
          } as unknown as ComponentProps<typeof AssistantPanel>)}
        />
      </TooltipProvider>
    );
  }

  const ui = render(<Harness />);
  await waitFor(() =>
    expect(ui.getByRole('combobox', { name: '对话模型' }).textContent).toContain('test')
  );

  // Add a non-segment external context item and a pinned selection segment.
  act(() => {
    addExternalSegment(externalEntryItem);
    addExternalSegment({
      id: `selection:${paperEntry.id}:block-4`,
      kind: 'segment',
      entryId: paperEntry.id,
      entryTitle: paperEntry.title,
      segmentUid: 'block-4',
      pageIdx: 3,
      text: 'Pinned selection passage',
      addedAt: 'first',
    });
  });
  await waitFor(() => expect(ui.container.querySelectorAll('[data-context-mention]')).toHaveLength(1));

  // Normal Send: clears composer and removes the segment from assistantContext without re-inserting it,
  // while keeping non-segment external entry context intact.
  fireEvent.click(ui.getByRole('button', { name: '发送' }));
  await waitFor(() => expect(pendingRuns).toHaveLength(1));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(ui.container.querySelectorAll('[data-context-mention]')).toHaveLength(0);
  expect(ui.getByRole('textbox', { name: '输入问题' }).textContent).toBe('');
  expect(latestContextItems.map((item) => item.id)).toEqual([externalEntryItem.id]);
  expect(pendingRuns[0].options.assistantContext?.items.map((item) => item.id)).toContain(
    `selection:${paperEntry.id}:block-4`
  );

  // While busy, drag the PDF block into the composer and Queue Send.
  const composerTarget = ui.container.querySelector('[data-material="composer"]') as HTMLElement;
  vi.spyOn(composerTarget, 'getBoundingClientRect').mockReturnValue(new DOMRect(500, 100, 300, 250));
  act(() => {
    pdfBlockDrag.begin(draggedBlock, 600, 200);
    pdfBlockDrag.finish(600, 200);
  });
  await waitFor(() => expect(ui.container.querySelectorAll('[data-context-mention]')).toHaveLength(1));
  expect(latestContextItems.map((item) => item.id)).toContain(`segment:${paperEntry.id}:block-4`);

  fireEvent.click(ui.getByRole('button', { name: '排队发送' }));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(ui.container.querySelectorAll('[data-context-mention]')).toHaveLength(0);
  expect(ui.getByRole('textbox', { name: '输入问题' }).textContent).toBe('');
  expect(latestContextItems.map((item) => item.id)).toEqual([externalEntryItem.id]);

  // Finish the first run and verify the queued run receives the frozen dragged segment.
  await act(async () => {
    pendingRuns[0].finish({ answer: '第一轮回答', sources: [] });
  });
  await waitFor(() => expect(pendingRuns).toHaveLength(2));
  expect(pendingRuns[1].options.assistantContext?.items.map((item) => item.id)).toContain(
    `segment:${paperEntry.id}:block-4`
  );
  await act(async () => {
    pendingRuns[1].finish({ answer: '第二轮回答', sources: [] });
  });

  // After sending & queuing, adding the SAME segment again still inserts it cleanly,
  // and removing it manually removes it from both the editor and assistantContext.
  act(() => {
    addExternalSegment({
      id: `selection:${paperEntry.id}:block-4`,
      kind: 'segment',
      entryId: paperEntry.id,
      entryTitle: paperEntry.title,
      segmentUid: 'block-4',
      pageIdx: 3,
      text: 'Pinned selection passage',
      addedAt: 'second',
    });
  });
  await waitFor(() => expect(ui.container.querySelectorAll('[data-context-mention]')).toHaveLength(1));
  fireEvent.click(ui.getByRole('button', { name: /移除引用：目标论文/ }));
  await waitFor(() => expect(ui.container.querySelectorAll('[data-context-mention]')).toHaveLength(0));
  expect(latestContextItems.map((item) => item.id)).toEqual([externalEntryItem.id]);
});

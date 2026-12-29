// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationMessage } from '@/shared/ipc/assistantApi';
import {
  buildChatQuoteMentionAttrs,
  captureAssistantQuoteAnchor,
  collectQuotableBlocks,
  extractCleanSelectionText,
  formatChatQuoteLabel,
  readChatSelectionInContainer,
  requestAssistantChatQuote,
  resolveAssistantQuoteBlocks,
  subscribeAssistantChatQuote
} from './assistantChatQuote';
import { AssistantComposerEditor, type AssistantComposerDraft } from './AssistantComposerEditor';
import { ChatMessage } from './ChatMessage';
import { ChatSelectionToolbar } from './ChatSelectionToolbar';

const rangeRectsDescriptor = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects');
const rangeBoundingDescriptor = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect');

function stubRangeRect(rect = new DOMRect(120, 180, 140, 20)) {
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => rect
  });
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value: () => ({ 0: rect, length: 1, item: () => rect, [Symbol.iterator]: function* () { yield rect; } })
  });
}

function selectTextNode(node: Text, start = 0, end = node.textContent?.length ?? 0) {
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  return range;
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
  stubRangeRect();
});

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (rangeRectsDescriptor) Object.defineProperty(Range.prototype, 'getClientRects', rangeRectsDescriptor);
  else Reflect.deleteProperty(Range.prototype, 'getClientRects');
  if (rangeBoundingDescriptor) Object.defineProperty(Range.prototype, 'getBoundingClientRect', rangeBoundingDescriptor);
  else Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
});

describe('assistantChatQuote helpers', () => {
  it('formats compact quote labels with ellipsis when long', () => {
    expect(formatChatQuoteLabel('  么我可以帮你的吗  ')).toBe('“么我可以帮你的吗”');
    expect(formatChatQuoteLabel('这是一段超过二十二个字符用来测试截断效果的对话内容')).toBe('“这是一段超过二十二个字符用来测试截断效果的对…”');
  });

  it('deduplicates KaTeX mathml + html layers into clean TeX text', () => {
    const host = document.createElement('div');
    host.innerHTML = '公式 <span class="katex"><span class="katex-mathml"><math><semantics><annotation encoding="application/x-tex">E = mc^2</annotation></semantics></math></span><span class="katex-html">E = mc2</span></span> 结束';
    document.body.appendChild(host);
    const range = document.createRange();
    range.selectNodeContents(host);
    expect(extractCleanSelectionText(range)).toBe('公式 $E = mc^2$ 结束');
    host.remove();
  });

  it('accepts selections inside assistant/user quote regions and rejects streaming or cross-message ranges', () => {
    const container = document.createElement('div');
    container.innerHTML = `
      <div data-chat-quote-region="true" data-quote-message-id="m1" data-quote-message-role="assistant" data-quote-conversation-id="c1">
        <p id="p1">第一条回复正文</p>
      </div>
      <div data-chat-quote-region="true" data-quote-message-id="m2" data-quote-message-role="user" data-quote-conversation-id="c1">
        <p id="p2">用户历史提问</p>
      </div>
      <div data-chat-quote-region="true" data-chat-quote-streaming="true" data-quote-message-id="m3" data-quote-message-role="assistant">
        <p id="p3">流式输出中</p>
      </div>
      <div id="header">外部标题按钮</div>
    `;
    document.body.appendChild(container);

    const p1Text = container.querySelector('#p1')!.firstChild as Text;
    selectTextNode(p1Text, 0, 4);
    expect(readChatSelectionInContainer(container, window.getSelection())).toMatchObject({
      conversationId: 'c1',
      messageId: 'm1',
      quoteAnchor: { blockIndex: 0, endBlockIndex: 0, suffix: '复正文' },
      role: 'assistant',
      text: '第一条回'
    });

    const p2Text = container.querySelector('#p2')!.firstChild as Text;
    selectTextNode(p2Text);
    const userSelection = readChatSelectionInContainer(container, window.getSelection());
    expect(userSelection).toMatchObject({
      conversationId: 'c1',
      messageId: 'm2',
      role: 'user',
      text: '用户历史提问'
    });
    expect(userSelection?.quoteAnchor).toBeUndefined();

    const p3Text = container.querySelector('#p3')!.firstChild as Text;
    selectTextNode(p3Text);
    expect(readChatSelectionInContainer(container, window.getSelection())).toBeNull();

    const cross = document.createRange();
    cross.setStart(p1Text, 0);
    cross.setEnd(p2Text, 3);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(cross);
    expect(readChatSelectionInContainer(container, window.getSelection())).toBeNull();

    const headerText = container.querySelector('#header')!.firstChild as Text;
    selectTextNode(headerText);
    expect(readChatSelectionInContainer(container, window.getSelection())).toBeNull();

    container.remove();
  });

  it('captures and resolves exact sub-paragraph anchors inside long assistant replies with duplicate text and nested lists', () => {
    const region = document.createElement('div');
    region.innerHTML = `
      <div class="assistant-markdown">
        <p id="b0">第一段提到相同术语 Transformer 的背景。</p>
        <ul>
          <li id="b1"><p id="b1p">列表项一：这里也出现 Transformer。</p><ul><li id="b2"><p id="b2p">子列表项：真正要引用的 Transformer 结论在这里。</p></li></ul></li>
          <li id="b3">紧凑列表项二：总结内容。</li>
        </ul>
        <pre id="b4"><code>const answer = 42;</code></pre>
      </div>
    `;
    document.body.appendChild(region);

    const blocks = collectQuotableBlocks(region);
    expect(blocks.map((el) => el.id)).toEqual(['b0', 'b1p', 'b2p', 'b3', 'b4']);

    // Selecting duplicate phrase inside nested list item resolves only that inner paragraph.
    const nestedNode = region.querySelector('#b2p')!.firstChild as Text;
    const termStart = nestedNode.textContent!.indexOf('Transformer');
    const nestedRange = selectTextNode(nestedNode, termStart, termStart + 'Transformer'.length);
    const nestedAnchor = captureAssistantQuoteAnchor(region, nestedRange);
    expect(nestedAnchor).toEqual({
      blockIndex: 2,
      endBlockIndex: 2,
      prefix: '子列表项：真正要引用的',
      suffix: '结论在这里。'
    });
    const resolvedSingle = resolveAssistantQuoteBlocks(region, {
      quoteAnchor: nestedAnchor,
      quoteText: 'Transformer'
    });
    expect(resolvedSingle.map((el) => el.id)).toEqual(['b2p']);

    // Even if a new paragraph is prepended so blockIndex shifts, prefix/suffix disambiguates the exact block.
    const shiftedAnchor = { ...nestedAnchor!, blockIndex: 0, endBlockIndex: 0 };
    const resolvedShifted = resolveAssistantQuoteBlocks(region, {
      quoteAnchor: shiftedAnchor,
      quoteText: 'Transformer'
    });
    expect(resolvedShifted.map((el) => el.id)).toEqual(['b2p']);

    // Cross-block selection resolves the exact consecutive block slice.
    const crossRange = document.createRange();
    crossRange.setStart(region.querySelector('#b3')!.firstChild!, 0);
    crossRange.setEnd(region.querySelector('#b4 code')!.firstChild!, 10);
    const crossAnchor = captureAssistantQuoteAnchor(region, crossRange);
    expect(crossAnchor).toMatchObject({ blockIndex: 3, endBlockIndex: 4 });
    const resolvedCross = resolveAssistantQuoteBlocks(region, {
      quoteAnchor: crossAnchor,
      quoteText: '紧凑列表项二：总结内容。 const answ'
    });
    expect(resolvedCross.map((el) => el.id)).toEqual(['b3', 'b4']);

    region.remove();
  });

  it('delivers queued cross-surface quotes to late subscribers matching the same workspace root', () => {
    const received: string[] = [];
    requestAssistantChatQuote('root-a', { messageId: 'm1', role: 'assistant', text: '延迟送达' });
    const unsubOther = subscribeAssistantChatQuote('root-b', (req) => received.push(`b:${req.quote.text}`));
    expect(received).toEqual([]);
    const unsubSame = subscribeAssistantChatQuote('root-a', (req) => received.push(`a:${req.quote.text}`));
    expect(received).toEqual(['a:延迟送达']);
    unsubOther();
    unsubSame();
  });
});

describe('ChatSelectionToolbar', () => {
  function Harness({ onQuote, onCopy, quoteDisabled = false }: {
    onQuote?: (quote: { conversationId?: string | null; messageId: string; role: 'assistant' | 'user'; text: string }) => void;
    onCopy?: (text: string) => void;
    quoteDisabled?: boolean;
  }) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    return (
      <div ref={scrollRef} data-testid="scroll-container">
        <div ref={contentRef}>
          <div
            data-chat-quote-region="true"
            data-quote-conversation-id="conv-1"
            data-quote-message-id="msg-1"
            data-quote-message-role="assistant"
          >
            <p data-testid="quote-text">这是一段可以被引用的回复</p>
          </div>
        </div>
        <ChatSelectionToolbar
          containerRef={contentRef}
          scrollRef={scrollRef}
          quoteDisabled={quoteDisabled}
          onCopy={onCopy}
          onQuote={onQuote}
        />
      </div>
    );
  }

  it('shows quote and copy actions on selection, triggers callbacks, and dismisses on Escape or scroll', () => {
    const onQuote = vi.fn();
    const onCopy = vi.fn();
    render(<Harness onQuote={onQuote} onCopy={onCopy} />);

    const paragraph = screen.getByTestId('quote-text');
    fireEvent.mouseDown(paragraph);
    selectTextNode(paragraph.firstChild as Text, 2, 10);
    fireEvent.mouseUp(paragraph);

    expect(screen.getByRole('toolbar', { name: '选中文本操作' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '引用' }));
    expect(onQuote).toHaveBeenCalledWith({
      conversationId: 'conv-1',
      messageId: 'msg-1',
      quoteAnchor: { blockIndex: 0, endBlockIndex: 0, prefix: '这是', suffix: '回复' },
      role: 'assistant',
      text: '一段可以被引用的'
    });
    expect(screen.queryByRole('toolbar', { name: '选中文本操作' })).toBeNull();

    fireEvent.mouseDown(paragraph);
    selectTextNode(paragraph.firstChild as Text, 0, 4);
    fireEvent.mouseUp(paragraph);
    fireEvent.click(screen.getByRole('button', { name: '复制' }));
    expect(onCopy).toHaveBeenCalledWith('这是一段');
    expect(screen.queryByRole('toolbar', { name: '选中文本操作' })).toBeNull();

    fireEvent.mouseDown(paragraph);
    selectTextNode(paragraph.firstChild as Text, 0, 4);
    fireEvent.mouseUp(paragraph);
    expect(screen.getByRole('toolbar', { name: '选中文本操作' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('toolbar', { name: '选中文本操作' })).toBeNull();

    fireEvent.mouseDown(paragraph);
    selectTextNode(paragraph.firstChild as Text, 0, 4);
    fireEvent.mouseUp(paragraph);
    expect(screen.getByRole('toolbar', { name: '选中文本操作' })).toBeTruthy();
    fireEvent.scroll(screen.getByTestId('scroll-container'));
    expect(screen.queryByRole('toolbar', { name: '选中文本操作' })).toBeNull();
  });
});

describe('AssistantComposerEditor and ChatMessage quote integration', () => {
  it('inserts multiple inline quote chips without overwriting draft text or polluting library contextItems', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(224);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(384);
    const onChange = vi.fn();
    const onConsumed = vi.fn();
    const draft: AssistantComposerDraft = {
      document: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '请对比 ' }] }] },
      snapshot: { mentions: [], text: '请对比 ' }
    };
    const baseProps = {
      composerDraft: draft,
      disabled: false,
      draftQuestion: null,
      entries: [],
      tags: [],
      onChange,
      onDraftQuestionConsumed: vi.fn(),
      onPendingQuoteConsumed: onConsumed,
      onSubmit: vi.fn(),
      resetKey: 0
    };

    const view = render(<AssistantComposerEditor {...baseProps} pendingQuote={null} />);
    await waitFor(() => expect(view.container.querySelector('.ProseMirror')).toBeTruthy());

    view.rerender(
      <AssistantComposerEditor
        {...baseProps}
        pendingQuote={{ id: 'q1', quote: { conversationId: 'c1', messageId: 'm1', role: 'assistant', text: '第一段话' } }}
      />
    );
    await waitFor(() => expect(view.container.querySelectorAll('[data-context-mention]')).toHaveLength(1));
    expect(onConsumed).toHaveBeenCalledTimes(1);

    view.rerender(
      <AssistantComposerEditor
        {...baseProps}
        pendingQuote={{ id: 'q2', quote: { conversationId: 'c1', messageId: 'm2', role: 'user', text: '第二段话' } }}
      />
    );
    await waitFor(() => expect(view.container.querySelectorAll('[data-context-mention]')).toHaveLength(2));

    const [snapshot, contextItems] = onChange.mock.lastCall ?? [];
    expect(snapshot.text).toContain('[C1]');
    expect(snapshot.text).toContain('[C2]');
    expect(snapshot.text).toContain('请对比');
    expect(snapshot.mentions).toEqual([
      expect.objectContaining({ kind: 'quote', marker: '[C1]', sourceMessageId: 'm1', sourceRole: 'assistant', text: '第一段话' }),
      expect.objectContaining({ kind: 'quote', marker: '[C2]', sourceMessageId: 'm2', sourceRole: 'user', text: '第二段话' })
    ]);
    expect(contextItems).toEqual([]);
  });

  it('renders inline quote chips in historical user messages and locates the source sub-paragraph on click', () => {
    const onOpenMessage = vi.fn();
    const quoteAnchor = { blockIndex: 2, endBlockIndex: 2, prefix: '请看', suffix: '结束' };
    const attrs = buildChatQuoteMentionAttrs({
      conversationId: 'c1',
      messageId: 'm1',
      quoteAnchor,
      role: 'assistant',
      text: '么我可以帮你的吗'
    }, 'quote:1');
    const message: ConversationMessage = {
      conversation_id: 'c1',
      created_at: '',
      message_id: 'm2',
      role: 'user',
      content: '关于 [C1] 再详细说说',
      source_links: [],
      parts: [{
        type: 'context-snapshot',
        items: [],
        composer: {
          text: '关于 [C1] 再详细说说',
          mentions: [{ ...attrs, charOffset: 3, marker: '[C1]' }]
        }
      }]
    };

    const view = render(
      <ChatMessage
        message={message}
        streaming={false}
        onOpenMessage={onOpenMessage}
        onOpenSource={vi.fn()}
      />
    );

    const chipButton = view.getByRole('button', { name: /定位引用：来自 Neuink 回复，引用/ });
    expect(chipButton.textContent).toContain('“么我可以帮你的吗”');
    fireEvent.click(chipButton);
    expect(onOpenMessage).toHaveBeenCalledWith({
      conversationId: 'c1',
      messageId: 'm1',
      quoteAnchor,
      quoteText: '么我可以帮你的吗',
      role: 'assistant'
    });
  });
});

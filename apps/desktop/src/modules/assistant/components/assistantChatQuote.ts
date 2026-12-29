import type {
  AssistantChatQuoteAnchor,
  AssistantChatQuoteInput,
  AssistantLocateMessageTarget
} from '@/shared/types/assistant';

export type PendingChatTextSelection = AssistantChatQuoteInput & {
  anchorRect: { bottom: number; left: number; right: number; top: number };
};

const MAX_QUOTE_LABEL_CHARS = 22;
const CONTEXT_SNIPPET_CHARS = 24;
const BLOCK_SELECTOR = 'p, li, h1, h2, h3, h4, h5, h6, pre, blockquote, tr';
const NESTED_LIST_CHILD_BLOCK_SELECTOR = 'ul, ol, p, blockquote, pre, table, h1, h2, h3, h4, h5, h6';

export function formatChatQuoteLabel(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (!compact) return '引用片段';
  const snippet = compact.length > MAX_QUOTE_LABEL_CHARS
    ? `${compact.slice(0, MAX_QUOTE_LABEL_CHARS)}…`
    : compact;
  return `“${snippet}”`;
}

export function buildChatQuoteMentionAttrs(quote: AssistantChatQuoteInput, id?: string) {
  const mentionId = id ?? `quote:${typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`}`;
  const normalizedText = quote.text.trim();
  return {
    contentId: null,
    contentKind: null,
    contentTitle: null,
    entryId: '',
    entryTitle: '',
    id: mentionId,
    kind: 'quote' as const,
    label: formatChatQuoteLabel(normalizedText),
    pageIdx: null,
    quoteAnchor: quote.quoteAnchor ?? null,
    role: 'evidence' as const,
    segmentType: null,
    segmentUid: null,
    sourceConversationId: quote.conversationId ?? null,
    sourceMessageId: quote.messageId,
    sourceRole: quote.role,
    tagId: null,
    tagName: null,
    text: normalizedText
  };
}

/**
 * Extracts selected chat text while preventing KaTeX dual-layer duplication
 * (`.katex-mathml` + `.katex-html`) and stripping hidden chip remove controls.
 */
export function extractCleanSelectionText(range: Range): string {
  const fragment = range.cloneContents();
  const wrapper = document.createElement('div');
  wrapper.appendChild(fragment);

  const hasSpecialNodes = Boolean(
    wrapper.querySelector('.katex, .katex-mathml, [data-assistant-context-chip]')
  );
  if (!hasSpecialNodes) {
    return normalizeExtractedText(range.toString());
  }

  return normalizeExtractedText(cleanElementTreeText(wrapper));
}

function cleanElementTreeText(root: HTMLElement): string {
  for (const katexNode of root.querySelectorAll('.katex')) {
    const annotation = katexNode.querySelector('annotation[encoding="application/x-tex"]');
    const tex = annotation?.textContent?.trim();
    if (tex) {
      const isDisplay = Boolean(katexNode.closest('.katex-display'));
      katexNode.replaceWith(document.createTextNode(isDisplay ? `$$${tex}$$` : `$${tex}$`));
    } else {
      for (const mathml of katexNode.querySelectorAll('.katex-mathml')) {
        mathml.remove();
      }
    }
  }
  for (const strayMathml of root.querySelectorAll('.katex-mathml')) {
    strayMathml.remove();
  }
  for (const chip of root.querySelectorAll('[data-assistant-context-chip]')) {
    for (const button of chip.querySelectorAll('button')) {
      if (button.getAttribute('aria-label')?.startsWith('移除引用')) {
        button.remove();
      }
    }
  }
  return root.textContent ?? '';
}

function extractCleanElementText(element: HTMLElement): string {
  const clone = element.cloneNode(true) as HTMLElement;
  return normalizeExtractedText(cleanElementTreeText(clone));
}

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u200B/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeMatchText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function elementFromNode(node: Node | null): HTMLElement | null {
  if (!node) return null;
  return node instanceof HTMLElement ? node : node.parentElement;
}

function isEditableElement(element: HTMLElement | null): boolean {
  if (!element) return false;
  return Boolean(element.closest('input, textarea, [contenteditable="true"]'));
}

function hasDirectListContent(li: HTMLElement): boolean {
  for (const child of Array.from(li.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      if (child.textContent?.trim()) return true;
      continue;
    }
    if (child instanceof HTMLElement && !child.matches(NESTED_LIST_CHILD_BLOCK_SELECTOR)) {
      if (child.textContent?.trim()) return true;
    }
  }
  return false;
}

/**
 * Enumerates leaf semantic blocks inside an assistant reply region so block-level
 * jump/highlight lands on a concrete paragraph, list item, heading, code block, or table row.
 */
export function collectQuotableBlocks(region: HTMLElement): HTMLElement[] {
  const candidates = Array.from(region.querySelectorAll<HTMLElement>(BLOCK_SELECTOR));
  const blocks: HTMLElement[] = [];
  for (const element of candidates) {
    if (element.closest('.katex, [data-assistant-context-chip]')) continue;
    const hasNestedBlock = Boolean(element.querySelector(BLOCK_SELECTOR));
    if (hasNestedBlock) {
      if (element.tagName === 'LI' && hasDirectListContent(element)) {
        blocks.push(element);
      }
      continue;
    }
    blocks.push(element);
  }
  return blocks;
}

function findBlockIndexForNode(
  region: HTMLElement,
  blockIndexMap: Map<HTMLElement, number>,
  node: Node | null
): number {
  let current = elementFromNode(node);
  while (current && current !== region) {
    const index = blockIndexMap.get(current);
    if (index !== undefined) return index;
    current = current.parentElement;
  }
  return -1;
}

function extractBoundarySnippet(
  block: HTMLElement,
  range: Range,
  edge: 'prefix' | 'suffix'
): string | undefined {
  try {
    const probe = document.createRange();
    if (edge === 'prefix') {
      probe.setStart(block, 0);
      probe.setEnd(range.startContainer, range.startOffset);
    } else {
      probe.setStart(range.endContainer, range.endOffset);
      probe.setEnd(block, block.childNodes.length);
    }
    const cleaned = normalizeMatchText(extractCleanSelectionText(probe));
    if (!cleaned) return undefined;
    return edge === 'prefix'
      ? cleaned.slice(-CONTEXT_SNIPPET_CHARS)
      : cleaned.slice(0, CONTEXT_SNIPPET_CHARS);
  } catch {
    return undefined;
  }
}

export function captureAssistantQuoteAnchor(
  region: HTMLElement,
  range: Range
): AssistantChatQuoteAnchor | null {
  const blocks = collectQuotableBlocks(region);
  if (!blocks.length) return null;
  const blockIndexMap = new Map(blocks.map((block, index) => [block, index]));
  let startIdx = findBlockIndexForNode(region, blockIndexMap, range.startContainer);
  let endIdx = findBlockIndexForNode(region, blockIndexMap, range.endContainer);

  if (startIdx < 0 || endIdx < 0) {
    const intersecting = blocks
      .map((block, index) => ({ block, index }))
      .filter(({ block }) => {
        try {
          return range.intersectsNode(block);
        } catch {
          return false;
        }
      });
    if (!intersecting.length) return null;
    if (startIdx < 0) startIdx = intersecting[0].index;
    if (endIdx < 0) endIdx = intersecting[intersecting.length - 1].index;
  }

  const blockIndex = Math.min(startIdx, endIdx);
  const endBlockIndex = Math.max(startIdx, endIdx);
  const prefix = extractBoundarySnippet(blocks[blockIndex], range, 'prefix');
  const suffix = extractBoundarySnippet(blocks[endBlockIndex], range, 'suffix');

  return {
    blockIndex,
    endBlockIndex,
    ...(prefix ? { prefix } : {}),
    ...(suffix ? { suffix } : {})
  };
}

function scoreBlockWindow(
  windowText: string,
  quoteText: string,
  prefix?: string,
  suffix?: string
): number {
  if (!windowText) return -1;
  const normalizedWindow = normalizeMatchText(windowText);
  const normalizedQuote = normalizeMatchText(quoteText);
  if (!normalizedQuote) return 0;

  let score = 0;
  const matchPos = normalizedWindow.indexOf(normalizedQuote);
  if (matchPos >= 0) {
    score += 10;
    if (prefix) {
      const normalizedPrefix = normalizeMatchText(prefix);
      if (normalizedPrefix && normalizedWindow.slice(0, matchPos).includes(normalizedPrefix)) {
        score += 5;
      }
    }
    if (suffix) {
      const normalizedSuffix = normalizeMatchText(suffix);
      if (normalizedSuffix && normalizedWindow.slice(matchPos + normalizedQuote.length).includes(normalizedSuffix)) {
        score += 5;
      }
    }
    return score;
  }

  // Fallback for minor spacing/punctuation differences across inline nodes.
  const compactWindow = normalizedWindow.replace(/\s+/g, '');
  const compactQuote = normalizedQuote.replace(/\s+/g, '');
  if (compactQuote && compactWindow.includes(compactQuote)) {
    return 6;
  }
  return -1;
}

/**
 * Resolves the concrete sub-paragraph block(s) inside an assistant reply region
 * from a saved Plan-B block anchor (with context-based disambiguation if blocks shifted).
 */
export function resolveAssistantQuoteBlocks(
  region: HTMLElement,
  target: Pick<AssistantLocateMessageTarget, 'quoteAnchor' | 'quoteText'>
): HTMLElement[] {
  const anchor = target.quoteAnchor;
  if (!anchor) return [];
  const blocks = collectQuotableBlocks(region);
  if (!blocks.length) return [];

  const span = Math.max(1, anchor.endBlockIndex - anchor.blockIndex + 1);
  const quoteText = target.quoteText ?? '';
  const expectedContextScore = 10
    + (anchor.prefix ? 5 : 0)
    + (anchor.suffix ? 5 : 0);

  if (anchor.blockIndex >= 0 && anchor.blockIndex < blocks.length) {
    const end = Math.min(blocks.length - 1, Math.max(anchor.blockIndex, anchor.endBlockIndex));
    const directSlice = blocks.slice(anchor.blockIndex, end + 1);
    if (!quoteText) return directSlice;
    const directText = directSlice.map(extractCleanElementText).join(' ');
    if (scoreBlockWindow(directText, quoteText, anchor.prefix, anchor.suffix) >= expectedContextScore) {
      return directSlice;
    }
  }

  // If block indices shifted slightly, search all windows of the same span using prefix/text/suffix.
  if (!quoteText) return [];
  const blockTexts = blocks.map(extractCleanElementText);
  let bestScore = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestSlice: HTMLElement[] = [];

  for (let start = 0; start <= blocks.length - span; start += 1) {
    const windowText = blockTexts.slice(start, start + span).join(' ');
    const score = scoreBlockWindow(windowText, quoteText, anchor.prefix, anchor.suffix);
    const distance = Math.abs(start - anchor.blockIndex);
    if (score > bestScore || (score === bestScore && score >= 0 && distance < bestDistance)) {
      bestScore = score;
      bestDistance = distance;
      bestSlice = blocks.slice(start, start + span);
    }
  }

  return bestScore >= 0 ? bestSlice : [];
}

function resolveRangeAnchorRect(range: Range): { bottom: number; left: number; right: number; top: number } | null {
  const rect = range.getBoundingClientRect();
  if (rect.width > 0 || rect.height > 0) {
    return { bottom: rect.bottom, left: rect.left, right: rect.right, top: rect.top };
  }
  const rects = Array.from(range.getClientRects()).filter((item) => item.width > 0 || item.height > 0);
  if (!rects.length) return null;
  return {
    bottom: Math.max(...rects.map((item) => item.bottom)),
    left: Math.min(...rects.map((item) => item.left)),
    right: Math.max(...rects.map((item) => item.right)),
    top: Math.min(...rects.map((item) => item.top))
  };
}

export function readChatSelectionInContainer(
  container: HTMLElement | null,
  selection: Selection | null
): PendingChatTextSelection | null {
  if (!container || !selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }
  const range = selection.getRangeAt(0);
  const startElement = elementFromNode(range.startContainer);
  const endElement = elementFromNode(range.endContainer);
  if (!startElement || !endElement) return null;
  if (!container.contains(startElement) || !container.contains(endElement)) return null;
  if (isEditableElement(startElement) || isEditableElement(endElement)) return null;

  const startRegion = startElement.closest<HTMLElement>('[data-chat-quote-region="true"]');
  const endRegion = endElement.closest<HTMLElement>('[data-chat-quote-region="true"]');
  if (!startRegion || startRegion !== endRegion || !container.contains(startRegion)) {
    return null;
  }
  if (startRegion.dataset.chatQuoteStreaming === 'true') {
    return null;
  }

  const messageId = startRegion.dataset.quoteMessageId;
  const role = startRegion.dataset.quoteMessageRole;
  if (!messageId || (role !== 'assistant' && role !== 'user')) {
    return null;
  }

  const text = extractCleanSelectionText(range);
  if (!text) return null;

  const anchorRect = resolveRangeAnchorRect(range);
  if (!anchorRect) return null;

  const quoteAnchor = role === 'assistant'
    ? captureAssistantQuoteAnchor(startRegion, range)
    : null;

  return {
    anchorRect,
    conversationId: startRegion.dataset.quoteConversationId || null,
    messageId,
    ...(quoteAnchor ? { quoteAnchor } : {}),
    role,
    text
  };
}

type QuoteBusRequest = { id: string; quote: AssistantChatQuoteInput; root: string };
type LocateBusRequest = AssistantLocateMessageTarget & { root: string };

let pendingQuoteRequest: QuoteBusRequest | null = null;
const quoteListeners = new Set<(request: QuoteBusRequest) => void>();

let pendingLocateRequest: LocateBusRequest | null = null;
const locateListeners = new Set<(request: LocateBusRequest) => void>();

/** Delivers a chat quote even when the assistant sidebar is temporarily unmounted. */
export function requestAssistantChatQuote(root: string, quote: AssistantChatQuoteInput) {
  const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const request: QuoteBusRequest = { id, quote, root };
  pendingQuoteRequest = request;
  for (const listener of quoteListeners) listener(request);
}

export function subscribeAssistantChatQuote(
  root: string,
  listener: (request: QuoteBusRequest) => void
) {
  const receive = (request: QuoteBusRequest) => {
    if (request.root !== root) return;
    if (pendingQuoteRequest === request) pendingQuoteRequest = null;
    listener(request);
  };
  quoteListeners.add(receive);
  if (pendingQuoteRequest?.root === root) receive(pendingQuoteRequest);
  return () => {
    quoteListeners.delete(receive);
  };
}

/** Scrolls to and highlights a message (or assistant sub-paragraph) even if the sidebar must mount first. */
export function requestLocateAssistantMessage(
  root: string,
  target: AssistantLocateMessageTarget
) {
  const request: LocateBusRequest = { ...target, root };
  pendingLocateRequest = request;
  for (const listener of locateListeners) listener(request);
}

export function subscribeLocateAssistantMessage(
  root: string,
  listener: (request: LocateBusRequest) => void
) {
  const receive = (request: LocateBusRequest) => {
    if (request.root !== root) return;
    if (pendingLocateRequest === request) pendingLocateRequest = null;
    listener(request);
  };
  locateListeners.add(receive);
  if (pendingLocateRequest?.root === root) receive(pendingLocateRequest);
  return () => {
    locateListeners.delete(receive);
  };
}

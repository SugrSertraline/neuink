import { Copy, TextQuote } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { calculateFloatingToolbarLayout, type FloatingToolbarLayout } from '@/modules/reader/components/pdf-reader/selectionToolbarLayout';
import type { AssistantChatQuoteInput } from '@/shared/types/assistant';
import { readChatSelectionInContainer, type PendingChatTextSelection } from './assistantChatQuote';

type ChatSelectionToolbarProps = {
  containerRef: RefObject<HTMLElement | null>;
  scrollRef?: RefObject<HTMLElement | null>;
  quoteDisabled?: boolean;
  quoteDisabledTitle?: string;
  onQuote?: (quote: AssistantChatQuoteInput) => void;
  onCopy?: (text: string) => void;
};

/**
 * Floating action bar for selected text inside assistant chat messages and full reply reader.
 * Owns only transient selection state; outer surfaces retain scroll ownership.
 */
export function ChatSelectionToolbar({
  containerRef,
  scrollRef,
  quoteDisabled = false,
  quoteDisabledTitle,
  onQuote,
  onCopy
}: ChatSelectionToolbarProps) {
  const [selection, setSelection] = useState<PendingChatTextSelection | null>(null);
  const [layout, setLayout] = useState<FloatingToolbarLayout | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const pointerInsideRef = useRef(false);

  const dismiss = useCallback(() => {
    setSelection(null);
    setLayout(null);
  }, []);

  const syncSelection = useCallback(() => {
    const next = readChatSelectionInContainer(containerRef.current, window.getSelection());
    setSelection(next);
    if (!next) setLayout(null);
  }, [containerRef]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && toolbarRef.current?.contains(target)) {
        return;
      }
      pointerInsideRef.current = Boolean(target && containerRef.current?.contains(target));
      dismiss();
    };

    const handleMouseUp = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && toolbarRef.current?.contains(target)) {
        return;
      }
      const startedInside = pointerInsideRef.current;
      pointerInsideRef.current = false;
      if (!startedInside && !(target && containerRef.current?.contains(target))) {
        return;
      }
      syncSelection();
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Escape') return;
      if (!event.shiftKey && event.key !== 'a' && event.key !== 'A') return;
      syncSelection();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setSelection((current) => {
        if (!current) return current;
        event.preventDefault();
        setLayout(null);
        return null;
      });
    };

    const handleSelectionChange = () => {
      if (pointerInsideRef.current) return;
      const nativeSelection = window.getSelection();
      if (!nativeSelection || nativeSelection.isCollapsed) {
        dismiss();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('keyup', handleKeyUp);
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('selectionchange', handleSelectionChange);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('selectionchange', handleSelectionChange);
      window.removeEventListener('resize', dismiss);
    };
  }, [containerRef, dismiss, syncSelection]);

  useEffect(() => {
    const scrollTarget = scrollRef?.current ?? containerRef.current;
    if (!scrollTarget) return;
    scrollTarget.addEventListener('scroll', dismiss, { passive: true });
    return () => {
      scrollTarget.removeEventListener('scroll', dismiss);
    };
  }, [containerRef, dismiss, scrollRef]);

  useLayoutEffect(() => {
    if (!selection || !toolbarRef.current) return;
    const element = toolbarRef.current;
    const bounds = element.getBoundingClientRect();
    const cssScale = element.offsetWidth > 0 && bounds.width > 0 ? bounds.width / element.offsetWidth : 1;
    const viewport = window.visualViewport;
    const area = {
      height: viewport?.height ?? window.innerHeight,
      left: viewport?.offsetLeft ?? 0,
      top: viewport?.offsetTop ?? 0,
      width: viewport?.width ?? window.innerWidth
    };
    const width = bounds.width > 0 ? bounds.width : 128;
    const height = element.scrollHeight > 0 ? element.scrollHeight * cssScale : 32;
    setLayout(calculateFloatingToolbarLayout({
      anchor: selection.anchorRect,
      contentHeight: height,
      contentWidth: width,
      cssScale,
      preferredPlacement: 'above',
      viewport: area
    }));
  }, [selection]);

  if (!selection) return null;

  const handleQuote = () => {
    if (quoteDisabled || !onQuote) return;
    const payload: AssistantChatQuoteInput = {
      conversationId: selection.conversationId,
      messageId: selection.messageId,
      ...(selection.quoteAnchor ? { quoteAnchor: selection.quoteAnchor } : {}),
      role: selection.role,
      text: selection.text
    };
    window.getSelection()?.removeAllRanges();
    dismiss();
    onQuote(payload);
  };

  const handleCopy = () => {
    const text = selection.text;
    dismiss();
    if (onCopy) {
      onCopy(text);
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
  };

  return createPortal(
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label="选中文本操作"
      data-chat-selection-toolbar="true"
      className="fixed z-50 flex items-center gap-0.5 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
      style={layout
        ? { left: `${layout.left}px`, top: `${layout.top}px` }
        : { left: `${selection.anchorRect.left}px`, top: `${selection.anchorRect.top}px`, visibility: 'hidden' }}
    >
      {onQuote ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={quoteDisabled}
          title={quoteDisabled ? quoteDisabledTitle : '引用选中片段到输入框'}
          className="h-6 gap-1 px-2 text-xs"
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={handleQuote}
        >
          <TextQuote size={13} aria-hidden="true" />
          引用
        </Button>
      ) : null}
      <Button
        type="button"
        size="xs"
        variant="ghost"
        title="复制选中文本"
        className="h-6 gap-1 px-2 text-xs"
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={handleCopy}
      >
        <Copy size={13} aria-hidden="true" />
        复制
      </Button>
    </div>,
    document.body
  );
}

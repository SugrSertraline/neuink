// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { IdeationState } from '@/shared/ipc/ideationApi';
import { SelectionIdeaDialog } from './SelectionIdeaDialog';
import { ReflowSelectionActions } from './ReflowSelectionActions';

const notify = vi.fn();
let collection: IdeationState | null;
let error: string | null;
vi.mock('@/shared/hooks/useToast', () => ({ useToast: () => ({ notify }) }));
vi.mock('@/modules/ideation/IdeationContext', () => ({
  useIdeationContext: () => ({ collection, error, activeBoard: collection?.boards?.[0],
    updateCollection(change: (state: IdeationState) => IdeationState) { collection = change(collection!); } })
}));
const props = { entryId: 'paper', entryTitle: 'Research Methods', close: vi.fn(),
  selection: { text: 'evidence', segment: { segment_type: 'paragraph' as const, text: 'Selected evidence', markdown: null,
    uid: 'source-1', bbox: null, page_idx: 4 } } };
beforeEach(() => {
  collection = { version: 2, placements: [], cards: [], boards: [] };
  error = null;
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('keeps the idea action without the study menu or its keyboard shortcut', () => {
  const onIdea = vi.fn();
  render(<ReflowSelectionActions pending={{ segment: props.selection.segment, position: { x: 100, y: 120 },
    selection: { text: props.selection.text, page_idx: 4, rects: [[10, 20, 60, 40]] } }}
    onClose={vi.fn()} onAsk={vi.fn()} onIdea={onIdea} />);
  expect(fireEvent.keyDown(document, { altKey: true, key: 'r' })).toBe(true);
  expect(screen.queryByText('AI 研读')).toBeNull();
  const idea = screen.getByRole('button', { name: '加入构思' });
  const ask = screen.getByRole('button', { name: '提问' });
  expect(idea.parentElement).toBe(ask.parentElement);
  expect(idea.className).toBe(ask.className);
  expect(idea.querySelector('svg')).toBeTruthy();
  fireEvent.click(idea);
  expect(onIdea).toHaveBeenCalledWith(props.selection);
});
it('keeps the paper, page and original selection when editing a new idea', () => {
  render(<SelectionIdeaDialog {...props} />);
  fireEvent.change(screen.getByLabelText('构思内容'), { target: { value: 'My new idea' } });
  expect(collection?.cards).toHaveLength(0);
  fireEvent.click(screen.getByText('保存到构思'));
  expect(collection?.boards).toHaveLength(1);
  expect(collection?.cards[0]).toMatchObject({ entry_id: 'paper', kind: 'idea', body: 'My new idea',
    sources: [{ segment_uid: 'source-1', page_idx: 4, quote: 'evidence' }] });
  expect(collection?.placements[0].board_id).toBe(collection?.boards?.[0].id);
  expect(props.close).toHaveBeenCalledOnce();
});
it('files a question directly in the research worksheet, retaining its quote', () => {
  render(<SelectionIdeaDialog {...props} />);
  fireEvent.click(screen.getByText('研究问题'));
  expect(screen.getByText('研究问题').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByText('保存到构思'));
  expect(collection?.cards[0]).toMatchObject({ kind: 'problem', entry_id: 'paper',
    sources: [{ segment_uid: 'source-1', page_idx: 4, quote: 'evidence' }] });
});
it('does not write on cancel, while loading or on a read error', () => {
  const ui = render(<SelectionIdeaDialog {...props} />);
  fireEvent.click(screen.getByText('取消'));
  expect(collection?.cards).toHaveLength(0);
  collection = null;
  ui.rerender(<SelectionIdeaDialog {...props} />);
  expect(screen.getByText('保存到构思').hasAttribute('disabled')).toBe(true);
  error = '资料库不可用';
  ui.rerender(<SelectionIdeaDialog {...props} />);
  expect(screen.getByRole('alert').textContent).toContain(error);
  expect(screen.getByText('保存到构思').hasAttribute('disabled')).toBe(true);
});

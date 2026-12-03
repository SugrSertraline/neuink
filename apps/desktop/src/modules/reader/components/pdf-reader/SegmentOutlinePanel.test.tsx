// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SourceSegment } from '@/shared/types/domain';

import { SegmentOutlinePanel } from './SegmentOutlinePanel';

afterEach(cleanup);

describe('SegmentOutlinePanel', () => {
  it('renders a collapsible hierarchy and jumps to a heading', () => {
    const onJumpToSegment = vi.fn();
    render(
      <SegmentOutlinePanel
        activeSegmentUid="body"
        focusSegmentUid={null}
        open
        segments={[
          segment('chapter', 'Chapter', 1),
          segment('section', 'Section', 2),
          segment('body', 'Body', null, 'paragraph')
        ]}
        onClose={() => undefined}
        onJumpToSegment={onJumpToSegment}
      />
    );

    expect(
      screen.getByRole('button', { name: 'Section' }).getAttribute('aria-current')
    ).toBe('location');
    const collapseButton = screen.getByRole('button', { name: '收起 Chapter' });
    expect(collapseButton.getAttribute('data-slot')).toBe('button');
    expect(collapseButton.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(collapseButton);
    expect(screen.queryByRole('button', { name: 'Section' })).toBeNull();
    const expandButton = screen.getByRole('button', { name: '展开 Chapter' });
    expect(expandButton.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(expandButton);
    fireEvent.click(screen.getByRole('button', { name: 'Section' }));
    expect(onJumpToSegment).toHaveBeenCalledWith('section');
  });
});

function segment(
  uid: string,
  text: string,
  level: number | null,
  segment_type: SourceSegment['segment_type'] = 'heading'
): SourceSegment {
  return {
    uid,
    segment_type,
    page_idx: level ?? 2,
    bbox: [100, (level ?? 3) * 100, 900, (level ?? 3) * 100 + 80],
    text,
    markdown: null,
    mineru_metadata: level ? { level: String(level) } : {}
  };
}

it('opens a saved block note from the notes navigation and shows an empty annotation state', () => {
  const openNote = vi.fn(), changeView = vi.fn();
  const source = segment('body', 'Source', null, 'paragraph');
  render(<SegmentOutlinePanel activeSegmentUid={null} focusSegmentUid={null} open initialView="notes" onViewChange={changeView}
    segments={[source]} notesBySegmentUid={new Map([['body', { segment_uid: 'body', text: 'Saved research note', created_at: '', updated_at: '' }]])}
    annotationsBySegmentUid={new Map()} onOpenNote={openNote} onOpenAnnotation={vi.fn()}
    onClose={vi.fn()} onJumpToSegment={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button', { name: /Saved research note/ }));
  expect(openNote).toHaveBeenCalledWith(source);
  fireEvent.click(screen.getByRole('button', { name: '批注 0' }));
  expect(changeView).toHaveBeenLastCalledWith('annotations');
  expect(screen.getByRole('button', { name: '批注 0' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('status').textContent).toContain('暂无批注');
  fireEvent.click(screen.getByRole('button', { name: '笔记 1' }));
  expect(screen.getByText('Saved research note')).toBeTruthy();
});

// @vitest-environment jsdom

import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { Link2 } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ReaderEmptyState, ReaderModeSwitch } from './ReaderSurfacePrimitives';
import { EntryContentHeader, ReaderDocumentHeading } from './EntryContentHeader';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('ReaderSurfacePrimitives', () => {
  it.each(['pdf', 'reflow'])('wraps long %s titles without changing or clipping the filename', (mode) => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const title = `AGV_Traffic_Management__${'a'.repeat(160)}.pdf`;
    const view = render(mode === 'pdf'
      ? <ReaderDocumentHeading title={title}>PDF</ReaderDocumentHeading>
      : <EntryContentHeader entryTitle={title} entryTitleTooltip contentTitle="重排版" />);
    const trigger = view.getByText(title);
    act(() => trigger.focus());
    const label = view.getByRole('tooltip', { hidden: true });
    const bubble = label.closest('[data-slot="tooltip-content"]')!;
    expect(label.textContent).toBe(title);
    expect(bubble.querySelector('wbr')).toBeTruthy();
    expect(bubble.classList.contains('[overflow-wrap:anywhere]')).toBe(true);
    expect(bubble.classList.contains('overflow-x-hidden')).toBe(true);
    expect(bubble.classList.contains('overflow-y-auto')).toBe(true);
    fireEvent.scroll(bubble);
    expect(view.getByRole('tooltip', { hidden: true })).toBe(label);
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(view.queryByRole('tooltip', { hidden: true })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps the page function as the title and the entry as supporting context', () => {
    const { getByText } = render(
      <EntryContentHeader contentTitle="条目概览" entryTitle="示例论文" />
    );

    expect(getByText('条目概览').className).toContain('font-semibold');
    expect(getByText('示例论文').className).toContain('text-muted-foreground');
  });

  it('lets detail actions use their natural width before wrapping', () => {
    const { container } = render(
      <EntryContentHeader contentTitle="PDF 内容" entryTitle="示例论文">
        <button type="button">导出</button>
        <button type="button">翻译任务</button>
      </EntryContentHeader>
    );

    expect(container.querySelector('.entry-content-header-title')?.className).toContain('flex-1');
    expect(container.querySelector('.entry-content-header-actions')?.className).toContain('flex-initial');
  });

  it('uses one accessible mode switch for notes and annotations', () => {
    const onValueChange = vi.fn();
    const { getByRole } = render(
      <ReaderModeSwitch
        items={[
          { label: '片段笔记', value: 'segment' },
          { badge: 2, label: '批注', value: 'annotation' }
        ]}
        value="segment"
        onValueChange={onValueChange}
      />
    );

    expect(getByRole('tab', { name: '片段笔记' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(getByRole('tab', { name: '批注 2' }));
    expect(onValueChange).toHaveBeenCalledWith('annotation');
  });

  it('renders a consistent title and next-step description for empty content', () => {
    const { getByText } = render(
      <ReaderEmptyState
        description="在阅读视图中插入来源后，会显示在这里。"
        icon={Link2}
        title="暂无来源链接"
      />
    );

    expect(getByText('暂无来源链接')).toBeTruthy();
    expect(getByText('在阅读视图中插入来源后，会显示在这里。')).toBeTruthy();
  });
});

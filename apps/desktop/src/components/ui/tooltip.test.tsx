/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipIconButton } from '@/shared/components/TooltipIconButton';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './tooltip';

class TestPointerEvent extends MouseEvent {
  pointerType = 'mouse';
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('PointerEvent', TestPointerEvent);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
async function tick(ms: number) { await act(async () => { vi.advanceTimersByTime(ms); }); }
function Demo() {
  return <TooltipProvider><Tooltip><TooltipTrigger asChild><button aria-label="阅读设置">设置</button></TooltipTrigger>
    <TooltipContent>调整阅读显示</TooltipContent></Tooltip></TooltipProvider>;
}
describe('Tooltip', () => {
  it('replaces the previous icon hint immediately, even if there was no pointerleave', () => {
    render(<TooltipProvider>
      {['打开片段卡片', '翻译此句', '选中此句'].map(label =>
        <TooltipIconButton key={label} label={label} tooltipSide="right" />)}
    </TooltipProvider>);
    const [card, translate, select] = screen.getAllByRole('button');
    act(() => select.focus());
    for (const target of [translate, card, select, translate]) {
      fireEvent.pointerMove(target);
      expect(screen.getByRole('tooltip', { hidden: true }).textContent).toBe(target.getAttribute('aria-label'));
      const bubble = document.querySelector('[data-slot="tooltip-content"]')!;
      expect(bubble.classList.contains('pointer-events-none')).toBe(true);
    }
    fireEvent.pointerLeave(translate);
    expect(screen.queryByRole('tooltip', { hidden: true })).toBeNull();
  });

  it('recovers on movement after a click without requiring the pointer to leave', async () => {
    render(<Demo />);
    const trigger = screen.getByRole('button');
    fireEvent.pointerMove(trigger);
    expect(screen.getByRole('tooltip', { hidden: true })).toBeTruthy();
    fireEvent.pointerDown(trigger, { buttons: 1 });
    fireEvent.pointerMove(trigger, { buttons: 1 });
    expect(screen.queryByRole('tooltip', { hidden: true })).toBeNull();
    fireEvent.pointerUp(trigger);
    fireEvent.pointerMove(trigger);
    expect(screen.getByRole('tooltip', { hidden: true })).toBeTruthy();
  });
  it('opens without a delay in the scaled tooltip layer', async () => {
    render(<Demo />);
    const trigger = screen.getByRole('button');
    fireEvent.pointerEnter(trigger);
    fireEvent.pointerMove(trigger);
    expect(screen.getByRole('tooltip', { hidden: true })).toBeTruthy();
    const bubble = document.querySelector('[data-slot="tooltip-content"]')!;
    expect(bubble.classList.contains('pointer-events-auto')).toBe(true);
    expect(bubble.classList.contains('bg-popover')).toBe(true);
    expect(bubble.classList.contains('text-popover-foreground')).toBe(true);
    expect(bubble.querySelector('svg')?.classList.contains('fill-popover')).toBe(true);
    expect(document.querySelector('[data-slot="overlay-viewport"]')?.className).toContain('z-[var(--z-tooltip)]');
    fireEvent.pointerDown(trigger, { buttons: 1 });
    fireEvent.pointerUp(trigger);
    expect(screen.queryByRole('tooltip', { hidden: true })).toBeNull();
  });

  it('opens on keyboard focus without stealing it and cancels when the page changes', async () => {
    render(<Demo />);
    const trigger = screen.getByRole('button');
    act(() => trigger.focus());
    await tick(0);
    expect(screen.getByRole('tooltip', { hidden: true })).toBeTruthy();
    expect(document.activeElement).toBe(trigger);
    fireEvent(window, new Event('neuink:reader-surface-change'));
    expect(screen.queryByRole('tooltip', { hidden: true })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('dismisses an immediate tooltip when the window loses focus', async () => {
    render(<Demo />);
    fireEvent.pointerEnter(screen.getByRole('button'));
    fireEvent.pointerMove(screen.getByRole('button'));
    fireEvent.blur(window);
    await tick(1000);
    expect(screen.queryByRole('tooltip', { hidden: true })).toBeNull();
  });
});

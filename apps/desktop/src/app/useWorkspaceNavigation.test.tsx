// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, waitFor, within } from '@testing-library/react';
import { useReducer, useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ActivityNavigation } from './ActivityNavigation';
import { WorkspaceSidebar, SidebarPanelSlot } from './WorkspaceSidebar';
import { WorkspaceTabsBar } from './WorkspaceTabsBar';
import { useWorkspaceNavigation } from './useWorkspaceNavigation';
import { hasUnsavedSurface } from './editSafety';
import { workspaceSurfaceReducer, type WorkspaceSurfaceLayout } from './workspaceSurface';
import type { SidePanel } from './activityBarState';
import { CardDirectoryTrigger, CardWorkspace } from '@/modules/ideation/CardWorkspace';
import { IdeationProvider } from '@/modules/ideation/IdeationContext';
import { useCardDirectory } from '@/modules/ideation/useCardDirectory';

vi.mock('./editSafety', () => ({ hasUnsavedSurface: vi.fn(() => false) }));
vi.mock('@/shared/ipc/ideationApi', () => ({
  readIdeation: async () => ({ revision: 'initial', state: { version: 2, cards: [], placements: [] } }),
}));
beforeEach(() => {
  vi.mocked(hasUnsavedSurface).mockReturnValue(false);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 40));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const initial: WorkspaceSurfaceLayout = {
  focusedPane: 'left', left: { kind: 'library' },
  leftTabs: [{ kind: 'library' }, { kind: 'daily-dashboard' }, { kind: 'pdf', entryId: 'paper' }],
  right: null, rightTabs: [],
};

function Host({ directoryEnabled = false }: { directoryEnabled?: boolean }) {
  const [layout, dispatch] = useReducer(workspaceSurfaceReducer, initial);
  const [panel, setPanel] = useState<SidePanel>('library');
  const open = useWorkspaceNavigation({ layout, dispatch, prepareSplit: vi.fn(), onBlockedMove: vi.fn(), onSelectPage: setPanel });
  const directory = useCardDirectory(directoryEnabled ? 'root' : null, Boolean(layout.right));
  return <TooltipProvider><IdeationProvider root={directoryEnabled ? 'root' : null}>
    <div aria-label="工作区标签"><WorkspaceTabsBar entries={[]} layout={layout}
      onSelect={(pane, surface) => open(surface, pane)} onClose={vi.fn()} onCloseOthers={vi.fn()}
      onClosePane={vi.fn()} onMove={vi.fn()} onSwap={vi.fn()}
      trailingAction={directoryEnabled ? <CardDirectoryTrigger directory={directory} /> : undefined} /></div>
    <ActivityNavigation focusedKind={layout.left.kind} activePanel={panel} noteDetails={false}
      onOpenPage={page => open({ kind: page })} onOpenRight={page => open({ kind: page }, 'right')} onSelectTool={setPanel} />
    <button onClick={() => open({ kind: 'daily-dashboard' })}>阅读统计入口</button>
    <WorkspaceSidebar open>
      <SidebarPanelSlot active={panel === 'daily-dashboard'}><aside className="app-sidebar" aria-label="当前侧栏">每日智能建议</aside></SidebarPanelSlot>
      {panel === 'library' ? <aside className="app-sidebar" aria-label="当前侧栏">条目库导航</aside> : null}
      <SidebarPanelSlot active={panel === 'assistant'}><aside className="app-sidebar" aria-label="当前侧栏">assistant<input aria-label="对话草稿" defaultValue="保留草稿" /></aside></SidebarPanelSlot>
    </WorkspaceSidebar>
    <output aria-label="当前页面">{layout.left.kind}</output>
    {directoryEnabled && <CardWorkspace directory={directory} entry={undefined} entries={[]} onOpenEntry={vi.fn()}
      onOpenSource={vi.fn()} onOpenIdeation={vi.fn()}><button>正文</button></CardWorkspace>}
  </IdeationProvider></TooltipProvider>;
}

it('opens and closes the right directory independently of the assistant and its draft', async () => {
  const ui = render(<Host directoryEnabled />);
  fireEvent.click(ui.getByRole('button', { name: '助手' }));
  const draft = ui.getByRole('textbox', { name: '对话草稿' }) as HTMLInputElement;
  fireEvent.change(draft, { target: { value: '还没发出的提问' } });
  const trigger = ui.getByRole('button', { name: /^卡片目录/ });
  fireEvent.click(trigger);
  expect(await ui.findByText('资料库暂无卡片。')).toBeTruthy();
  expect(ui.getByRole('textbox', { name: '对话草稿' })).toBe(draft);
  expect(draft.value).toBe('还没发出的提问');
  fireEvent.click(ui.getByRole('button', { name: '正文' }));
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  fireEvent.keyDown(draft, { key: 'Escape' });
  await waitFor(() => expect(trigger.getAttribute('aria-expanded')).toBe('false'));
  expect(document.activeElement).toBe(trigger);
  expect(ui.getByRole('textbox', { name: '对话草稿' })).toBe(draft);
  expect(draft.value).toBe('还没发出的提问');
});

it.each(['tab', 'statistics', 'rail'])('switches library → dashboard → library with the matching sidebar through %s', entry => {
  const ui = render(<Host />);
  const tabs = within(ui.getByLabelText('工作区标签'));
  const rail = within(ui.getByRole('navigation', { name: '主导航' }));
  fireEvent.click(entry === 'tab' ? tabs.getByRole('button', { name: '每日看板' })
    : entry === 'statistics' ? ui.getByRole('button', { name: '阅读统计入口' }) : rail.getByRole('button', { name: '每日看板' }));
  expect(ui.getByLabelText('当前页面').textContent).toBe('daily-dashboard');
  expect(ui.getByRole('complementary', { name: '当前侧栏' }).textContent).toBe('每日智能建议');
  expect(rail.getByRole('button', { name: '每日看板' }).getAttribute('aria-current')).toBe('true');
  fireEvent.click(tabs.getByRole('button', { name: '条目库' }));
  expect(ui.getByRole('complementary', { name: '当前侧栏' }).textContent).toBe('条目库导航');
  expect(rail.getByRole('button', { name: '条目库' }).getAttribute('aria-current')).toBe('true');
});

it('restores daily advice when reselecting an already-active dashboard tab after using the assistant', () => {
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  const ui = render(<Host />);
  const tabs = within(ui.getByLabelText('工作区标签'));
  const rail = within(ui.getByRole('navigation', { name: '主导航' }));
  fireEvent.click(tabs.getByRole('button', { name: '每日看板' }));
  fireEvent.click(rail.getByRole('button', { name: '助手' }));
  expect(ui.getByRole('complementary', { name: '当前侧栏' }).textContent).toContain('assistant');
  fireEvent.click(tabs.getByRole('button', { name: '每日看板' }));
  fireEvent.click(tabs.getByRole('button', { name: '每日看板' }));
  expect(ui.getByRole('complementary', { name: '当前侧栏' }).textContent).toBe('每日智能建议');
  expect(ui.container.querySelectorAll('.activitybar-group button.active')).toHaveLength(1);
});

it('keeps the chosen search tool when opening a paper', () => {
  const onSelectPage = vi.fn(), dispatch = vi.fn();
  const { result } = renderHook(() => useWorkspaceNavigation({ layout: initial, dispatch,
    prepareSplit: vi.fn(), onBlockedMove: vi.fn(), onSelectPage }));
  act(() => { result.current({ kind: 'pdf', entryId: 'paper' }); });
  expect(onSelectPage).not.toHaveBeenCalled();
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'open', surface: { kind: 'pdf', entryId: 'paper' } }));
});

it.each([false, true])('preserves split placement and save protection before selecting the sidebar (blocked=%s)', blocked => {
  vi.mocked(hasUnsavedSurface).mockReturnValue(blocked);
  const dispatch = vi.fn(), prepareSplit = vi.fn(), onBlockedMove = vi.fn(), onSelectPage = vi.fn();
  const { result } = renderHook(() => useWorkspaceNavigation({ layout: initial, dispatch, prepareSplit, onBlockedMove, onSelectPage }));
  let opened = false;
  act(() => { opened = result.current({ kind: 'daily-dashboard' }, 'right'); });
  expect(opened).toBe(!blocked);
  if (blocked) {
    expect(onBlockedMove).toHaveBeenCalledOnce();
    expect(dispatch).not.toHaveBeenCalled(); expect(prepareSplit).not.toHaveBeenCalled(); expect(onSelectPage).not.toHaveBeenCalled();
  } else {
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'move', key: 'daily-dashboard', pane: 'right' });
    expect(prepareSplit).toHaveBeenCalledWith({ kind: 'daily-dashboard' });
    expect(onSelectPage).toHaveBeenCalledWith('daily-dashboard');
  }
});

it('keeps one visible sidebar when switching panels and preserves the hidden assistant draft', () => {
  const ui = render(<Host />);
  const rail = within(ui.getByRole('navigation', { name: '主导航' }));
  fireEvent.click(rail.getByRole('button', { name: '助手' }));
  fireEvent.change(ui.getByRole('textbox', { name: '对话草稿' }), { target: { value: '尚未发送的提问' } });
  for (const name of ['条目库', '每日看板', '条目库', '每日看板', '助手']) {
    fireEvent.click(rail.getByRole('button', { name }));
    expect(ui.getAllByRole('complementary', { name: '当前侧栏' })).toHaveLength(1);
    expect(ui.container.querySelectorAll('.activitybar-group button.active')).toHaveLength(1);
    if (name === '每日看板') expect(ui.queryByText('条目库导航')).toBeNull();
  }
  expect((ui.getByRole('textbox', { name: '对话草稿' }) as HTMLInputElement).value).toBe('尚未发送的提问');
});


it('restores the ideation sidebar when selecting its tab, after honoring cross-pane edit guards', () => {
  const onSelectPage = vi.fn(), dispatch = vi.fn(), onBlockedMove = vi.fn();
  const layout: WorkspaceSurfaceLayout = { ...initial, left: { kind: 'ideation' }, leftTabs: [{ kind: 'ideation' }] };
  const { result } = renderHook(() => useWorkspaceNavigation({ layout, dispatch, prepareSplit: vi.fn(), onBlockedMove, onSelectPage }));
  act(() => { result.current({ kind: 'ideation' }, 'left'); });
  expect(onSelectPage).toHaveBeenCalledWith('ideation');
  onSelectPage.mockClear(); vi.mocked(hasUnsavedSurface).mockReturnValue(true);
  act(() => { expect(result.current({ kind: 'ideation' }, 'right')).toBe(false); });
  expect(onBlockedMove).toHaveBeenCalled(); expect(onSelectPage).not.toHaveBeenCalled();
});

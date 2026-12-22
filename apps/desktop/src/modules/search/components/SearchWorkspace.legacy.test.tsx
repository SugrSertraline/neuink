// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { ToastContext } from '@/shared/hooks/useToast';
import { SearchDialog } from './SearchDialog';
import { SearchPanel } from './SearchPanel';
const search = vi.hoisted(() => vi.fn((_options: { query: string }) => ({ busy: false, error: null, results: null })));
vi.mock('../hooks/useGlobalSearch', () => ({ useGlobalSearch: search }));
vi.mock('../hooks/useEmbeddingStatus', () => ({ useEmbeddingStatus: () => ({}) }));
vi.mock('../hooks/useSearchIndexBuildStatus', () => ({ useSearchIndexBuildStatus: () => ({}) }));
vi.mock('../hooks/useSearchIndexStatus', () => ({ useSearchIndexStatus: () => ({}) }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it.each([true, false])('treats the retired research shortcut as normal search text (sidebar %s)', panel => {
  const props = { root: 'test', status: 'ready' as const, onOpenResult: vi.fn() };
  render(<ToastContext.Provider value={{ notify: vi.fn(() => 'id'), dismiss: vi.fn() }}>
    {panel ? <SearchPanel {...props} /> : <SearchDialog open {...props} onOpenChange={vi.fn()} />}
  </ToastContext.Provider>);
  const input = screen.getByRole('combobox', { name: panel ? '搜索资料' : '全局搜索' });
  fireEvent.change(input, { target: { value: '/inspiration' } });
  expect(screen.queryByText('打开研究构思')).toBeNull();
  expect(search.mock.lastCall?.[0]).toMatchObject({ query: '/inspiration' });
});

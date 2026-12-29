// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EntryFieldRecommendations } from './EntryFieldRecommendations';

const api = vi.hoisted(() => ({
  run: vi.fn(), save: vi.fn(), refresh: vi.fn(), settings: vi.fn(), research: vi.fn(), web: vi.fn(), lookup: vi.fn(),
}));
vi.mock('@/modules/library/components/venueLookup', () => ({
  lookupOfficial: (...args: unknown[]) => api.lookup(...args) ?? Promise.resolve({ suggestions: [], notices: [] }),
}));
vi.mock('@/shared/ipc/assistantApi', () => ({ getLlmSettings: api.settings }));
vi.mock('@/shared/ipc/researchApi', () => ({ getResearchSettings: api.web, runResearchTool: api.research }));
vi.mock('@/modules/assistant/sdk/modelTasks', () => ({ runJsonModelTask: api.run }));
vi.mock('@/shared/ipc/workspaceApi', () => ({
  readPdfReader: async () => ({ segments: [{ text: 'Published in 2025 by Ada Lovelace, DOI 10.1234/example. Example Conference' }], annotations: ['private'] }),
}));
vi.mock('@/shared/ipc/fieldDefinitionsApi', () => ({
  updateEntryField: api.save,
  readFieldDefinitions: async () => [
    { name: '发表年份', kind: 'date', date_precision: 'year' },
    { name: '期刊／会议名称', kind: 'text' },
    { name: '收录情况', kind: 'multi_select', options: ['SCI', 'EI'] },
    { name: '中科院分区年份', kind: 'date', date_precision: 'year' },
    { name: '中科院分区', kind: 'select', options: ['1区', '2区'] },
    { name: 'CCF 等级', kind: 'select', options: ['A', 'B', 'C'] },
    { name: 'JCR 分区', kind: 'select', options: ['Q1'], hidden: true },
    { name: '作者', kind: 'text' }, { name: '出版社', kind: 'text', hidden: true }, { name: 'DOI', kind: 'text' },
  ],
}));
const remote = { name: 'Cloud', id: 'cloud', model: 'large', base_url: 'https://example.org/v1' };
const local = { name: 'Local', id: 'local', model: 'small', base_url: 'http://127.0.0.1:8080/v1' };
const entry = { id: 'id', title: 'paper', fields: { 作者: 'Existing' } };
afterEach(() => { localStorage.clear(); cleanup(); vi.resetAllMocks(); });

async function open(profiles = [remote, local], simple?: string, assistant: string | null = remote.id) {
  api.settings.mockResolvedValue({ profiles, assistant_profile_id: assistant, model_routing: { simple, overrides: {} } });
  render(<EntryFieldRecommendations root="root" entry={entry} refresh={api.refresh} />);
  expect(api.settings).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '推荐属性' }));
  await screen.findByRole('combobox', { name: '属性推荐模型' });
}

it('allows manual ratings without a model and protects existing, hidden and invalid fields', async () => {
  api.settings.mockResolvedValue({ profiles: [] });
  render(<EntryFieldRecommendations root="root" entry={{ ...entry, fields: { 'CCF 等级': 'B' } }} refresh={api.refresh} />);
  fireEvent.click(screen.getByRole('button', { name: '推荐属性' }));
  fireEvent.click(await screen.findByLabelText('SCI'));
  expect(screen.getByText('B')).toBeTruthy();
  expect(screen.queryByLabelText('CCF 等级的值')).toBeNull();
  expect(screen.queryByText('JCR 分区')).toBeNull();
  const year = screen.getByLabelText('中科院分区年份的值');
  fireEvent.change(year, { target: { value: '2026' } });
  expect(screen.getByRole('button', { name: /一键填写/ }).hasAttribute('disabled')).toBe(true);
  fireEvent.change(year, { target: { value: '2025' } });
  fireEvent.click(screen.getByRole('button', { name: '一键填写（2）' }));
  await waitFor(() => expect(api.refresh).toHaveBeenCalledOnce());
  expect(api.save.mock.calls.map(args => args[4])).toEqual(['["SCI"]', '2025']);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByRole('button', { name: '推荐属性' })).toBeNull();
  expect(api.research).not.toHaveBeenCalled();
});

it('automatically checks a venue once across split readers, restores results and waits for confirmation', async () => {
  api.web.mockResolvedValue({ web_enabled: true });
  const quote = 'Example Conference: CCF A, 2022 edition';
  api.lookup.mockResolvedValue({ journal: false, notices: [], suggestions: [{ name: 'CCF 等级', value: 'A', quote, year: '2022', source: 'https://www.ccf.org.cn/catalog' }] });
  api.settings.mockResolvedValue({ profiles: [local], assistant_profile_id: local.id });
  const paper = <EntryFieldRecommendations root="root" entry={{ ...entry, fields: { '期刊／会议名称': 'Example Conference' } }} refresh={api.refresh} />;
  const split = render(<>{paper}{paper}</>);
  await waitFor(() => expect(api.lookup).toHaveBeenCalledOnce(), { timeout: 3000 });
  split.unmount();
  render(paper);
  fireEvent.click(screen.getByRole('button', { name: '推荐属性' }));
  await screen.findByText(quote);
  expect(screen.queryByRole('button', { name: '联网核查' })).toBeNull();
  expect(api.lookup).toHaveBeenCalledOnce();
  expect(api.research).not.toHaveBeenCalled();
  expect(api.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '一键填写（1）' }));
  await waitFor(() => expect(api.save).toHaveBeenCalledExactlyOnceWith('root', 'id', expect.objectContaining({ name: 'CCF 等级' }), null, 'A'));
});

it('automatically checks a venue extracted from text and never sends private paper content to search', async () => {
  api.web.mockResolvedValue({ web_enabled: true });
  const quote = 'Example Conference: CCF A, 2022 edition';
  api.run.mockResolvedValueOnce({ suggestions: [
    { name: '期刊／会议名称', value: 'Example Conference', quote: 'Example Conference', source_id: 'paper' },
  ] });
  api.lookup.mockResolvedValue({ journal: false, canonical: 'EX', notices: [], suggestions: [{ name: 'CCF 等级', value: 'A', quote, year: '2022', source: 'https://www.ccf.org.cn/catalog' }] });
  await open([local], local.id);
  await screen.findByText(quote, {}, { timeout: 3000 });
  expect(api.lookup.mock.calls[0][0]).toBe('Example Conference');
  expect(screen.getByDisplayValue('EX')).toBeTruthy();
  expect(api.research).not.toHaveBeenCalled();
  expect(JSON.stringify(api.lookup.mock.calls)).not.toMatch(/private|Lovelace|1234/);
  expect(screen.getByRole('button', { name: '一键填写（2）' })).toBeTruthy();
  expect(api.save).not.toHaveBeenCalled();
});

it('checks a stored grade without a model and requires an explicit choice before updating', async () => {
  api.web.mockResolvedValue({ web_enabled: true });
  api.settings.mockResolvedValue({ profiles: [] });
  api.lookup.mockResolvedValue({ journal: false, notices: [], suggestions: [
    { name: 'CCF 等级', value: 'B', year: '2026', quote: 'Latest official ranking', source: 'https://www.ccf.org.cn/' },
  ] });
  render(<EntryFieldRecommendations root="current" entry={{ ...entry, fields: { '期刊／会议名称': 'IJCAI', 'CCF 等级': 'A' } }} refresh={api.refresh} />);
  fireEvent.click(screen.getByRole('button', { name: '推荐属性' }));
  const update = await screen.findByRole('checkbox', {name:/CCF 等级更新为 B/}, {timeout:3000});
  expect(api.run).not.toHaveBeenCalled();
  expect(api.save).not.toHaveBeenCalled();
  expect(screen.getByRole('button', {name:'一键填写（0）'}).hasAttribute('disabled')).toBe(true);
  fireEvent.click(update);
  fireEvent.click(screen.getByRole('button', {name:'一键填写（1）'}));
  await waitFor(() => expect(api.save).toHaveBeenCalledExactlyOnceWith('current','id',expect.objectContaining({name:'CCF 等级'}),'A','B'));
});

it('respects disabled web search and keeps manual controls available', async () => {
  api.web.mockResolvedValue({ web_enabled: false });
  api.run.mockResolvedValue({ suggestions: [] });
  api.settings.mockResolvedValue({ profiles: [local], assistant_profile_id: local.id });
  render(<EntryFieldRecommendations root="offline" entry={{ ...entry, fields: { '期刊／会议名称': 'Example Journal' } }} refresh={api.refresh} />);
  fireEvent.click(screen.getByRole('button', { name: '推荐属性' }));
  await screen.findByText(/网页检索未配置/, {}, { timeout: 2500 });
  expect(api.research).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('SCI'));
  expect(screen.getByRole('button', { name: '一键填写（1）' })).toBeTruthy();
});

it('prefers loopback and requires approval for evidence-backed empty fields', async () => {
  const quote = 'Published in 2025 by Ada Lovelace';
  api.run.mockResolvedValue({ suggestions: [
    { name: '发表年份', value: '2025', quote, source_id: 'paper' },
    { name: '作者', value: 'Ada', quote, source_id: 'paper' },
    { name: 'DOI', value: '10.1234/fake', quote, source_id: 'paper' },
  ] });
  await open();
  await screen.findByText(quote);
  fireEvent.change(screen.getByLabelText('发表年份的值'), { target: { value: '2024' } });
  const call = api.run.mock.calls[0][0];
  expect(call.settings).toEqual(local);
  expect(call.prompt).not.toMatch(/private|作者|出版社/);
  expect(api.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /一键填写（1）/ }));
  await waitFor(() => expect(api.refresh).toHaveBeenCalledOnce());
  expect(api.save).toHaveBeenCalledExactlyOnceWith('root', 'id', expect.objectContaining({ name: '发表年份' }), null, '2024');
});

it('respects a configured simple task model and waits for approval', async () => {
  api.run.mockResolvedValue({ suggestions: [] });
  await open([remote, local], remote.id);
  expect(screen.getByText(/非本机地址.*example.org/)).toBeTruthy();
  await waitFor(() => expect(api.run).toHaveBeenCalledOnce());
  expect(api.save).not.toHaveBeenCalled();
});

it('shows the remote origin before generation and aborts on close', async () => {
  await open([remote], undefined, null);
  expect(screen.getByText(/非本机地址.*example.org/)).toBeTruthy();
  api.run.mockReturnValue(new Promise(() => {}));
  fireEvent.click(screen.getByRole('button', { name: '生成推荐属性' }));
  await waitFor(() => expect(api.run).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole('button', { name: '取消生成' }));
  expect(api.run.mock.calls[0][0].abortSignal.aborted).toBe(true);
  expect(api.save).not.toHaveBeenCalled();
});

it('retains a rejected write for review and never repeats a successful write', async () => {
  const quote = 'Published in 2025 by Ada Lovelace, DOI 10.1234/example';
  const year = { name: '发表年份', value: '2025', quote, source_id: 'paper' };
  api.run.mockResolvedValue({ suggestions: [year, { ...year, name: 'DOI', value: '10.1234/example' }] });
  api.save.mockRejectedValueOnce(new Error('concurrent write'));
  await open([{ ...local, model: 'other' }]);
  fireEvent.click(await screen.findByRole('button', { name: /一键填写（2）/ }));
  expect((await screen.findByRole('alert')).textContent).toContain('发表年份');
  fireEvent.click(screen.getByRole('button', { name: /一键填写（1）/ }));
  await waitFor(() => expect(api.refresh).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.save.mock.calls.map(call => call[2].name)).toEqual(['发表年份', 'DOI', '发表年份']);
});

it('shares automatic extraction across two readers without opening the dialog or writing fields', async () => {
  api.settings.mockResolvedValue({ profiles: [local], assistant_profile_id: local.id });
  api.run.mockResolvedValue({ suggestions: [] });
  const props = { root: 'shared', entry, refresh: api.refresh };
  render(<><EntryFieldRecommendations {...props} /><EntryFieldRecommendations {...props} /></>);
  await waitFor(() => expect(api.settings).toHaveBeenCalled());
  await waitFor(() => expect(api.run).toHaveBeenCalledOnce());
  expect(api.save).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('shares the review, applies both selections and skips confirmed papers after reopening', async () => {
  const onApply = vi.fn();
  const tags = { busy: false, open: false, appliedPaths: [], selectedRecommendedTagPaths: ['topic'],
    recommendedTags: [{ path: 'topic', source: 'new' as const, reason: 'paper', dimension: 'subject', confidence: 1 }],
    onApply, onDismiss: vi.fn(), onToggleTag: vi.fn(), onOpenChange: vi.fn() };
  api.settings.mockResolvedValue({ profiles: [remote], assistant_profile_id: remote.id });
  api.run.mockResolvedValue({ suggestions: [{ name: '发表年份', value: '2025', quote: 'Published in 2025', source_id: 'paper' }] });
  const paper = (hash: string) => <EntryFieldRecommendations root="merged" entry={{ ...entry, pdfContentHash: hash }} refresh={api.refresh} tags={tags} />;
  const ui = render(paper('first'));
  await waitFor(() => expect(api.run).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole('button', { name: '标签与属性' }));
  fireEvent.click(await screen.findByRole('button', { name: '一键填写（2）' }));
  await waitFor(() => expect(api.refresh).toHaveBeenCalledOnce());
  expect(onApply).toHaveBeenCalledOnce();
  ui.unmount();
  // A different reader can still have unprocessed tags even when the fields are confirmed.
  const again = render(paper('first'));
  expect(screen.getByRole('button', { name: '标签与属性' })).toBeTruthy();
  again.rerender(<EntryFieldRecommendations root="merged" entry={{ ...entry, pdfContentHash: 'first' }} refresh={api.refresh} />);
  expect(screen.queryByRole('button')).toBeNull();
  await new Promise(resolve => setTimeout(resolve, 460));
  expect(api.settings).toHaveBeenCalledOnce();
  again.rerender(paper('replacement'));
  expect(screen.getByRole('button', { name: '标签与属性' })).toBeTruthy();
  await waitFor(() => expect(api.run).toHaveBeenCalledTimes(2));
});

it('keeps the overview entry available for manual regeneration after review', async () => {
  api.settings.mockResolvedValue({ profiles: [local], assistant_profile_id: local.id });
  api.run.mockResolvedValue({ suggestions: [{ name: '发表年份', value: '2025', quote: 'Published in 2025', source_id: 'paper' }] });
  const paper = <EntryFieldRecommendations overview root="overview" entry={entry} refresh={api.refresh} />;
  const first = render(paper);
  expect(screen.getByRole('button', { name: '查看推荐' })).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: '核对 1 项建议' }, { timeout: 3000 }));
  fireEvent.click(await screen.findByRole('button', { name: '保留现状，不再推荐' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  first.unmount();
  render(paper);
  fireEvent.click(screen.getByRole('button', { name: '查看推荐' }));
  await screen.findByText(/已确认/);
  fireEvent.click(await screen.findByRole('button', { name: '重新生成属性' }));
  await waitFor(() => expect(api.run).toHaveBeenCalledTimes(2));
  expect(api.save).not.toHaveBeenCalled();
});

it('restores pending fields and records a decision without writing to the paper', async () => {
  api.settings.mockResolvedValue({ profiles: [local], assistant_profile_id: local.id });
  api.run.mockResolvedValue({ suggestions: [{ name: '发表年份', value: '2025', quote: 'Published in 2025', source_id: 'paper' }] });
  const paper = <EntryFieldRecommendations root="pending" entry={entry} refresh={api.refresh} />;
  const first = render(paper);
  await waitFor(() => expect(api.run).toHaveBeenCalledOnce());
  first.unmount();
  const second = render(paper);
  fireEvent.click(screen.getByRole('button', { name: '推荐属性' }));
  await screen.findByText('Published in 2025');
  fireEvent.click(screen.getByRole('button', { name: '保留现状，不再推荐' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: '推荐属性' })).toBeNull());
  second.unmount();
  render(paper);
  expect(screen.queryByRole('button', { name: '推荐属性' })).toBeNull();
  expect(api.run).toHaveBeenCalledOnce();
  expect(api.save).not.toHaveBeenCalled();
});

it('keeps the reader entry on cancel and retires it after a tag-only review', async () => {
  api.settings.mockResolvedValue({ profiles: [local], assistant_profile_id: local.id });
  api.run.mockResolvedValue({ suggestions: [] });
  const onApply = vi.fn().mockResolvedValue(true);
  const tags = { busy: false, open: false, appliedPaths: [], selectedRecommendedTagPaths: ['topic'],
    recommendedTags: [{ path: 'topic', source: 'new' as const, reason: 'paper', dimension: 'subject', confidence: 1 }],
    onApply, onDismiss: vi.fn(), onToggleTag: vi.fn(), onOpenChange: vi.fn(), onGenerate: vi.fn() };
  const props = { root: 'tags-only', entry, refresh: api.refresh };
  const view = render(<EntryFieldRecommendations {...props} tags={tags} />);
  fireEvent.click(screen.getByRole('button', { name: '标签与属性' }));
  await screen.findByText(/暂未找到有原文依据的属性/);
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(tags.onDismiss).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '标签与属性' }));
  fireEvent.click(screen.getByRole('button', { name: '一键填写（1）' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(onApply).toHaveBeenCalledOnce();
  view.rerender(<EntryFieldRecommendations {...props} />);
  expect(screen.queryByRole('button')).toBeNull();
  view.unmount();
  render(<EntryFieldRecommendations {...props} overview tags={{ ...tags, recommendedTags: [], generatedAt: 'saved' }} />);
  fireEvent.click(screen.getByRole('button', { name: '查看推荐' }));
  await screen.findByRole('button', { name: '重新生成属性' });
  fireEvent.click(screen.getByRole('button', { name: '重新生成标签' }));
  expect(tags.onGenerate).toHaveBeenCalledOnce();
  expect(api.run).toHaveBeenCalledOnce();
});

it('keeps fields untouched on tag save failure and retries the same selection', async () => {
  const onApply = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  const tags = { busy: false, open: false, appliedPaths: [], selectedRecommendedTagPaths: ['topic'],
    recommendedTags: [{ path: 'topic', source: 'new' as const, reason: 'paper', dimension: 'subject', confidence: 1 }],
    onApply, onDismiss: vi.fn(), onToggleTag: vi.fn(), onOpenChange: vi.fn() };
  api.settings.mockResolvedValue({ profiles: [local], assistant_profile_id: local.id });
  api.run.mockResolvedValue({ suggestions: [{ name: '发表年份', value: '2025', quote: 'Published in 2025', source_id: 'paper' }] });
  render(<EntryFieldRecommendations root="retry" entry={entry} refresh={api.refresh} tags={tags} />);
  fireEvent.click(screen.getByRole('button', { name: '标签与属性' }));
  const save = await screen.findByRole('button', { name: '一键填写（2）' });
  fireEvent.click(save);
  await screen.findByText('标签保存失败，请稍后重试。');
  expect(api.save).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'topic' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(save);
  await waitFor(() => expect(api.save).toHaveBeenCalledOnce());
  expect(onApply).toHaveBeenCalledTimes(2);
  expect(api.run).toHaveBeenCalledOnce();
});

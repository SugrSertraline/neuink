// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastContext } from '@/shared/hooks/useToast';
import { hasUnsavedEntrySegmentEditors, hasUnsavedSegmentEditors, saveSegmentEditorsBeforeClose } from '@/modules/reader/components/segmentEditorDirtyRegistry';
import { EntryEditPage } from './EntryEditPage';
import { readFieldDefinitions } from '@/shared/ipc/fieldDefinitionsApi';
import { runResearchTool } from '@/shared/ipc/researchApi';
vi.mock('@/shared/ipc/researchApi', async importOriginal => ({ ...(await importOriginal<typeof import('@/shared/ipc/researchApi')>()), runResearchTool: vi.fn() }));
import type { LibraryEntry } from './LibrarySidebar';
vi.mock('@/shared/ipc/fieldDefinitionsApi', () => ({ readFieldDefinitions: vi.fn(async () => []), saveFieldDefinitions: vi.fn() }));

afterEach(cleanup);
const entry: LibraryEntry = { id: 'edit-test', title: '原论文', tags: ['研究'], tagIds: [], fields: { 描述: '原描述', DOI: '10.123/example' },
  contents: [], pdfFileName: 'paper.pdf', status: 'Parsed', progress: 100, createdAt: '', updatedAt: '', parseMessage: null, parseEndpoint: null };
const scope = `entry-overview:${entry.id}`;
const toast = { notify: vi.fn(() => 'toast'), dismiss: vi.fn() };
function page(props: Partial<React.ComponentProps<typeof EntryEditPage>> = {}) {
  return <ToastContext.Provider value={toast}><EntryEditPage entry={entry} tags={[]} workspaceRoot="edit-test-root" scopeKey={scope} onUpdateEntry={vi.fn()} onBack={vi.fn()} {...props} /></ToastContext.Provider>;
}

describe('entry page editing', () => {
  it('edits tag chips and clears ratings while leaving legacy and hidden values intact', async () => {
    vi.mocked(readFieldDefinitions).mockResolvedValueOnce([
      { name: 'CCF 等级', kind: 'select', hidden: false, options: ['A', 'B'] },
      { name: '备注', kind: 'text', hidden: true, options: [] },
    ]);
    const onUpdateEntry = vi.fn();
    const view = render(page({ focusTags: true, onUpdateEntry, entry: { ...entry,
      fields: { 'CCF 等级': 'A', 收录情况: '["SCI","EI"]', 备注: '已隐藏' } } }));
    const input = view.getByLabelText('我的标签');
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: '研究/实验' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(view.getByRole('button', { name: '移除标签 研究/实验' })).toBeTruthy();
    fireEvent.click(view.getByRole('button', { name: '移除标签 研究' }));
    fireEvent.click(await view.findByRole('button', { name: '清空CCF 等级' }));
    expect(view.getByText('SCI、EI')).toBeTruthy();
    expect(view.queryByText('已隐藏')).toBeNull();
    fireEvent.click(view.getByRole('button', { name: '保存修改' }));
    await waitFor(() => expect(onUpdateEntry).toHaveBeenCalledWith(entry.id, {
      title: entry.title, fields: { 收录情况: '["SCI","EI"]', 备注: '已隐藏' }, tagPaths: ['研究/实验'],
    }));
  });

  it('places both lookup actions with the fields and recovers them together after a single retry', async () => {
    vi.mocked(readFieldDefinitions).mockClear().mockRejectedValueOnce(new Error('读取失败'));
    const view = render(page());
    const fields = view.getByRole('region', { name: '条目属性' });
    const lookup = view.getByRole('button', { name: '在线查找属性' }) as HTMLButtonElement;
    const ai = view.getByRole('button', { name: 'AI 补全属性' }) as HTMLButtonElement;
    expect(fields.contains(lookup) && fields.contains(ai)).toBe(true);
    expect(fields.contains(view.getByRole('button', { name: '保存修改' }))).toBe(false);
    const retry = await view.findByRole('button', { name: '重试读取' });
    expect(readFieldDefinitions).toHaveBeenCalledOnce();
    expect(lookup.disabled && ai.disabled).toBe(true);
    fireEvent.click(retry);
    await waitFor(() => expect(lookup.disabled || ai.disabled).toBe(false));
    expect(readFieldDefinitions).toHaveBeenCalledTimes(2);
  });

  it('puts verified lookup results into the draft without overwriting and saves only on request', async () => {
    vi.mocked(readFieldDefinitions).mockResolvedValue([
      { name: 'DOI', kind: 'text', hidden: false, options: [] },
      { name: '发表年份', kind: 'date', date_precision: 'year', hidden: false, options: [] },
    ]);
    vi.mocked(runResearchTool).mockResolvedValue({ papers: [{ id: 'x', title: '原论文', authors: ['作者'], year: '2024', doi: '10.2222/other', url: 'https://doi.org/10.2222/other', provider: 'crossref', abstract_text: '', evidence_level: 'metadata' }] });
    const onUpdateEntry = vi.fn().mockResolvedValue(undefined), view = render(page({ onUpdateEntry }));
    await waitFor(() => expect((view.getByRole('button', { name: '在线查找属性' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(view.getByRole('button', { name: '在线查找属性' }));
    fireEvent.click(view.getByRole('button', { name: '查找' }));
    fireEvent.click(await view.findByRole('button', { name: '填充空白' }));
    expect(onUpdateEntry).not.toHaveBeenCalled();
    await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
    fireEvent.keyDown(view.getByLabelText('标题'), { key: 's', ctrlKey: true });
    await waitFor(() => expect(onUpdateEntry).toHaveBeenCalledWith(entry.id, expect.objectContaining({ fields: expect.objectContaining({ DOI: '10.123/example', 发表年份: '2024' }) })));
    vi.mocked(readFieldDefinitions).mockReset().mockResolvedValue([]); vi.mocked(runResearchTool).mockReset();
  });
  it('copies source information into the local draft without losing other edits or saving early', async () => {
    const onUpdateEntry = vi.fn().mockResolvedValue(undefined);
    const view = render(page({ onUpdateEntry, entry: { ...entry, sourceInfo: { kinds: ['zotero'], zotero_hidden: false,
      zotero_organization: [{ source_id: 'source', collections: [], tags: ['来源标签'] }] } } }));
    fireEvent.change(view.getByLabelText('标题'), { target: { value: '未保存的新标题' } });
    fireEvent.click(view.getByRole('button', { name: '添加标签 来源标签 到我的标签' }));
    fireEvent.click(view.getByRole('button', { name: '确认添加' }));
    await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
    expect(view.getByRole('button', { name: '移除标签 研究' })).toBeTruthy();
    expect(view.getByRole('button', { name: '移除标签 来源标签' })).toBeTruthy();
    expect(view.getByLabelText('我的标签')).toHaveProperty('value', '');
    expect(onUpdateEntry).not.toHaveBeenCalled();
    fireEvent.keyDown(view.getByLabelText('标题'), { key: 's', ctrlKey: true });
    await waitFor(() => expect(onUpdateEntry).toHaveBeenCalledWith(entry.id, expect.objectContaining({ title: '未保存的新标题', tagPaths: ['研究', '来源标签'] })));
  });
  it('edits in a page, saves title/description/tags/properties with Ctrl+S and clears the close guard', async () => {
    const onUpdateEntry = vi.fn().mockResolvedValue(undefined), onBack = vi.fn();
    const view = render(page({ onUpdateEntry, onBack }));
    expect(view.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(view.getByLabelText('标题'));
    fireEvent.change(view.getByLabelText('标题'), { target: { value: ' 新论文 ' } });
    fireEvent.change(view.getByLabelText('描述'), { target: { value: ' 新描述 ' } });
    fireEvent.change(view.getByLabelText('我的标签'), { target: { value: '研究, 软件工程/需求, 研究' } });
    expect(hasUnsavedEntrySegmentEditors(entry.id)).toBe(true);
    fireEvent.keyDown(view.getByLabelText('标题'), { key: 's', ctrlKey: true });
    await waitFor(() => expect(onBack).toHaveBeenCalledOnce());
    expect(onUpdateEntry).toHaveBeenCalledWith(entry.id, { title: '新论文', fields: { description: '新描述', DOI: '10.123/example' }, tagPaths: ['研究', '软件工程/需求'] });
    expect(hasUnsavedSegmentEditors(scope)).toBe(false);
  });

  it('retains unsaved edits on return/cancel, and supports explicit discard', () => {
    const onBack = vi.fn(); const view = render(page({ onBack }));
    fireEvent.change(view.getByLabelText('标题'), { target: { value: '草稿' } });
    fireEvent.click(view.getByRole('button', { name: '返回概览' }));
    expect(view.getByRole('dialog')).toBeTruthy(); expect(onBack).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole('button', { name: '取消' }));
    expect((view.getByLabelText('标题') as HTMLInputElement).value).toBe('草稿');
    fireEvent.click(view.getByRole('button', { name: '返回概览' }));
    fireEvent.click(view.getByRole('button', { name: '放弃未保存修改并继续' }));
    expect(onBack).toHaveBeenCalledOnce(); expect(hasUnsavedSegmentEditors(scope)).toBe(false);
  });

  it('keeps a failed save dirty and allows retry through the workspace close registry', async () => {
    const onUpdateEntry = vi.fn().mockRejectedValueOnce(new Error('磁盘写入失败')).mockResolvedValue(undefined);
    const onBack = vi.fn(); const view = render(page({ onUpdateEntry, onBack }));
    fireEvent.change(view.getByLabelText('标题'), { target: { value: '仍需保存' } });
    fireEvent.click(view.getByRole('button', { name: '保存修改' }));
    await waitFor(() => expect(view.getByRole('alert').textContent).toContain('磁盘写入失败'));
    expect(onBack).not.toHaveBeenCalled(); expect(hasUnsavedSegmentEditors(scope)).toBe(true);
    await act(async () => { expect(await saveSegmentEditorsBeforeClose(scope)).toBe(true); });
    expect(onUpdateEntry).toHaveBeenCalledTimes(2); expect(hasUnsavedSegmentEditors(scope)).toBe(false);
  });

  it('does not overwrite external metadata changes or replace the draft during a parse refresh', async () => {
    const onUpdateEntry = vi.fn(); const view = render(page({ onUpdateEntry }));
    fireEvent.change(view.getByLabelText('标题'), { target: { value: '本地草稿' } });
    view.rerender(page({ onUpdateEntry, entry: { ...entry, status: 'Parsing', progress: 10 } }));
    expect((view.getByLabelText('标题') as HTMLInputElement).value).toBe('本地草稿');
    view.rerender(page({ onUpdateEntry, entry: { ...entry, tags: ['研究', '其他位置新增'] } }));
    fireEvent.click(view.getByRole('button', { name: '保存修改' }));
    expect(view.getByRole('alert').textContent).toContain('已在其他位置更新');
    expect(onUpdateEntry).not.toHaveBeenCalled();
  });

  it('does not let a single entry change the library attribute definitions and preserves legacy fields', async () => {
    const onUpdateEntry = vi.fn().mockResolvedValue(undefined); const view = render(page({ onUpdateEntry }));
    expect(view.queryByRole('button', { name: '添加属性' })).toBeNull();
    expect(view.queryByRole('button', { name: '属性管理' })).toBeNull();
    fireEvent.change(view.getByLabelText('标题'), { target: { value: '新标题' } });
    fireEvent.click(view.getByRole('button', { name: '保存修改' }));
    await waitFor(() => expect(onUpdateEntry).toHaveBeenCalledWith(entry.id, expect.objectContaining({ fields: expect.objectContaining({ DOI: '10.123/example' }) })));
  });

  it('rejects an empty title and unregisters draft safety after unmount', async () => {
    const onUpdateEntry = vi.fn(); const view = render(page({ onUpdateEntry }));
    fireEvent.change(view.getByLabelText('标题'), { target: { value: ' ' } });
    expect((view.getByRole('button', { name: '保存修改' }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { expect(await saveSegmentEditorsBeforeClose(scope)).toBe(false); });
    expect(view.getByRole('alert').textContent).toContain('请输入条目标题'); expect(onUpdateEntry).not.toHaveBeenCalled();
    view.unmount(); expect(hasUnsavedEntrySegmentEditors(entry.id)).toBe(false);
  });
});

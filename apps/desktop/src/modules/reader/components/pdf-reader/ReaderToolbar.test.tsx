/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { cloneElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import type { EntryTranslation } from '@/shared/ipc/workspaceApi';

import { ReaderToolbar } from './ReaderToolbar';
import { fieldReviewKey, saveFieldReview } from '../fieldReviewStore';
import { ReadingModeControls } from '../ReadingModeControls';
import { ReadingSessionContext } from '../../parallel-reading/ReadingSessionContext';
import { ReadingViewSession } from '../navigation/ReadingViewSession';

describe('ReaderToolbar', () => {
  afterEach(() => cleanup());
  function buildPreferences(overrides = {}) {
    return {
      openEntryPdfByDefault: true,
      autoTranslateTextSelection: false,
      closeSegmentOverlayOnBlankClick: true,
      closeSegmentOverlayOnSameSegmentClick: true,
      hoverPreviewEnabled: true,
      pdfSentenceHoverEnabled: true,
      pdfSentenceHoverShowOriginal: true,
      pdfSentenceHoverShowTranslation: true,
      pdfHoverPreviewFontSize: 100,
      pdfHoverPreviewSize: 100,
      hoverPreviewShowAnnotation: true,
      inlineAnnotationHoverEnabled: true,
      paperReferenceHoverEnabled: true,
      hoverPreviewShowNote: true,
      hoverPreviewShowOriginal: true,
      hoverPreviewShowRegion: true,
      hoverPreviewShowTranslation: true,
      segmentNoteOpenGesture: 'single' as const,
      reflowBackgroundColor: '#ffffff',
      reflowComponents: {
        heading: { visible: true, size: 'standard' as const },
        paragraph: { visible: true, size: 'standard' as const },
        list: { visible: true, size: 'standard' as const },
        table: { visible: true, size: 'standard' as const },
        math: { visible: true, size: 'standard' as const },
        code: { visible: true, size: 'standard' as const },
        supportingText: { visible: true, size: 'standard' as const },
        figure: { visible: true, size: 'standard' as const },
        chart: { visible: true, size: 'large' as const },
        diagramVisible: true,
        imageClickToOpen: true,
      },
      reflowFontSize: 16,
      reflowHoverSourceEnabled: true,
      reflowTranslationMode: 'source' as const,
      showRegions: false,
      pageDisplayMode: 'single' as const,
      ...overrides,
    };
  }

  function buildEntry() {
    return {
      id: 'entry-1',
      contents: [] as never[],
      title: '相对论笔记',
      tagIds: [],
      tags: [],
      fields: {},
      createdAt: '',
      updatedAt: '',
      pdfFileName: 'einstein-paper.pdf',
      parseMessage: null,
      parseEndpoint: null,
      status: 'Parsed' as const,
      progress: 100,
    };
  }

  it('shows document actions in wide panes and keeps only the excess in the menu', () => {
    const open = vi.fn(), reveal = vi.fn(), exportPaper = vi.fn();
    const toolbar = (width: number) => <ReaderToolbar viewportWidth={width} entry={buildEntry()} pageCount={12}
      readerPreferences={buildPreferences()} recommendedTags={[]} segmentCount={86} selectedRecommendedTagPaths={[]}
      tagSuggestionBusy={false} tagSuggestionsOpen={false} translation={null} translationBusy={false} zoom={1}
      onApplyRecommendedTags={vi.fn()} onDismissRecommendedTags={vi.fn()} onExportTranslation={vi.fn()}
      onOpenTranslationTask={vi.fn()} onExportPaper={exportPaper} onOpenPdf={open} onRevealPdf={reveal}
      onReaderPreferencesChange={vi.fn()} onRecommendedTagToggle={vi.fn()} onTagSuggestionsOpenChange={vi.fn()}
      onZoomIn={vi.fn()} onZoomReset={vi.fn()} onZoomOut={vi.fn()} />;
    renderWithTooltipProvider(toolbar(1200));
    expect(screen.queryByLabelText('更多 PDF 操作')).toBeNull();
    for (const name of ['导出论文内容', '使用系统打开原 PDF', '在文件夹中显示']) {
      const button = screen.getByRole('button', { name });
      expect(button.textContent).toBe('');
      expect(button.querySelector('svg')).toBeTruthy();
      fireEvent.click(button);
    }
    expect([exportPaper, open, reveal].map(fn => fn.mock.calls.length)).toEqual([1, 1, 1]);
    cleanup();
    renderWithTooltipProvider(toolbar(345));
    expect(screen.getByLabelText('导出论文内容')).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText('更多 PDF 操作'), { key: 'Enter' });
    expect(screen.queryByRole('menuitem', { name: '导出论文内容' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: '在文件夹中显示' })).toBeTruthy();
  });

  it('keeps document actions available after review, both inline and in the overflow menu', () => {
    const entry = buildEntry();
    const key = fieldReviewKey('finished', entry.id);
    saveFieldReview(key, { state: 'confirmed', rows: [] });
    const toolbar = <ReaderToolbar entry={entry} workspaceRoot="finished" onRefreshEntries={vi.fn()} viewportWidth={1200}
      readerPreferences={buildPreferences()} pageCount={2} segmentCount={4} recommendedTags={[]} selectedRecommendedTagPaths={[]}
      tagSuggestionBusy={false} tagSuggestionsOpen={false} translation={null} translationBusy={false} zoom={1}
      onApplyRecommendedTags={vi.fn()} onDismissRecommendedTags={vi.fn()} onExportTranslation={vi.fn()}
      onOpenTranslationTask={vi.fn()} onExportPaper={vi.fn()} onOpenPdf={vi.fn()} onRevealPdf={vi.fn()}
      onReaderPreferencesChange={vi.fn()} onRecommendedTagToggle={vi.fn()} onTagSuggestionsOpenChange={vi.fn()}
      onZoomIn={vi.fn()} onZoomReset={vi.fn()} onZoomOut={vi.fn()} />;
    const view = renderWithTooltipProvider(toolbar);
    expect(screen.queryByRole('button', { name: /推荐属性|标签与属性/ })).toBeNull();
    expect(screen.getByRole('button', { name: '导出论文内容' })).toBeTruthy();
    view.rerender(<TooltipProvider>{cloneElement(toolbar, { viewportWidth: 320, showTagSuggestionsInReader: false })}</TooltipProvider>);
    fireEvent.keyDown(screen.getByLabelText('更多 PDF 操作'), { key: 'Enter' });
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['导出论文内容', '使用系统打开原 PDF', '在文件夹中显示']);
    localStorage.removeItem(key);
  });

  it('cycles only PDF profiles and opens their settings', () => {
    const onChange = vi.fn();
    renderWithTooltipProvider(<ReadingModeControls preferences={buildPreferences()} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '下一项阅读方式' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ pdfMode: 'cards' }));
    fireEvent.click(screen.getByRole('button', { name: '阅读方式' }));
    expect(screen.getByRole('heading', { name: '悬停与预览细节' }).closest('details')).toBeNull();
    expect(screen.getByRole('switch', { name: '启用悬停预览' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '重排阅读' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '专注阅读' }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pdfMode: 'focus', hoverPreviewEnabled: false }));
  });

  it('adjusts preview sizes by one percent in the reader and restores defaults without changing content switches', () => {
    const onChange = vi.fn();
    const ui = renderWithTooltipProvider(<ReadingModeControls preferences={buildPreferences()} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '阅读方式' }));
    fireEvent.change(screen.getByRole('slider', { name: '预览文字大小' }), { target: { value: '113' } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pdfHoverPreviewFontSize: 113, pdfHoverPreviewSize: 100 }));
    ui.rerender(<TooltipProvider><ReadingModeControls preferences={buildPreferences({ pdfHoverPreviewFontSize: 113 })} onChange={onChange} /></TooltipProvider>);
    fireEvent.change(screen.getByRole('slider', { name: '预览卡片大小' }), { target: { value: '97' } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pdfHoverPreviewFontSize: 113, pdfHoverPreviewSize: 97 }));
    fireEvent.click(screen.getByRole('button', { name: '恢复默认大小' }));
    expect(onChange).toHaveBeenLastCalledWith(buildPreferences());
  });

  it('changes inline and segment annotation switches independently', () => {
    const onChange = vi.fn();
    renderWithTooltipProvider(<ReadingModeControls preferences={buildPreferences()} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '阅读方式' }));
    fireEvent.click(screen.getByRole('switch', { name: '行内批注' }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({
      inlineAnnotationHoverEnabled: false, hoverPreviewShowAnnotation: true,
    }));
    onChange.mockClear();
    fireEvent.click(screen.getByRole('switch', { name: '悬停批注' }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({
      inlineAnnotationHoverEnabled: true, hoverPreviewShowAnnotation: false,
    }));
  });
  it('nests separate source and translation modes under their visibility switches', () => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const onChange = vi.fn();
    const ui = renderWithTooltipProvider(<ReadingModeControls preferences={buildPreferences()} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '阅读方式' }));
    expect(screen.queryByRole('switch', { name: '整句悬停' })).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: '解析后原文逐句显示' }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pdfSentenceHoverShowOriginal: false, pdfSentenceHoverShowTranslation: true }));
    ui.rerender(<TooltipProvider><ReadingModeControls preferences={buildPreferences({ pdfMode: 'cards', hoverPreviewEnabled: false, hoverPreviewShowTranslation: false })} onChange={onChange} /></TooltipProvider>);
    fireEvent.click(screen.getByRole('switch', { name: '侧卡逐句译文' }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ hoverPreviewEnabled: false,
      hoverPreviewShowTranslation: true, pdfSentenceHoverShowTranslation: true }));
    ui.rerender(<TooltipProvider><ReadingModeControls preferences={buildPreferences({ pdfMode: 'hover', hoverPreviewEnabled: false })} onChange={onChange} /></TooltipProvider>);
    expect((screen.getByRole('switch', { name: '译文逐句显示' }) as HTMLButtonElement).disabled).toBe(true);
    ui.rerender(<TooltipProvider><ReadingModeControls preferences={buildPreferences({ hoverPreviewShowTranslation: false })} onChange={onChange} /></TooltipProvider>);
    expect((screen.getByRole('switch', { name: '译文逐句显示' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('译文已关闭')).toBeTruthy();
  });
  it('changes reference hover without changing segment or annotation preview', () => {
    const onChange = vi.fn();
    renderWithTooltipProvider(<ReadingModeControls preferences={buildPreferences()} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '阅读方式' }));
    fireEvent.click(screen.getByRole('switch', { name: '文内引用悬停' }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({
      paperReferenceHoverEnabled: false, hoverPreviewEnabled: true, inlineAnnotationHoverEnabled: true,
    }));
  });

  it.each([false, true])('moves recommendations into the document menu and filters applied tags (compact=%s)', compact => {
    const onApply = vi.fn();
    const onDiscard = vi.fn();
    const onToggle = vi.fn();
    const existing = { path: '已有标签', confidence: 0.9, reason: '相关', dimension: '主题', source: 'existing' as const };
    const pending = { ...existing, path: '新标签' };
    const toolbar = <ReaderToolbar entry={{ ...buildEntry(), tags: ['已有标签'] }} pageCount={1} segmentCount={1}
      readerPreferences={buildPreferences()} zoom={1} recommendedTags={[existing, pending]} selectedRecommendedTagPaths={['已有标签', '新标签']}
      tagSuggestionBusy={false} tagSuggestionsOpen translation={null} translationBusy={false}
      onApplyRecommendedTags={onApply} onDismissRecommendedTags={onDiscard} onRecommendedTagToggle={onToggle}
      onTagSuggestionsOpenChange={vi.fn()} onExportTranslation={vi.fn()}
      onOpenTranslationTask={vi.fn()} onReaderPreferencesChange={vi.fn()} onZoomIn={vi.fn()} onZoomReset={vi.fn()} onZoomOut={vi.fn()} />;
    const view = renderWithTooltipProvider(compact ? <ReadingSessionContext.Provider value={{ active: true, onReady: vi.fn() }}>{toolbar}</ReadingSessionContext.Provider> : toolbar);
    expect(screen.queryByRole('button', { name: '推荐标签 1 项' })).toBeNull();
    expect(screen.queryByRole('button', { name: '已有标签' })).toBeNull();
    const option = screen.getByRole('button', { name: '新标签' });
    expect((option as HTMLButtonElement).disabled).toBe(false);
    expect(option.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(option);
    expect(onToggle).toHaveBeenCalledWith(pending);
    expect(screen.getByText('已选 1 项')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '确认添加' }));
    expect(onApply).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: '不接受' }));
    expect(onDiscard).toHaveBeenCalledOnce();
    const reviewed = cloneElement(toolbar, { showTagSuggestionsInReader: false });
    view.rerender(<TooltipProvider>{compact ? <ReadingSessionContext.Provider value={{ active: true, onReady: vi.fn() }}>{reviewed}</ReadingSessionContext.Provider> : reviewed}</TooltipProvider>);
    expect(screen.queryByRole('button', { name: /推荐标签/ })).toBeNull();
    const combined = cloneElement(reviewed, { workspaceRoot: 'reviewed', onRefreshEntries: async () => undefined });
    view.rerender(<TooltipProvider>{combined}</TooltipProvider>);
    expect(screen.queryByRole('button', { name: '标签与属性' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('button', { name: '更多 PDF 操作' }), { key: 'Enter' });
    fireEvent.click(screen.getByRole('menuitem', { name: '推荐属性' }));
    expect(screen.getByRole('dialog', { name: '推荐属性' })).toBeTruthy();
  });

  it('uses a single compact row in parallel reading and keeps navigation, search, zoom and export operable', () => {
    const onCurrentPageChange = vi.fn();
    const onSearchQueryChange = vi.fn();
    const onSearchNext = vi.fn();
    const onZoomIn = vi.fn();
    const onReaderPreferencesChange = vi.fn();
    const onExportPaper = vi.fn();
    const onOpenTranslationTask = vi.fn();
    const { container } = renderWithTooltipProvider(
      <ReadingSessionContext.Provider value={{ active: true, onReady: vi.fn() }}>
        <ReaderToolbar entry={buildEntry()} pageCount={12} currentPage={1} segmentCount={86}
          readerPreferences={buildPreferences()} zoom={1} recommendedTags={[]} selectedRecommendedTagPaths={[]}
          tagSuggestionBusy={false} tagSuggestionsOpen={false} translation={null} translationBusy translationMessage="已完成 8 个片段"
          searchQuery="alpha" searchStatus="ready" searchMatchCount={3} searchActiveMatchNumber={1}
          onApplyRecommendedTags={vi.fn()} onDismissRecommendedTags={vi.fn()} onRecommendedTagToggle={vi.fn()}
          onTagSuggestionsOpenChange={vi.fn()} onExportTranslation={vi.fn()} onExportPaper={onExportPaper}
          onOpenTranslationTask={onOpenTranslationTask}
          onZoomIn={onZoomIn} onZoomReset={vi.fn()} onZoomOut={vi.fn()} onCurrentPageChange={onCurrentPageChange}
          onReaderPreferencesChange={onReaderPreferencesChange} onSearchQueryChange={onSearchQueryChange} onSearchNext={onSearchNext} />
      </ReadingSessionContext.Provider>
    );
    expect(container.querySelector('.entry-content-header')).toBeNull();
    expect(screen.queryByText('PDF 内容')).toBeNull();
    expect(container.querySelector('[data-reader-compact-toolbar]')?.className).toContain('h-9');
    expect(screen.getByRole('status').textContent).toBe('已完成 8 个片段');
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(onCurrentPageChange.mock.calls.map(([page]) => page)).toEqual([2, 3, 4]);
    const input = screen.getByRole('textbox', { name: '当前页码' });
    expect(input.getAttribute('type')).toBe('text');
    fireEvent.change(input, { target: { value: '8' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);
    expect(onCurrentPageChange).toHaveBeenLastCalledWith(8);
    fireEvent.click(screen.getByRole('button', { name: '查找 PDF 文字' }));
    fireEvent.change(screen.getByRole('searchbox', { name: '在当前 PDF 中查找' }), { target: { value: 'beta' } });
    expect(onSearchQueryChange).toHaveBeenCalledWith('beta');
    fireEvent.click(screen.getByRole('button', { name: '下一个匹配' }));
    expect(onSearchNext).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: '查找 PDF 文字' }));
    fireEvent.click(screen.getByRole('button', { name: '放大' }));
    expect(onZoomIn).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: '阅读显示' }));
    fireEvent.click(screen.getByRole('button', { name: '切换为双页' }));
    expect(onReaderPreferencesChange).toHaveBeenCalledWith(expect.objectContaining({ pageDisplayMode: 'dual' }));
    fireEvent.click(screen.getByRole('button', { name: '阅读显示' }));
    const openTools = () => fireEvent.keyDown(screen.getByRole('button', { name: '更多 PDF 操作' }), { key: 'Enter' });
    openTools();
    fireEvent.click(screen.getByRole('menuitem', { name: '导出论文内容' }));
    expect(onExportPaper).toHaveBeenCalledOnce();
    openTools();
    expect(screen.queryByRole('menuitem', { name: '暂停翻译' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: '取消翻译' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: '查看翻译任务' }));
    expect(onOpenTranslationTask).toHaveBeenCalledOnce();
  });

  it.each([false, true])('keeps one task entry for a paused task (compact: %s)', (compact) => {
    const showTask = vi.fn();
    const paused: EntryTranslation = { schema_version: 1, entry_id: 'entry-1', source_language: 'en', target_language: 'zh-CN',
      status: 'paused', segments: [], progress: { total: 2, translated: 1, skipped: 0, failed: 0 }, paper_context: null, model: 'test', error: null, created_at: '', updated_at: '',
      task: { job_id: 'j1', profile_id: 'model', force: true, source_hashes: { s1: 'h1', s2: 'h2' }, remaining_segment_uids: ['s2'], created_at: '' } };
    const content = <ReaderToolbar entry={buildEntry()} pageCount={12} segmentCount={2} readerPreferences={buildPreferences()} zoom={1}
      recommendedTags={[]} selectedRecommendedTagPaths={[]} tagSuggestionBusy={false} tagSuggestionsOpen={false}
      translation={paused} translationBusy={false}
      onApplyRecommendedTags={vi.fn()} onDismissRecommendedTags={vi.fn()} onRecommendedTagToggle={vi.fn()} onTagSuggestionsOpenChange={vi.fn()}
      onExportTranslation={vi.fn()} onOpenTranslationTask={showTask} onReaderPreferencesChange={vi.fn()} onZoomIn={vi.fn()} onZoomReset={vi.fn()} onZoomOut={vi.fn()} />;
    renderWithTooltipProvider(compact ? <ReadingSessionContext.Provider value={{ active: true, onReady: vi.fn() }}>{content}</ReadingSessionContext.Provider> : content);
    if (!compact) {
      fireEvent.click(screen.getByRole('button', { name: '翻译已暂停' }));
      expect(showTask).toHaveBeenCalledOnce();
      expect(screen.queryByRole('button', { name: '继续翻译' })).toBeNull();
      expect(screen.queryByRole('button', { name: '取消翻译' })).toBeNull();
      return;
    }
    fireEvent.keyDown(screen.getByRole('button', { name: '更多 PDF 操作' }), { key: 'Enter' });
    expect(screen.queryByRole('menuitem', { name: '继续翻译' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: '打开翻译任务' }));
    expect(showTask).toHaveBeenCalledOnce();
  });

  it('keeps the content title with compact reader metadata', () => {
    const onOpenTranslationTask = vi.fn();
    const onExportPaper = vi.fn();
    const onZoomIn = vi.fn();
    const onZoomOut = vi.fn();
    renderWithTooltipProvider(
      <ReaderToolbar
        entry={buildEntry()}
        pageCount={12}
        readerPreferences={buildPreferences()}
        recommendedTags={[]}
        segmentCount={86}
        selectedRecommendedTagPaths={[]}
        tagSuggestionBusy={false}
        tagSuggestionsOpen={false}
        translation={null}
        translationBusy={false}
        zoom={1}
        onApplyRecommendedTags={() => {}}
        onDismissRecommendedTags={() => {}}
        onExportTranslation={() => {}}
        onOpenTranslationTask={onOpenTranslationTask}
        onExportPaper={onExportPaper}
        onReaderPreferencesChange={() => {}}
        onRecommendedTagToggle={() => {}}
        onTagSuggestionsOpenChange={() => {}}
        onZoomIn={onZoomIn}
        onZoomReset={vi.fn()} onZoomOut={onZoomOut}
      />
    );

    expect(screen.getByText('PDF 内容')).toBeTruthy();
    expect(screen.getByText('相对论笔记')).toBeTruthy();
    expect(screen.getByTitle('einstein-paper.pdf')).toBeTruthy();
    expect(screen.getByText('86 个区域')).toBeTruthy();
    expect(screen.getByText('/ 12')).toBeTruthy();
    expect(screen.getByText('已解析')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '翻译任务' }));
    fireEvent.click(screen.getByTitle('缩小 1%'));
    fireEvent.click(screen.getByTitle('放大 1%'));
    expect(onOpenTranslationTask).toHaveBeenCalledOnce();
    expect(onZoomOut).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: '导出论文内容' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('button', { name: '更多 PDF 操作' }), { key: 'Enter' });
    fireEvent.click(screen.getByRole('menuitem', { name: '导出论文内容' }));
    expect(onExportPaper).toHaveBeenCalledOnce();
    expect(onZoomIn).toHaveBeenCalledOnce();
  });

  it('toggles page display mode via Columns2 button', () => {
    const onChange = vi.fn();
    renderWithTooltipProvider(
      <ReaderToolbar
        entry={buildEntry()}
        pageCount={12}
        readerPreferences={buildPreferences({ pageDisplayMode: 'single' })}
        recommendedTags={[]}
        segmentCount={86}
        selectedRecommendedTagPaths={[]}
        tagSuggestionBusy={false}
        tagSuggestionsOpen={false}
        translation={null}
        translationBusy={false}
        zoom={1}
        onApplyRecommendedTags={() => {}}
        onDismissRecommendedTags={() => {}}
        onExportTranslation={() => {}}
        onOpenTranslationTask={() => {}}
        onReaderPreferencesChange={onChange}
        onRecommendedTagToggle={() => {}}
        onTagSuggestionsOpenChange={() => {}}
        onZoomIn={() => {}}
        onZoomReset={vi.fn()} onZoomOut={() => {}}
      />
    );

    expect(screen.getByTitle('切换为双页').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTitle('切换为双页'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ pageDisplayMode: 'dual' })
    );
  });

  it('shows dual-to-single tooltip when dual is active', () => {
    renderWithTooltipProvider(
      <ReaderToolbar
        entry={buildEntry()}
        pageCount={12}
        readerPreferences={buildPreferences({ pageDisplayMode: 'dual' })}
        recommendedTags={[]}
        segmentCount={86}
        selectedRecommendedTagPaths={[]}
        tagSuggestionBusy={false}
        tagSuggestionsOpen={false}
        translation={null}
        translationBusy={false}
        zoom={1}
        onApplyRecommendedTags={() => {}}
        onDismissRecommendedTags={() => {}}
        onExportTranslation={() => {}}
        onOpenTranslationTask={() => {}}
        onReaderPreferencesChange={() => {}}
        onRecommendedTagToggle={() => {}}
        onTagSuggestionsOpenChange={() => {}}
        onZoomIn={() => {}}
        onZoomReset={vi.fn()} onZoomOut={() => {}}
      />
    );

    expect(screen.getByTitle('切换为单页')).toBeTruthy();
  });

  it('keeps document actions separate from the translation task', () => {
    const onOpenTranslationTask = vi.fn();
    renderWithTooltipProvider(
      <ReadingViewSession workspaceRoot="test" active surface={{ kind: 'pdf', entryId: 'entry-1' }}><ReaderToolbar
        entry={buildEntry()}
        pageCount={12}
        readerPreferences={buildPreferences()}
        recommendedTags={[]}
        segmentCount={86}
        selectedRecommendedTagPaths={[]}
        tagSuggestionBusy={false}
        tagSuggestionsOpen={false}
        translation={null}
        translationBusy={false}
        zoom={1}
        onApplyRecommendedTags={() => {}}
        onDismissRecommendedTags={() => {}}
        onExportTranslation={() => {}}
        onOpenTranslationTask={onOpenTranslationTask}
        onOpenPdf={vi.fn()}
        onReaderPreferencesChange={() => {}}
        onRecommendedTagToggle={() => {}}
        onTagSuggestionsOpenChange={() => {}}
        onZoomIn={() => {}}
        onZoomReset={vi.fn()} onZoomOut={() => {}}
      /></ReadingViewSession>
    );

    const mode = screen.getByRole('button', { name: '译文' });
    expect(mode.closest('.pdf-reader-display-controls')).toBeTruthy();
    expect(screen.queryByLabelText('阅读视图设置')).toBeNull();
    fireEvent.click(mode);
    expect(mode.getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(screen.getByRole('button', { name: '更多 PDF 操作' }), {
      key: 'Enter'
    });
    expect(screen.queryByRole('menuitem', { name: '打开翻译任务' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: '翻译任务' }));
    expect(onOpenTranslationTask).toHaveBeenCalledOnce();

    fireEvent.keyDown(screen.getByRole('button', { name: '更多 PDF 操作' }), {
      key: 'Enter'
    });
    expect(screen.queryByRole('menuitem', { name: '重新解析 PDF' })).toBeNull();
    expect(screen.queryByRole('button', { name: '重新解析 PDF' })).toBeNull();
  });

  it('supports page navigation, in-document search, and starting an unparsed downloaded PDF', () => {
    const onCurrentPageChange = vi.fn();
    const onSearchNext = vi.fn();
    const onSearchPrevious = vi.fn();
    const onSearchQueryChange = vi.fn();
    const onStartPdfParse = vi.fn();
    renderWithTooltipProvider(
      <ReaderToolbar
        currentPage={5}
        entry={{ ...buildEntry(), progress: 0, status: 'Not started' }}
        pageCount={12}
        readerPreferences={buildPreferences()}
        recommendedTags={[]}
        searchActiveMatchNumber={2}
        searchMatchCount={3}
        searchQuery="alpha"
        searchStatus="ready"
        segmentCount={0}
        selectedRecommendedTagPaths={[]}
        tagSuggestionBusy={false}
        tagSuggestionsOpen={false}
        translation={null}
        translationBusy={false}
        zoom={1}
        onApplyRecommendedTags={() => {}}
        onCurrentPageChange={onCurrentPageChange}
        onDismissRecommendedTags={() => {}}
        onExportTranslation={() => {}}
        onOpenTranslationTask={() => {}}
        onReaderPreferencesChange={() => {}}
        onRecommendedTagToggle={() => {}}
        onSearchNext={onSearchNext}
        onSearchPrevious={onSearchPrevious}
        onSearchQueryChange={onSearchQueryChange}
        onStartPdfParse={onStartPdfParse}
        onTagSuggestionsOpenChange={() => {}}
        onZoomIn={() => {}}
        onZoomReset={vi.fn()} onZoomOut={() => {}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '上一页' }));
    expect(onCurrentPageChange).toHaveBeenCalledWith(4);

    const pageInput = screen.getByRole('textbox', { name: '当前页码' });
    expect(pageInput.getAttribute('type')).toBe('text');
    fireEvent.change(pageInput, { target: { value: '9' } });
    fireEvent.submit(pageInput.closest('form') as HTMLFormElement);
    expect(onCurrentPageChange).toHaveBeenCalledWith(9);

    expect(screen.getByText('2/3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '下一个匹配' }));
    fireEvent.click(screen.getByRole('button', { name: '上一个匹配' }));
    expect(onSearchNext).toHaveBeenCalledOnce();
    expect(onSearchPrevious).toHaveBeenCalledOnce();

    fireEvent.change(screen.getByRole('searchbox', { name: '在当前 PDF 中查找' }), {
      target: { value: 'beta' }
    });
    expect(onSearchQueryChange).toHaveBeenCalledWith('beta');

    fireEvent.click(screen.getByRole('button', { name: '开始解析 PDF' }));
    expect(onStartPdfParse).toHaveBeenCalledOnce();
  });

  it('moves by a complete spread in dual-page mode and keeps page input numeric', () => {
    const onCurrentPageChange = vi.fn();
    renderWithTooltipProvider(
      <ReaderToolbar
        currentPage={2}
        entry={buildEntry()}
        pageCount={12}
        readerPreferences={buildPreferences({ pageDisplayMode: 'dual' })}
        recommendedTags={[]}
        segmentCount={86}
        selectedRecommendedTagPaths={[]}
        tagSuggestionBusy={false}
        tagSuggestionsOpen={false}
        translation={null}
        translationBusy={false}
        zoom={1}
        onApplyRecommendedTags={() => {}}
        onCurrentPageChange={onCurrentPageChange}
        onDismissRecommendedTags={() => {}}
        onExportTranslation={() => {}}
        onOpenTranslationTask={() => {}}
        onReaderPreferencesChange={() => {}}
        onRecommendedTagToggle={() => {}}
        onTagSuggestionsOpenChange={() => {}}
        onZoomIn={() => {}}
        onZoomReset={vi.fn()} onZoomOut={() => {}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(onCurrentPageChange).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(onCurrentPageChange).toHaveBeenLastCalledWith(5);

    const pageInput = screen.getByRole('textbox', { name: '当前页码' });
    expect(pageInput.className).toContain('h-6');
    expect(pageInput.className).toContain('w-9');
    fireEvent.change(pageInput, { target: { value: '8abc' } });
    expect((pageInput as HTMLInputElement).value).toBe('8');
  });

  it('keeps advancing when page visibility updates lag behind repeated clicks', () => {
    const onCurrentPageChange = vi.fn();
    renderWithTooltipProvider(
      <ReaderToolbar
        currentPage={1}
        entry={buildEntry()}
        pageCount={30}
        readerPreferences={buildPreferences()}
        recommendedTags={[]}
        segmentCount={86}
        selectedRecommendedTagPaths={[]}
        tagSuggestionBusy={false}
        tagSuggestionsOpen={false}
        translation={null}
        translationBusy={false}
        zoom={1}
        onApplyRecommendedTags={() => {}}
        onCurrentPageChange={onCurrentPageChange}
        onDismissRecommendedTags={() => {}}
        onExportTranslation={() => {}}
        onOpenTranslationTask={() => {}}
        onReaderPreferencesChange={() => {}}
        onRecommendedTagToggle={() => {}}
        onTagSuggestionsOpenChange={() => {}}
        onZoomIn={() => {}}
        onZoomReset={vi.fn()} onZoomOut={() => {}}
      />
    );

    const nextPage = screen.getByRole('button', { name: '下一页' });
    for (let index = 0; index < 10; index += 1) {
      fireEvent.click(nextPage);
    }

    expect(onCurrentPageChange.mock.calls.map(([page]) => page)).toEqual([
      2, 3, 4, 5, 6, 7, 8, 9, 10, 11
    ]);
  });

  it('keeps the original PDF controls available after parsing fails', () => {
    const onRetryPdfParse = vi.fn();
    renderWithTooltipProvider(
      <ReaderToolbar
        entry={{ ...buildEntry(), progress: 0, status: 'Failed' }}
        pageCount={12}
        readerPreferences={buildPreferences()}
        recommendedTags={[]}
        segmentCount={0}
        selectedRecommendedTagPaths={[]}
        tagSuggestionBusy={false}
        tagSuggestionsOpen={false}
        translation={null}
        translationBusy={false}
        zoom={1}
        onApplyRecommendedTags={() => {}}
        onDismissRecommendedTags={() => {}}
        onExportTranslation={() => {}}
        onOpenTranslationTask={() => {}}
        onReaderPreferencesChange={() => {}}
        onRecommendedTagToggle={() => {}}
        onRetryPdfParse={onRetryPdfParse}
        onTagSuggestionsOpenChange={() => {}}
        onZoomIn={() => {}}
        onZoomReset={vi.fn()} onZoomOut={() => {}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '重试解析 PDF' }));
    expect(onRetryPdfParse).toHaveBeenCalledOnce();
    expect(screen.getByRole('searchbox', { name: '在当前 PDF 中查找' })).toBeTruthy();
  });
});

function renderWithTooltipProvider(element: ReactElement) {
  return render(<TooltipProvider>{element}</TooltipProvider>);
}

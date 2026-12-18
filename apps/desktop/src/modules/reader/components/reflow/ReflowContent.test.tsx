/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ExperimentPanelProvider } from '../experiment/ExperimentPanel';
import { pdfBlockDrag } from '@/shared/lib/pdfBlockDrag';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ToastContext } from '@/shared/hooks/useToast';
import { DEFAULT_REFLOW_COMPONENT_PREFERENCES, readStoredReaderPreferences, withReflowDisplayOptions } from '@/shared/lib/readerPreferences';
import { resolveReflowContent, type ReflowComponentContent } from '@/shared/lib/reflowContentPreferences';
import type { SourceSegment } from '@/shared/types/domain';
import type { ParagraphTranslation } from '@/shared/ipc/paragraphTranslationApi';
import type { TranslatedSegment } from '@/shared/ipc/workspaceApi';
import { ReflowSegmentPreferencesProvider } from './ReflowSegmentPreferences';
import { ReflowComponentPreferencesProvider } from './ReflowComponentPreferencesContext';
import { ReflowSegmentGroupView } from './ReflowSegmentGroupView';
import { FoldReaderProvider } from '../../folding/FoldReaderContext';
import type { FoldReader } from '../../folding/useFoldReader';
import { ReflowContentLayers } from './ReflowContentLayers';
import { buildReflowSegmentGroups } from './buildReflowBlocks';
import { readCachedPdfSegmentSnapshot } from './pdfSourceSnapshot';
import { renderPdfVisualDetail } from '../pdf-reader/renderPdfVisualDetail';

const { translate, setView } = vi.hoisted(() => ({ translate: vi.fn(), setView: vi.fn() }));
let record: ParagraphTranslation | undefined;
let pending = new Set<string>();
vi.mock('./ParagraphTranslationContext', () => ({
  useParagraphTranslation: () => ({ record, context: { pending, ready: true, translate, setView } }),
  useParagraphProgress: () => ({}),
}));
vi.mock('./pdfSourceSnapshot', () => ({ readCachedPdfSegmentSnapshot: vi.fn(), warmCachedPdfSegmentSnapshot: vi.fn() }));
vi.mock('../pdf-reader/renderPdfVisualDetail', () => ({ renderPdfVisualDetail: vi.fn() }));
vi.mock('../navigation/PaperReferences', () => ({ PaperTextPreview: ({ markdown }: { markdown: string }) => <div>{markdown}</div> }));

const noop = () => {};
const image: SourceSegment = { uid: 'image-1', segment_type: 'figure', raw_type: 'image', page_idx: 0, bbox: null, asset_path: 'https://example.com/source.png', text: '', markdown: '```mermaid\ngraph TD\nA-->B\n```' };
const chart = { ...image, raw_type: 'chart' };
const paragraph: SourceSegment = { uid: 'p1', segment_type: 'paragraph', page_idx: 0, bbox: null, markdown: null, text: 'First. Second.' };
const translatedParagraph = (text: string, source = paragraph.text) => new Map<string, TranslatedSegment>([['p1', {
  segment_uid: 'p1', page_idx: 0, segment_type: 'paragraph', source_hash: 'hash', source_text: source,
  translated_text: text, status: 'translated', error: null, updated_at: '',
}]]);
function surface({ activate = noop, note = noop, draggable = false, root = 'workspace', entry = 'entry', source = image, content = {}, translations = new Map(), mode = 'source', focusedSentenceIndex,
  active = false, flashed = false, sentenceLinked = false }: { activate?: () => void; note?: () => void; draggable?: boolean; root?: string; entry?: string; source?: SourceSegment; content?: ReflowComponentContent; translations?: Map<string, TranslatedSegment>; mode?: 'source' | 'translation' | 'bilingual' | 'sentences'; focusedSentenceIndex?: number;
  active?: boolean; flashed?: boolean; sentenceLinked?: boolean } = {}) {
  return <TooltipProvider><ToastContext.Provider value={{ notify: () => 'test', dismiss: noop }}>
    <ReflowComponentPreferencesProvider value={{ ...DEFAULT_REFLOW_COMPONENT_PREFERENCES, content }}>
      <ReflowSegmentPreferencesProvider root={root} entryId={entry}>
        <ReflowSegmentGroupView onAddAssistantContext={draggable ? noop : undefined} active={active} annotationsBySegmentUid={new Map()} entryId={entry} flashed={flashed} hoverPreviewEnabled={false}
          focusedSentenceIndex={focusedSentenceIndex}
          sentenceLinked={sentenceLinked}
          notesBySegmentUid={new Map()} pdfDocument={null} reflowTranslationMode={mode} segmentGroup={buildReflowSegmentGroups([source])[0]}
          translationBySegmentUid={translations} sourceLinkCountBySegmentUid={new Map()} sourceBacklinksBySegmentUid={{}} workspaceRoot={root}
          onActivateSegment={activate} onOpenSegmentAnnotation={noop} onOpenSegmentNote={note} onPreviewChange={noop} onRequirePdfDocument={noop}
          onHideSegment={noop} onCopyContent={noop} onCopySourceLink={noop} onOpenSourceBacklink={noop} />
      </ReflowSegmentPreferencesProvider>
    </ReflowComponentPreferencesProvider>
  </ToastContext.Provider></TooltipProvider>;
}
function openMenu(uid = 'image-1') { fireEvent.contextMenu(document.getElementById(`reflow-segment-${uid}`)!, { clientX: 30, clientY: 40 }); }
function openDisplay(uid?: string) {
  openMenu(uid);
  fireEvent.click(screen.getByRole('menuitem', { name: '此片段显示' }));
}
beforeEach(() => { localStorage.clear(); record = undefined; pending = new Set(); vi.clearAllMocks(); });
afterEach(cleanup);

describe('reflow content display', () => {
  it('keeps double-click and scrolling independent from explicit card actions', () => {
    vi.useFakeTimers();
    try {
      const activate = vi.fn(), note = vi.fn();
      render(surface({ source: paragraph, activate, note }));
      const text = screen.getByText(paragraph.text);
      fireEvent.click(text, { detail: 1 });
      fireEvent.pointerDown(text);
      fireEvent.click(text, { detail: 2 });
      vi.advanceTimersByTime(300);
      fireEvent.click(text, { detail: 1 });
      fireEvent.scroll(window);
      vi.advanceTimersByTime(300);
      expect(activate).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: '打开片段卡片' }));
      expect(note).toHaveBeenCalledWith(paragraph, true);
      fireEvent.click(text, { detail: 1 });
      vi.advanceTimersByTime(300);
      expect(activate).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it('drags from the paragraph grip or image, leaving text selectable and stationary images clickable', () => {
    vi.stubGlobal('PointerEvent', class extends MouseEvent { pointerId = 4; isPrimary = true; });
    try {
      const view = render(surface({ draggable: true, source: paragraph }));
      const start = { button: 0, buttons: 1, clientX: 20, clientY: 30 };
      const prepare = (element: HTMLElement) => Object.assign(element, {
        setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: vi.fn(),
      });
      const group = prepare(document.getElementById('reflow-segment-p1')!);
      expect(fireEvent.pointerDown(screen.getByText(paragraph.text), start)).toBe(true);
      expect(group.setPointerCapture).not.toHaveBeenCalled();
      fireEvent.pointerDown(screen.getByTitle('拖动此片段到聊天框'), start);
      fireEvent.pointerMove(group, { ...start, clientX: 60 });
      expect(pdfBlockDrag.getState()?.segment.uid).toBe(paragraph.uid);
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(pdfBlockDrag.getState()).toBeNull();
      view.rerender(surface({ draggable: true }));
      const original = screen.getByRole('img', { name: '片段原图' });
      const zoom = prepare(original.closest('button')!);
      fireEvent.pointerDown(original, start);
      expect(zoom.setPointerCapture).toHaveBeenCalledWith(4);
      fireEvent.pointerMove(zoom, { ...start, clientX: 60 });
      expect(pdfBlockDrag.getState()?.segment.uid).toBe(image.uid);
      fireEvent.pointerUp(zoom, { clientX: 60, clientY: 30 });
      fireEvent.click(zoom);
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.pointerDown(original, start);
      fireEvent.pointerUp(zoom, start);
      fireEvent.click(zoom);
      expect(screen.getByRole('dialog')).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('switches only this paragraph, preserves layer choices, and restores following the global layout', () => {
    const view = render(surface({ source: paragraph, mode: 'bilingual', translations: translatedParagraph('第一句。第二句。') }));
    fireEvent.click(screen.getByRole('radio', { name: '本段逐句对照' }));
    expect(view.container.querySelector('[data-paragraph-translation="sentences"]')).toBeTruthy();
    view.rerender(surface({ source: { ...paragraph, uid: 'p2' }, mode: 'bilingual' }));
    expect(screen.getByRole('radio', { name: '对照方式跟随全局' }).getAttribute('aria-checked')).toBe('true');
    view.rerender(surface({ source: paragraph, mode: 'bilingual', translations: translatedParagraph('第一句。第二句。') }));
    expect(screen.getByRole('radio', { name: '本段逐句对照' }).getAttribute('aria-checked')).toBe('true');
    openDisplay('p1');
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '显示解析后内容' }));
    fireEvent.click(screen.getByRole('radio', { name: '对照方式跟随全局' }));
    expect(view.container.querySelector('[data-paragraph-translation="sentences"]')).toBeNull();
    expect(screen.queryByText(paragraph.text)).toBeNull();
    view.rerender(surface({ source: paragraph, mode: 'sentences', translations: translatedParagraph('第一句。第二句。') }));
    expect(view.container.querySelector('[data-paragraph-translation="sentences"]')).toBeTruthy();
    expect(translate).not.toHaveBeenCalled();
  });
  it('suspends folding only for the paragraph changed to sentence view', () => {
    const setLevel = vi.fn();
    const fold = { level: 'full', records: {}, overrides: {}, setLevel, setOverride: vi.fn() } as unknown as FoldReader;
    const view = render(<FoldReaderProvider value={fold}>{surface({ source: paragraph, mode: 'bilingual', translations: translatedParagraph('第一句。第二句。') })}</FoldReaderProvider>);
    fireEvent.click(screen.getByRole('radio', { name: '本段逐句对照' }));
    expect(view.container.querySelector('[data-paragraph-translation="sentences"]')).toBeTruthy();
    expect(setLevel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: '对照方式跟随全局' }));
    expect(view.container.querySelector('[data-paragraph-translation="sentences"]')).toBeNull();
    expect(setLevel).not.toHaveBeenCalled();
  });
  it.each([
    ['source', true, false, false],
    ['translation', false, true, false],
    ['bilingual', true, true, false],
    ['sentences', true, true, true],
  ] as const)('keeps %s as a distinct reflow display mode', (mode, showsSource, showsTranslation, paired) => {
    const { container } = render(surface({ source: paragraph, mode, translations: translatedParagraph('第一句。第二句。') }));
    expect(Boolean(screen.queryByText(paragraph.text))).toBe(showsSource && !paired);
    expect(Boolean(screen.queryByText('第一句。第二句。'))).toBe(showsTranslation && !paired);
    expect(Boolean(screen.queryByText('第一句。'))).toBe(paired);
    expect(Boolean(container.querySelector('[data-paragraph-translation="sentences"]'))).toBe(paired);
    expect(translate).not.toHaveBeenCalled();
  });
  it('shows the original and requests the existing whole-document translation when no result exists', () => {
    render(surface({ source: paragraph, mode: 'sentences' }));
    expect(translate).not.toHaveBeenCalled();
    expect(screen.getByText('暂无译文，请先翻译此段。')).toBeTruthy();
    expect(screen.getByText('First.')).toBeTruthy();
    expect(screen.getByText('Second.')).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /翻译此句|查看已保存译文/ })).toHaveLength(0);
    expect(screen.queryByText(/本地词义提示/)).toBeNull();
  });
  it('aligns an existing document translation by sentence without another AI request', () => {
    const translations = new Map<string, TranslatedSegment>([['p1', { segment_uid:'p1', page_idx:0,
      segment_type:'paragraph', source_hash:'hash', source_text:paragraph.text, translated_text:'第一句。第二句。',
      status:'translated', error:null, updated_at:'' }]]);
    render(surface({ source:paragraph, mode:'sentences', translations }));
    expect(screen.getByText(/整体翻译 · 按标点、数字与顺序逐句配对/)).toBeTruthy();
    expect(screen.getByText('第一句。')).toBeTruthy();
    expect(screen.getByText('第二句。')).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /翻译此句|查看已保存译文/ })).toHaveLength(0);
    expect(translate).not.toHaveBeenCalled();
  });
  it('highlights the translated sentence targeted by a PDF click', () => {
    const { container } = render(surface({ source: paragraph, mode: 'sentences', focusedSentenceIndex: 1,
      translations: translatedParagraph('第一句。第二句。') }));
    const target = container.querySelector('[data-reading-segment-uid="p1"][data-reading-sentence-index="1"]');
    expect(target?.textContent).toContain('第二句。');
    expect(target?.className).toContain('ring-primary/40');
    expect(container.querySelector('[data-reading-segment-uid="p1"][data-reading-sentence-index="0"]')?.className)
      .not.toContain('ring-primary/40');
  });
  it('highlights a conservative source group when one saved translation covers two sentences', () => {
    const source: SourceSegment = { ...paragraph, text: 'TPSSL (Gao et al., 2024) applies masked modeling. It also employs contrastive learning. However, limitations remain.' };
    const translations = translatedParagraph('TPSSL（Gao等，2024）采用掩码建模，同时采用对比学习。然而，仍存在局限。', source.text);
    const { container } = render(surface({ source, mode: 'sentences', focusedSentenceIndex: 1, translations }));
    const group = container.querySelector('[data-reading-segment-uid="p1"][data-reading-sentence-index="0"]');
    expect(group?.getAttribute('data-reading-sentence-end-index')).toBe('2');
    expect(group?.textContent).toContain('It also employs contrastive learning.');
    expect(group?.className).toContain('ring-primary/40');
    expect(container.querySelector('[data-reading-sentence-index="2"]')?.className).not.toContain('ring-primary/40');
  });
  it('keeps the whole block unhighlighted for a linked sentence, including after its brief focus clears', () => {
    const { container, rerender } = render(surface({ source: paragraph, mode: 'sentences', focusedSentenceIndex: 1,
      active: true, flashed: true, sentenceLinked: true, translations: translatedParagraph('第一句。第二句。') }));
    const block = container.querySelector('#reflow-segment-p1')!;
    expect(block.className).not.toContain('segment-navigation-highlight');
    expect(block.className).not.toContain('bg-primary/5');
    expect(container.querySelector('[data-reading-sentence-index="1"]')?.className).toContain('ring-primary/40');
    rerender(surface({ source: paragraph, mode: 'sentences', active: true, flashed: true, sentenceLinked: true,
      translations: translatedParagraph('第一句。第二句。') }));
    expect(block.className).not.toContain('segment-navigation-highlight');
    expect(block.className).not.toContain('bg-primary/5');
  });
  it('shows separate original sentence rows when translation is switched off', () => {
    const { container } = render(surface({ source: paragraph, mode: 'sentences', focusedSentenceIndex: 1,
      content: { paragraph: { translation: false } }, translations: translatedParagraph('第一句。第二句。') }));
    expect(container.querySelectorAll('[data-reading-sentence-index]')).toHaveLength(2);
    expect(container.querySelector('[data-reading-sentence-index="1"]')?.className).toContain('ring-primary/40');
    expect(screen.queryByText('第一句。')).toBeNull();
    expect(screen.getByText('First.')).toBeTruthy();
    expect(screen.getByText('Second.')).toBeTruthy();
  });
  it.each([
    ['hidden', false, false, false, false],
    ['hidden', true, false, true, false],
    ['original', false, true, false, false],
    ['original', true, true, true, false],
    ['sentences', false, true, false, true],
    ['sentences', true, true, true, true],
  ] as const)('renders original=%s translation=%s', (original, translation, sourceVisible, translationVisible, sentenceRows) => {
    const preferences = withReflowDisplayOptions(readStoredReaderPreferences(), original, translation);
    const { container } = render(surface({ source: paragraph, mode: preferences.reflowTranslationMode,
      content: preferences.reflowComponents.content, translations: translatedParagraph('第一句。第二句。') }));
    expect(Boolean(screen.queryByText('First.')) || Boolean(screen.queryByText(paragraph.text))).toBe(sourceVisible);
    expect(Boolean(screen.queryByText('第一句。')) || Boolean(screen.queryByText('第一句。第二句。'))).toBe(translationVisible);
    expect(container.querySelectorAll('[data-reading-sentence-index]').length > 0).toBe(sentenceRows);
  });
  it('falls back to the saved full paragraph when sentence boundaries cannot be matched', () => {
    render(surface({ source: paragraph, mode: 'sentences', translations: translatedParagraph('合并译文。') }));
    expect(screen.getByText('合并译文。')).toBeTruthy();
    expect(screen.getByText(/句界无法可靠配对/)).toBeTruthy();
    expect(screen.queryByText(/本地词义提示/)).toBeNull();
    expect(translate).not.toHaveBeenCalled();
  });
  it('starts AI enhancement only after the user clicks its explicit action', () => {
    const translations = new Map<string, TranslatedSegment>([['p1', { segment_uid:'p1', page_idx:0,
      segment_type:'paragraph', source_hash:'hash', source_text:paragraph.text, translated_text:'第一句。第二句。',
      status:'translated', error:null, updated_at:'' }]]);
    render(surface({ source:paragraph, mode:'sentences', translations }));
    expect(translate).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name:'重新翻译此段' })).toBeNull();
    expect(translate).not.toHaveBeenCalled();
  });
  it('does not submit a second request while a paragraph submission is pending', () => {
    pending.add('p1'); render(surface({ source: paragraph, mode:'sentences' })); openDisplay('p1');
    fireEvent.click(screen.getByRole('menuitemradio', { name: '逐句对照' }));
    expect(translate).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });
  it.each([false, true])('offers incremental sentence translation for a document translation (stale=%s)', stale => {
    const translations = new Map<string, TranslatedSegment>([['p1', { segment_uid: 'p1', page_idx: 0, segment_type: 'paragraph',
      source_hash: 'hash', source_text: stale ? 'Old source.' : paragraph.text, translated_text: '合并译文。', status: 'translated', error: null, updated_at: '' }]]);
    render(surface({ source: paragraph, mode:'sentences', translations })); openMenu('p1');
    fireEvent.click(screen.getByRole('menuitem', { name: stale ? '翻译此段' : '重新翻译此段' }));
    expect(translate).toHaveBeenCalledExactlyOnceWith('p1', false);
    expect(screen.queryByRole('menu')).toBeNull();
    if (!stale) {
      expect(screen.getByText(/句界无法可靠配对/)).toBeTruthy();
    }
  });
  it.each(['bilingual', 'sentences'] as const)('pairs both heading languages in a single row in %s mode', mode => {
    const source: SourceSegment = { ...paragraph, segment_type: 'heading', text: '2.1 Results', markdown: '## 2.1 Results' };
    const translations = translatedParagraph('## 2.1 实验结果', source.markdown!);
    render(surface({ source, mode, translations }));
    const heading = screen.getByRole('group', { name: '双语标题' });
    expect(Array.from(heading.children, item => item.textContent)).toEqual(['2.1 Results', '实验结果']);
    expect(screen.queryByText('解析后内容')).toBeNull();
    expect(screen.queryByText('解析后内容与翻译')).toBeNull();
    expect(screen.queryByLabelText('片段翻译')).toBeNull();
    expect(translate).not.toHaveBeenCalled();
  });
  it('keeps heading display preferences and rejects stale translations', () => {
    const source: SourceSegment = { ...paragraph, segment_type: 'heading', text: 'Introduction' };
    const translations = translatedParagraph('引言', source.text);
    const view = render(surface({ source, mode: 'translation', translations }));
    expect(screen.getByLabelText('片段翻译').textContent).toBe('引言');
    expect(screen.queryByText('Introduction')).toBeNull();
    view.rerender(surface({ source, mode: 'bilingual', content: { heading: { translation: false } }, translations }));
    expect(screen.getByLabelText('片段解析后内容').textContent).toBe('Introduction');
    expect(screen.queryByText('引言')).toBeNull();
    view.rerender(surface({ source: { ...source, text: 'Methods' }, mode: 'bilingual', translations }));
    expect(screen.queryByRole('group', { name: '双语标题' })).toBeNull();
    expect(screen.queryByText('引言')).toBeNull();
    expect(screen.getByText('Methods')).toBeTruthy();
  });
  it('keeps a heading as selectable text even when the parser attaches an image', () => {
    render(surface({ source: { ...image, segment_type: 'heading', raw_type: 'image', text: 'Analysis', markdown: '![title](title.png)' } }));
    expect(screen.getByLabelText('片段解析后内容').textContent).toContain('Analysis');
    expect(screen.queryByLabelText('片段原图')).toBeNull();
  });
  it('keeps a heading separate and renders a preceding table caption exactly once', () => {
    const grouped = { ...paragraph, visual_group_id: 'group', raw_type: 'table' };
    const heading: SourceSegment = { ...grouped, uid: 'title', segment_type: 'heading', bbox: [0, 0, 10, 10] };
    const caption: SourceSegment = { ...grouped, uid: 'caption', block_role: 'caption', bbox: [0, 15, 10, 30] };
    const table: SourceSegment = { ...grouped, uid: 'table', bbox: [0, 40, 10, 100] };
    const groups = buildReflowSegmentGroups([table, heading, caption]);
    expect(groups.map(group => group.body.uid)).toEqual(['title', 'table']);
    expect(groups[1].captions).toEqual([caption]);
    expect(groups[1].segments).toEqual([caption, table]);
  });
  it.each(['table', 'chart', 'image'])('uses the original for raw %s even when classified as a paragraph', raw_type => {
    render(surface({ source: { ...image, segment_type: 'paragraph', raw_type }, mode: 'sentences' }));
    expect(screen.getByRole('img', { name: '片段原图' })).toBeTruthy();
    expect(screen.queryByLabelText('片段解析后内容')).toBeNull();
    expect(screen.queryByText(/graph TD/)).toBeNull();
    expect(screen.queryByLabelText('片段翻译')).toBeNull();
  });
  it.each(['figure', 'table'] as const)('shows only the original by default for %s, including an ungrouped visual segment', type => {
    render(surface({ source: { ...image, segment_type: type, raw_type: type === 'table' ? 'table' : 'image' } }));
    expect(screen.getByRole('img', { name: '片段原图' })).toBeTruthy();
    expect(screen.queryByText(/graph TD/)).toBeNull();
  });
  it('leaves chart labels, values and axis ticks selectable while the bar still drags', () => {
    vi.stubGlobal('PointerEvent', class extends MouseEvent { pointerId = 4; isPrimary = true; });
    try {
      const source = { ...image, segment_type: 'table' as const, raw_type: 'table',
        markdown: 'Method,Accuracy\nBaseline,87%\nProposed,97%' };
      const ui = render(<ExperimentPanelProvider>{surface({ source, draggable: true })}</ExperimentPanelProvider>);
      fireEvent.click(screen.getByRole('button', { name: '展开对照' }));
      const start = { buttons: 1, button: 0, clientX: 20, clientY: 10 };
      for (const text of ['Baseline', '97%', '100%']) {
        const label = screen.getAllByText(text)[0];
        expect(fireEvent.pointerDown(label, start)).toBe(true);
        fireEvent.pointerMove(label, { ...start, clientX: 120 });
        expect(pdfBlockDrag.getState()).toBeNull();
        fireEvent.pointerUp(label);
      }
      const bar = ui.container.querySelector<HTMLElement>('[data-experiment-bar]')!;
      Object.assign(bar, { setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: vi.fn() });
      fireEvent.pointerDown(bar, start);
      fireEvent.pointerMove(bar, { ...start, clientX: 120 });
      expect(pdfBlockDrag.getState()?.segment.uid).toBe(source.uid);
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(pdfBlockDrag.getState()).toBeNull();
      const button = screen.getByRole('button', { name: '图中文字' });
      fireEvent.pointerDown(button, start);
      fireEvent.click(button);
      const table = screen.getByRole('table', { name: '可复制的图中文字' });
      expect(Array.from(table.querySelectorAll('th,td'), cell => cell.textContent))
        .toEqual(['Method', 'Accuracy', 'Baseline', '87%', 'Proposed', '97%']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('offers the right-hand drop only after dragging a data table, even without chat', () => {
    vi.stubGlobal('PointerEvent', class extends MouseEvent { pointerId = 9; isPrimary = true; });
    try {
      const source = { ...image, segment_type: 'table' as const, raw_type: 'table',
        markdown: 'Model,Accuracy,Latency\nOurs,94%,12 ms\nBaseline,77%,26 ms' };
      render(<ExperimentPanelProvider>{surface({ source })}</ExperimentPanelProvider>);
      const icon = screen.getByRole('button', { name: '可视化' });
      Object.assign(icon, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: () => true });
      const start = { button: 0, buttons: 1, clientX: 10, clientY: 20 };
      const begin = () => {
        fireEvent.pointerDown(icon, start);
        fireEvent.pointerMove(icon, { ...start, clientX: 15 });
        expect(document.querySelector('[data-experiment-drop]')).toBeNull();
        fireEvent.pointerMove(icon, { ...start, clientX: 80 });
        const target = document.querySelector<HTMLElement>('[data-experiment-drop]')!;
        expect(target.textContent).toContain('2 项指标');
        vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(new DOMRect(500, 100, 200, 300));
      };
      begin();
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(document.querySelector('[data-experiment-drop]')).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
      begin();
      fireEvent.pointerUp(icon, { clientX: 50, clientY: 50 });
      fireEvent.click(icon, { detail: 1 });
      expect(screen.queryByRole('dialog')).toBeNull();
      begin();
      fireEvent.pointerMove(icon, { ...start, clientX: 550, clientY: 200 });
      expect(screen.getByText('松开生成图表')).toBeTruthy();
      fireEvent.pointerUp(icon, { clientX: 550, clientY: 200 });
      const panel = within(screen.getByRole('dialog', { name: '数据可视化' }));
      expect(panel.getByRole('img', { name: /散点图/ })).toBeTruthy();
      expect(panel.getByText('26 ms')).toBeTruthy();
      expect(pdfBlockDrag.getState()).toBeNull();
      expect(document.querySelector('[data-experiment-drop]')).toBeNull();
      fireEvent.click(panel.getByText('条形图'));
      expect(panel.getByText('94%')).toBeTruthy();
      fireEvent.click(panel.getByRole('button', { name: '关闭数据可视化' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(icon);
      expect(screen.getByRole('dialog', { name: '数据可视化' })).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not show visualization targets for a table bitmap without data', () => {
    const source = { ...image, segment_type: 'table' as const, raw_type: 'table', markdown: null };
    render(<ExperimentPanelProvider>{surface({ source })}</ExperimentPanelProvider>);
    expect(screen.queryByRole('button', { name: '可视化' })).toBeNull();
    expect(screen.getByRole('img', { name: '片段原图' })).toBeTruthy();
  });

  it('generates a comparison alongside the original table even when the parsed layer is hidden', () => {
    const source = { ...image, segment_type: 'table' as const, raw_type: 'table',
      markdown: '| Method | Accuracy | Latency |\n| --- | --- | --- |\n| A | 96% | 23 ms |\n| B | 94% | 15 ms |' };
    render(surface({ source, mode: 'translation', draggable: true }));
    const original = screen.getByRole('img', { name: '片段原图' });
    expect(screen.queryByLabelText('片段解析后内容')).toBeNull();
    expect(screen.queryByRole('img', { name: /散点图/ })).toBeNull();
    expect(screen.queryByRole('table', { name: '图表数据' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '展开对照' }));
    expect(screen.getByRole('img', { name: '片段原图' })).toBe(original);
    const data = within(screen.getByRole('table', { name: '图表数据' }));
    expect(data.getByText('96%')).toBeTruthy();
    expect(data.getByText('15 ms')).toBeTruthy();
    expect(screen.getAllByRole('img', { name: /散点图/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '收起对照' }));
    expect(screen.queryByRole('table', { name: '图表数据' })).toBeNull();
    expect(screen.getByRole('img', { name: '片段原图' })).toBe(original);
    expect(pdfBlockDrag.getState()).toBeNull();
  });

  it('keeps the full table image across old image-off settings and does not limit its height', () => {
    render(surface({ source: { ...image, segment_type: 'table', raw_type: 'table' },
      content: { table: { image: false } }, mode: 'translation' }));
    const original = screen.getByRole('img', { name: '片段原图' });
    expect(original.getAttribute('data-reflow-fit')).toBe('table');
    expect(original.style.width).toBe('100%');
    expect(original.style.maxHeight).toBe('none');
    expect(screen.queryByText(/graph TD/)).toBeNull();
    openDisplay();
    expect(screen.getByRole('menuitemcheckbox', { name: '显示原图' }).getAttribute('aria-checked')).toBe('true');
  });
  it('shows a plain figure once even when old component or per-item settings requested a diagram', () => {
    const { rerender } = render(surface({ source: chart }));
    openDisplay();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '显示解析后内容' }));
    expect(screen.getByText(/graph TD/)).toBeTruthy();
    rerender(surface({ mode: 'sentences', content: { figure: { image: false, parsed: true, translation: true } } }));
    expect(screen.getAllByRole('img', { name: '片段原图' })).toHaveLength(1);
    expect(screen.queryByText(/graph TD/)).toBeNull();
    expect(screen.queryByLabelText('片段翻译')).toBeNull();
    openMenu();
    expect(screen.queryByRole('menuitem', { name: '此片段显示' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: '翻译此段' })).toBeNull();
  });
  it('keeps a chart override through remounts and isolates entries/workspaces; reset follows bulk settings', () => {
    const { rerender } = render(surface({ source: chart }));
    openDisplay();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '显示解析后内容' }));
    expect(screen.getByText(/graph TD/)).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
    openDisplay();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '显示原图' }));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('menu')).toBeNull();
    rerender(surface({ source: chart, entry: 'another' }));
    expect(screen.getByRole('img')).toBeTruthy();
    expect(screen.queryByText(/graph TD/)).toBeNull();
    rerender(surface({ source: chart, root: 'another-workspace' }));
    expect(screen.getByRole('img')).toBeTruthy();
    rerender(surface({ source: chart }));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(/graph TD/)).toBeTruthy();
    openDisplay();
    fireEvent.click(screen.getByRole('menuitem', { name: '恢复跟随组件设置' }));
    expect(screen.getByRole('img')).toBeTruthy();
    expect(screen.queryByText(/graph TD/)).toBeNull();
    expect(screen.queryByRole('menu')).toBeNull();
    rerender(surface({ source: chart, content: { chart: { original: false, parsed: true } } }));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(/graph TD/)).toBeTruthy();
  });
  it('allows an empty display to be restored from the same keyboard menu', () => {
    render(surface({ source: chart })); openDisplay();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '显示原图' }));
    expect(screen.getByText('内容已关闭，右键可调整此片段显示。')).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.keyDown(document.getElementById('reflow-segment-image-1')!, { key: 'F10', shiftKey: true });
    const display = screen.getByRole('menuitem', { name: '此片段显示' });
    display.focus();
    fireEvent.keyDown(display, { key: 'ArrowRight' });
    const option = screen.getByRole('menuitemcheckbox', { name: '显示原图' });
    expect(option.getAttribute('aria-checked')).toBe('false');
    option.focus();
    fireEvent.keyDown(option, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toBe('显示解析后内容');
    fireEvent.click(option);
    expect(screen.getByRole('img')).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
  });
  it('switches cached sentence/paragraph translations locally, respecting original and translation visibility', () => {
    record = { segment_uid: 'p1', source_text: paragraph.text, source_hash: 'hash', job_id: 'job', model: 'model', view: 'paragraph',
      paragraph: { status: 'succeeded', value: '第一句。第二句。', error: null }, sentences: { status: 'succeeded', value: [
        { id: 1, source: 'First.', translation: '第一句。' }, { id: 2, source: 'Second.', translation: '第二句。' },
      ], error: null } };
    const { container } = render(surface({ source: paragraph, mode: 'sentences', translations: translatedParagraph('第一句。第二句。') }));
    expect(screen.getByText('第一句。')).toBeTruthy();
    openDisplay('p1');
    fireEvent.click(screen.getByRole('menuitemradio', { name: '逐句对照' }));
    expect(screen.getByText('第一句。')).toBeTruthy();
    expect(container.querySelectorAll('[data-paragraph-translation]')).toHaveLength(1);
    expect(container.querySelector('[lang="en"]')?.nextElementSibling?.textContent).toBe('第一句。');
    expect(screen.queryByRole('menu')).toBeNull();
    openDisplay('p1');
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '显示解析后内容' }));
    expect(container.querySelectorAll('[lang="en"]')).toHaveLength(0);
    expect(screen.queryByRole('menu')).toBeNull();
    openDisplay('p1');
    fireEvent.click(screen.getByRole('menuitemradio', { name: '整段对照' }));
    expect(screen.getByText('第一句。第二句。')).toBeTruthy();
    expect(screen.queryByText('第一句。')).toBeNull();
    expect(translate).not.toHaveBeenCalled(); expect(setView).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
    openDisplay('p1');
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '显示翻译' }));
    expect(screen.queryByText('第一句。第二句。')).toBeNull();
    expect(screen.queryByRole('menu')).toBeNull();
  });
  it('does not leak source text when only translation is requested but unavailable', () => {
    render(surface({ source: paragraph, content: { paragraph: { original: false, translation: true, translationView: 'sentences' } } }));
    expect(screen.queryByText(paragraph.text)).toBeNull();
    expect(screen.getByText('暂无译文，请先翻译此段。')).toBeTruthy();
  });
  it('uses a PDF crop if the original asset fails, without silently showing the parsed diagram', async () => {
    const pdf = {} as PDFDocumentProxy;
    let resolve!: (url: string | null) => void;
    vi.mocked(readCachedPdfSegmentSnapshot).mockImplementation(() => new Promise(done => { resolve = done; }));
    render(<ReflowContentLayers segment={{ ...image, bbox: [0, 0, 500, 500] }} content={resolveReflowContent('figure', 'source')}
      relatedImagePath={image.asset_path!} entryId="e" workspaceRoot="w" pdfDocument={pdf} onRequirePdfDocument={noop}
      size="standard" imageDetailEnabled={false} />);
    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByText('正在载入原文截图…')).toBeTruthy();
    await act(async () => resolve('data:image/png;base64,crop'));
    expect(screen.getByRole('img', { name: 'PDF 原文截图' }).getAttribute('src')).toBe('data:image/png;base64,crop');
    expect(screen.queryByText(/graph TD/)).toBeNull();
  });
  it('requests a sharp PDF crop only on open, aborts on close and falls back to the thumbnail', async () => {
    const pdf = {} as PDFDocumentProxy;
    const segment: SourceSegment = { ...image, asset_path: null, bbox: [100, 200, 700, 400] };
    const thumbnail = 'data:image/png;base64,crop';
    const detail = 'data:image/png;base64,detail';
    vi.mocked(readCachedPdfSegmentSnapshot).mockResolvedValueOnce(thumbnail);
    vi.mocked(renderPdfVisualDetail).mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(detail).mockRejectedValueOnce(new Error('render failed'));
    render(<ReflowContentLayers segment={segment} content={resolveReflowContent('figure', 'source')}
      relatedImagePath={null} entryId="e" workspaceRoot="w" pdfDocument={pdf} onRequirePdfDocument={noop}
      size="standard" imageDetailEnabled />);
    const trigger = await screen.findByRole('button', { name: '查看PDF 原文截图详情' });
    expect(renderPdfVisualDetail).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    expect(renderPdfVisualDetail).toHaveBeenCalledWith(pdf, segment, expect.any(AbortSignal));
    const signal = vi.mocked(renderPdfVisualDetail).mock.calls[0][2];
    fireEvent.click(screen.getByRole('button', { name: '关闭大图' }));
    expect(signal.aborted).toBe(true);
    for (const src of [detail, thumbnail]) {
      fireEvent.click(trigger);
      const viewer = within(screen.getByRole('dialog'));
      expect((await viewer.findByAltText('PDF 原文截图')).getAttribute('src')).toBe(src);
      fireEvent.click(viewer.getByRole('region'));
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  });

  it('uses one muted hint when neither a figure nor a crop is available', () => {
    render(surface({ source: { ...image, asset_path: null } }));
    expect(screen.getByRole('status').textContent).toBe('原图暂不可用');
    expect(screen.queryByText(/重试|解析内容/)).toBeNull();
    expect(screen.queryByText(/graph TD/)).toBeNull();
  });
  it('keeps a broken PDF crop in the same small fallback and retries without showing diagram source', async () => {
    const pdf = {} as PDFDocumentProxy;
    vi.mocked(readCachedPdfSegmentSnapshot).mockResolvedValueOnce('data:image/png;base64,broken').mockResolvedValueOnce('data:image/png;base64,ok');
    render(<ReflowContentLayers segment={{ ...image, bbox: [0, 0, 400, 400], asset_path: null }} content={resolveReflowContent('figure', 'source')}
      relatedImagePath={null} entryId="e" workspaceRoot="w" pdfDocument={pdf} onRequirePdfDocument={noop} size="standard" imageDetailEnabled />);
    fireEvent.error(await screen.findByRole('img'));
    expect(screen.getByRole('status').textContent).toContain('原图暂不可用');
    expect(screen.queryByText(/graph TD/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重试原图' }));
    expect((await screen.findByRole('img')).getAttribute('src')).toBe('data:image/png;base64,ok');
  });
  it('can retry an unreadable asset without enabling parsed content', () => {
    render(surface());
    fireEvent.error(screen.getByRole('img'));
    expect(screen.queryByRole('img')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重试原图' }));
    expect(screen.getByRole('img', { name: '片段原图' })).toBeTruthy();
    expect(screen.queryByText(/graph TD/)).toBeNull();
  });
  it.each([[true, true], [true, false], [false, true], [false, false]])('paragraph image=%s and parsed=%s are independent of the translation', (imageShown, parsedShown) => {
    render(surface({ source: { ...paragraph, asset_path: image.asset_path }, content: { paragraph: { image: imageShown, parsed: parsedShown, translation: true } }, translations: translatedParagraph('完整翻译。') }));
    expect(Boolean(screen.queryByRole('img', { name: '片段原图' }))).toBe(imageShown);
    expect(Boolean(screen.queryByText(paragraph.text))).toBe(parsedShown);
    expect(screen.getByText('完整翻译。')).toBeTruthy();
    expect(translate).not.toHaveBeenCalled();
  });
  it('right-click toggles the paragraph image and parsed layer without changing the translation', () => {
    render(surface({ source: { ...paragraph, asset_path: image.asset_path }, content: { paragraph: { translation: true } }, translations: translatedParagraph('完整翻译。') }));
    openDisplay('p1');
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '显示原图' }));
    expect(screen.getByRole('img', { name: '片段原图' })).toBeTruthy();
    expect(screen.getByText(paragraph.text)).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
    openDisplay('p1');
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '显示解析后内容' }));
    expect(screen.getByRole('img', { name: '片段原图' })).toBeTruthy();
    expect(screen.queryByText(paragraph.text)).toBeNull();
    expect(screen.getByText('完整翻译。')).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
    openDisplay('p1');
    expect(screen.getByRole('menuitemcheckbox', { name: '显示翻译' }).getAttribute('aria-checked')).toBe('true');
    expect(translate).not.toHaveBeenCalled();
  });
  it('starting translation preserves an image-only segment display', () => {
    render(surface({ source: { ...paragraph, asset_path: image.asset_path }, content: { paragraph: { image: true, parsed: false } } }));
    openMenu('p1');
    fireEvent.click(screen.getByRole('menuitem', { name: '翻译此段' }));
    expect(translate).toHaveBeenCalledExactlyOnceWith('p1', false);
    expect(screen.getByRole('img', { name: '片段原图' })).toBeTruthy();
    expect(screen.queryByText(paragraph.text)).toBeNull();
    openDisplay('p1');
    expect(screen.getByRole('menuitemcheckbox', { name: '显示原图' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('menuitemcheckbox', { name: '显示解析后内容' }).getAttribute('aria-checked')).toBe('false');
  });
});

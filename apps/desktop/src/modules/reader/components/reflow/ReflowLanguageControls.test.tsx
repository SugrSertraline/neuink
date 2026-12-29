// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { persistReaderPreferences, readStoredReaderPreferences, withReflowDisplayOptions } from '@/shared/lib/readerPreferences';
import { ReflowLanguageControls } from './ReflowLanguageControls';

beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }); HTMLElement.prototype.scrollIntoView = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each([
  ['仅原文', 'original', false], ['仅译文', 'hidden', true], ['双语整段', 'original', true],
  ['逐句对照', 'sentences', true], ['原文逐句', 'sentences', false],
] as const)('selects %s in one change and recovers from hidden content', (label, original, translation) => {
  const onChange = vi.fn();
  const view = render(<TooltipProvider><ReflowLanguageControls original="hidden" translation={false} onChange={onChange} /></TooltipProvider>);
  const trigger = screen.getByRole('button', { name: '正文对照' });
  expect(trigger.textContent).toBe('正文已隐藏');
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: label }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(original, translation);
  view.rerender(<TooltipProvider><ReflowLanguageControls original={original} translation={translation} onChange={onChange} /></TooltipProvider>);
  expect(trigger.textContent).toBe(label);
});

it('restores a named bilingual layout and keeps one language visible', () => {
  const update = vi.fn();
  const change = vi.fn();
  const prefs = { ...readStoredReaderPreferences(), reflowFontSize: 18 };
  const view = render(<ReflowLanguageControls preferences={prefs} original="original" translation={false}
    onChange={change} onPreferencesChange={update} />);
  fireEvent.click(screen.getByRole('button', { name: '正文对照' }));
  fireEvent.click(screen.getByRole('switch', { name: '显示原文' }));
  expect(change).toHaveBeenCalledWith('hidden', true);
  view.rerender(<ReflowLanguageControls preferences={prefs} original="sentences" translation
    onChange={change} onPreferencesChange={update} />);
  expect(screen.queryByLabelText('新方案名称')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '新建方案' }));
  fireEvent.change(screen.getByLabelText('新方案名称'), { target: { value: '仅译文' } });
  expect(screen.getByRole('button', { name: '创建并使用' }).hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '仅原文' }));
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(update).not.toHaveBeenCalled();
  expect(change).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '新建方案' }));
  fireEvent.change(screen.getByLabelText('新方案名称'), { target: { value: '精读' } });
  fireEvent.click(screen.getByRole('checkbox', { name: '表格显示解析后内容' }));
  expect(update).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '创建并使用' }));
  persistReaderPreferences(update.mock.calls[0][0]);
  const loaded = withReflowDisplayOptions(readStoredReaderPreferences(), 'original', false);
  view.rerender(<ReflowLanguageControls preferences={{ ...loaded, reflowFontSize: 16 }} original="original"
    translation={false} onChange={change} onPreferencesChange={update} />);
  fireEvent.click(screen.getByRole('button', { name: '精读' }));
  expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ reflowLayoutName: '精读',
    reflowTranslationMode: 'sentences', reflowFontSize: 18,
    reflowComponents: expect.objectContaining({ content: expect.objectContaining({ table: { parsed: true } }) }) }));
  localStorage.removeItem('neuink.reader.preferences');
});

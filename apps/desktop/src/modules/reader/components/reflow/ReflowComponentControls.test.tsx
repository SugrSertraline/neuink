/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { readStoredReaderPreferences, persistReaderPreferences, reflowTextSizeScale } from '@/shared/lib/readerPreferences';

import { ReflowComponentControls, ReflowComponentMenu } from './ReflowComponentControls';

function selectType(name: string) {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  fireEvent.click(screen.getByRole('button', { name: '内容类型' }));
  fireEvent.click(screen.getByRole('button', { name }));
}

describe('ReflowComponentControls', () => {
  it('restores the full nine-type configuration and keeps component changes separate from PDF preferences', () => {
    const prefs = readStoredReaderPreferences();
    const onChange = vi.fn();
    const view = render(<ReflowComponentMenu preferences={prefs} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '重排组件设置' }));
    const panel = screen.getByRole('dialog', { name: '阅读组件设置' });
    expect(panel.querySelector('details,summary')).toBeNull();
    expect(screen.getAllByRole('slider')).toHaveLength(9);
    expect(screen.getByRole('switch', { name: '显示图片' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: '图片内容显示' })).toBeNull();
    for (const type of ['标题', '表格', '解析图表']) {
      expect(screen.getByRole('checkbox', { name: type + '显示原图' }).getAttribute('aria-checked')).toBe(String(type !== '标题'));
      expect(screen.getByRole('checkbox', { name: type + '显示解析后内容' }).getAttribute('aria-checked')).toBe(String(type === '标题'));
    }
    fireEvent.click(screen.getByRole('checkbox', { name: '表格显示解析后内容' }));
    const next = onChange.mock.calls[0][0];
    expect(next.reflowComponents.content.table).toEqual({ parsed: true });
    view.rerender(<ReflowComponentMenu preferences={next} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '恢复全部类型默认设置' }));
    expect(onChange).toHaveBeenLastCalledWith(prefs);
  });

  it('stores continuous text and image sizes without snapping to the old presets', () => {
    const preferences = readStoredReaderPreferences();
    const onChange = vi.fn();
    const view = render(<ReflowComponentControls preferences={preferences} onChange={onChange} />);
    fireEvent.change(screen.getByRole('slider', { name: '正文文字大小' }), { target: { value: '113' } });
    const next = onChange.mock.calls[0][0];
    expect(next.reflowComponents.paragraph.size).toBe(1.13);
    expect(reflowTextSizeScale(next.reflowComponents.paragraph.size)).toBe(1.13);
    view.rerender(<ReflowComponentControls preferences={next} onChange={onChange} />);
    selectType('图片');
    fireEvent.change(screen.getByRole('slider', { name: '图片展示大小' }), { target: { value: '147' } });
    persistReaderPreferences(onChange.mock.calls[1][0]);
    expect(readStoredReaderPreferences().reflowComponents.figure.size).toBe(1.47);
    expect(readStoredReaderPreferences().reflowComponents.paragraph.size).toBe(1.13);
    view.rerender(<ReflowComponentControls preferences={onChange.mock.calls[1][0]} onChange={onChange} />);
    selectType('正文');
    fireEvent.click(screen.getByRole('button', { name: '正文文字大小恢复100%' }));
    expect(onChange.mock.calls[2][0].reflowComponents.paragraph.size).toBe(1);
    expect(onChange.mock.calls[2][0].reflowComponents.figure.size).toBe(1.47);
    persistReaderPreferences(preferences);
  });

  afterEach(() => cleanup());

  it('keeps the global sentence layout in the toolbar only', () => {
    render(<ReflowComponentControls preferences={readStoredReaderPreferences()} onChange={vi.fn()} />);
    expect(screen.queryByRole('switch', { name: '正文逐句对照' })).toBeNull();
    expect(screen.getByRole('switch', { name: '显示正文' })).toBeTruthy();
  });

  it('updates one component without replacing the other component settings', () => {
    const preferences = readStoredReaderPreferences();
    const onChange = vi.fn();
    render(<ReflowComponentControls preferences={preferences} onChange={onChange} />);

    selectType('解析图表');
    fireEvent.click(screen.getByRole('switch', { name: '显示解析图表' }));

    expect(onChange).toHaveBeenCalledWith({
      ...preferences,
      reflowComponents: {
        ...preferences.reflowComponents,
        chart: { ...preferences.reflowComponents.chart, visible: false }
      }
    });
  });

  it('keeps image visibility and detail opening independent without offering diagram rendering', () => {
    const preferences = readStoredReaderPreferences();
    const onChange = vi.fn();
    render(<ReflowComponentControls preferences={preferences} onChange={onChange} />);

    selectType('图片');
    expect(screen.queryByRole('checkbox', { name: '图片显示解析后内容' })).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: '显示图片' }));
    fireEvent.click(screen.getByRole('switch', { name: '点击图片查看详情' }));

    expect(onChange).toHaveBeenNthCalledWith(1, {
      ...preferences,
      reflowComponents: { ...preferences.reflowComponents, figure: { ...preferences.reflowComponents.figure, visible: false } }
    });
    expect(onChange).toHaveBeenNthCalledWith(2, {
      ...preferences,
      reflowComponents: { ...preferences.reflowComponents, imageClickToOpen: false }
    });
  });

  it('enables parsed tables independently from original images and other types', () => {
    const preferences = readStoredReaderPreferences();
    const onChange = vi.fn();
    render(<ReflowComponentControls preferences={preferences} onChange={onChange} />);
    selectType('图片');
    expect(screen.queryByRole('group', { name: '图片内容显示' })).toBeNull();
    expect(screen.getByText('图片直接显示原图，图注单独显示。')).toBeTruthy();
    selectType('表格');
    expect(screen.getByRole('checkbox', { name: '表格显示原图' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('slider', { name: '表格展示大小' }).getAttribute('max')).toBe('100');
    fireEvent.click(screen.getByRole('checkbox', { name: '表格显示解析后内容' }));
    expect(onChange).toHaveBeenCalledWith({ ...preferences, reflowComponents: { ...preferences.reflowComponents, content: { table: { parsed: true } } } });
  });
  it('offers image and parsed switches for text components', () => {
    const preferences = readStoredReaderPreferences();
    const onChange = vi.fn();
    render(<ReflowComponentControls preferences={preferences} onChange={onChange} />);
    expect(screen.getByRole('checkbox', { name: '正文显示原图' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('checkbox', { name: '正文显示解析后内容' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('checkbox', { name: '正文显示原图' }));
    expect(onChange).toHaveBeenCalledWith({ ...preferences, reflowComponents: { ...preferences.reflowComponents, content: { paragraph: { image: true } } } });
  });
});

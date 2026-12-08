import { describe, expect, it } from 'vitest';
import { applyEmptySuggestions, validateFieldSuggestions } from './aiFieldCompletion';
import type { FieldDefinition } from '@/shared/ipc/fieldDefinitionsApi';
const definitions: FieldDefinition[] = [
  { name: '出版类型', kind: 'select', options: ['会议', '期刊'], hidden: false },
  { name: 'CCF 等级', kind: 'select', options: ['A', 'B', 'C'], hidden: false },
  { name: '评价年份', kind: 'number', options: [], hidden: false },
  { name: '评价来源', kind: 'text', options: [], hidden: false },
];
describe('AI attribute evidence and draft boundary', () => {
  it('accepts only enabled values with an exact observed quote', () => {
    const quote = 'Published in the proceedings of Example Conference.';
    const row = { name: '出版类型', value: '会议', quote, source_id: 'paper' };
    const evidence = [{ id: 'paper', text: quote }];
    expect(validateFieldSuggestions({ suggestions: [row] }, definitions, evidence, 'Example Conference')).toHaveLength(1);
    expect(validateFieldSuggestions({ suggestions: [{ ...row, quote: 'Invented evidence' }] }, definitions, evidence, 'Example Conference')).toEqual([]);
    expect(validateFieldSuggestions({ suggestions: [{ ...row, value: 'unknown' }] }, definitions, evidence, 'Example Conference')).toEqual([]);
    expect(validateFieldSuggestions({ suggestions: [row] }, definitions.map(d => ({ ...d, hidden: true })), evidence)).toEqual([]);
  });
  it('requires an official observed ranking source and evaluation year', () => {
    const quote = 'Example Conference: CCF A, 2022 edition';
    const row = { name: 'CCF 等级', value: 'A', quote, source_id: 'web', year: '2022' };
    const evidence = [{ id: 'web', text: quote, url: 'https://www.ccf.org.cn/catalog' }];
    expect(validateFieldSuggestions({ suggestions: [row] }, definitions, evidence, 'Example Conference')).toHaveLength(1);
    expect(validateFieldSuggestions({ suggestions: [{ ...row, year: '2025' }] }, definitions, evidence, 'Example Conference')).toEqual([]);
    expect(validateFieldSuggestions({ suggestions: [row] }, definitions, [{ ...evidence[0], url: 'https://ccf.org.cn.example.com/' }], 'Example Conference')).toEqual([]);
    expect(validateFieldSuggestions({ suggestions: [row] }, definitions, [{ ...evidence[0], url: undefined }], 'Example Conference')).toEqual([]);
  });
  it('fills a draft without mutating or overwriting existing values and retains rating provenance', () => {
    const fields = [{ id: 'type', key: '出版类型', value: '期刊' }];
    const suggestions = [{ name: '出版类型', value: '会议', quote: 'source', source: '当前论文正文' },
      { name: 'CCF 等级', value: 'A', quote: 'source', source: 'https://www.ccf.org.cn/catalog', year: '2022' }];
    const result = applyEmptySuggestions(fields, definitions, suggestions);
    expect(fields).toHaveLength(1);
    expect(result.find(f => f.key === '出版类型')?.value).toBe('期刊');
    expect(result.find(f => f.key === '评价年份')?.value).toBe('2022');
    expect(result.find(f => f.key === '评价来源')?.value).toBe(suggestions[1].source);
    expect(applyEmptySuggestions([...fields, { id: 'year', key: '评价年份', value: '2025' }], definitions, suggestions).some(f => f.key === 'CCF 等级')).toBe(false);
  });
});

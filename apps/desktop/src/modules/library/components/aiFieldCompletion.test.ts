import { describe, expect, it } from 'vitest';
import { applyEmptySuggestions, validateFieldSuggestions } from './aiFieldCompletion';
import type { FieldDefinition } from '@/shared/ipc/fieldDefinitionsApi';
const definitions: FieldDefinition[] = [
  { name: '出版类型', kind: 'select', options: ['会议', '期刊'], hidden: false },
  { name: 'CCF 等级', kind: 'select', options: ['A', 'B', 'C'], hidden: false },
  { name: '收录情况', kind: 'multi_select', options: ['SCI', 'EI'], hidden: false },
  { name: '中科院分区', kind: 'select', options: ['1区', '2区'], hidden: false },
  { name: '评价年份', kind: 'number', options: [], hidden: false },
  { name: '评价来源', kind: 'text', options: [], hidden: false },
];
describe('AI attribute evidence and draft boundary', () => {
  it('distinguishes SCI from SSCI and only accepts documented historical CAS major categories', () => {
    const check = (name: string, value: string, quote: string, domain: string, year = '2025') =>
      validateFieldSuggestions({ suggestions: [{ name, value, quote, year, source_id: 'web' }] }, definitions,
        [{ id: 'web', text: quote, url: 'https://' + domain }], 'Example Journal');
    expect(check('收录情况', 'SCI', 'Example Journal SCIE 2025', 'mjl.clarivate.com')[0].value).toBe('["SCI"]');
    expect(check('收录情况', 'SCI', 'Example Journal SSCI 2025', 'mjl.clarivate.com')).toEqual([]);
    expect(check('中科院分区', '1区', 'Example Journal 2025 大类一区', 'las.cas.cn')).toHaveLength(1);
    expect(check('中科院分区', '1区', 'Example Journal 2025 小类一区', 'las.cas.cn')).toEqual([]);
    expect(check('中科院分区', '1区', 'Example Journal 2025 大类二区 小类一区', 'las.cas.cn')).toEqual([]);
    expect(check('中科院分区', '1区', 'Example Journal 2026 大类一区', 'las.cas.cn', '2026')).toEqual([]);
  });
  it('accepts only enabled values with an exact observed quote', () => {
    const quote = 'Published in the proceedings of Example Conference.';
    const row = { name: '出版类型', value: '会议', quote, source_id: 'paper' };
    const evidence = [{ id: 'paper', text: quote }];
    expect(validateFieldSuggestions({ suggestions: [row] }, definitions, evidence, 'Example Conference')).toHaveLength(1);
    expect(validateFieldSuggestions({ suggestions: [{ ...row, quote: 'Invented evidence' }] }, definitions, evidence, 'Example Conference')).toEqual([]);
    expect(validateFieldSuggestions({ suggestions: [{ ...row, value: 'unknown' }] }, definitions, evidence, 'Example Conference')).toEqual([]);
    expect(validateFieldSuggestions({ suggestions: [row] }, definitions.map(d => ({ ...d, hidden: true })), evidence)).toEqual([]);
  });
  it('does not allow model guesses from webpage quotes to replace structured CCF evidence', () => {
    const quote = 'Example Conference: CCF A, 2022 edition';
    const row = { name: 'CCF 等级', value: 'A', quote, source_id: 'web', year: '2022' };
    const evidence = [{ id: 'web', text: quote, url: 'https://www.ccf.org.cn/catalog' }];
    expect(validateFieldSuggestions({ suggestions: [row] }, definitions, evidence, 'Example Conference')).toEqual([]);
    expect(validateFieldSuggestions({ suggestions: [{ ...row, year: '2025' }] }, definitions, evidence, 'Example Conference')).toEqual([]);
    expect(validateFieldSuggestions({ suggestions: [row] }, definitions, [{ ...evidence[0], url: 'https://ccf.org.cn.example.com/' }], 'Example Conference')).toEqual([]);
    expect(validateFieldSuggestions({ suggestions: [row] }, definitions, [{ ...evidence[0], url: undefined }], 'Example Conference')).toEqual([]);
  });
  it('allows independent CCF and JCR versions without assigning a common year', () => {
    const defs = [...definitions, { name: 'JCR 分区', kind: 'select' as const, options: ['Q1'], hidden: false }];
    const ratings = [
      {name:'CCF 等级', year:'2026', value:'A', quote:'CCF', source:'https://www.ccf.org.cn/'},
      {name:'JCR 分区', year:'2025', value:'Q1', quote:'JIF', source:'https://api.clarivate.com/'},
    ];
    expect(applyEmptySuggestions([],defs,ratings).map(f => f.key)).toEqual(['CCF 等级','JCR 分区']);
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

// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { parserDisplayName, OXR_PARSER_ENDPOINT, SOMARK_PARSER_ENDPOINT, PARSER_AUTO_PARSE_STORAGE_KEY, persistAutoParseOnPdfImport, readAutoParseOnPdfImport } from './parserSettings';

afterEach(() => window.localStorage.clear());

it('defaults the auto-parse preference off before the user opts in', () => {
  window.localStorage.clear();
  expect(readAutoParseOnPdfImport()).toBe(false);
});

it('preserves an explicit auto-parse choice', () => {
  persistAutoParseOnPdfImport(true);
  expect(window.localStorage.getItem(PARSER_AUTO_PARSE_STORAGE_KEY)).toBe('1');
  expect(readAutoParseOnPdfImport()).toBe(true);
  persistAutoParseOnPdfImport(false);
  expect(readAutoParseOnPdfImport()).toBe(false);
});

it('uses service labels without exposing endpoint details in the status bar', () => {
  expect(parserDisplayName('neuink-account')).toBe('NeuInk 账号解析');
  expect(parserDisplayName(OXR_PARSER_ENDPOINT + '/')).toBe('OXR');
  expect(parserDisplayName(SOMARK_PARSER_ENDPOINT)).toBe('SoMark');
  expect(parserDisplayName('https://example.org/parser?key=example')).toBe('已停用的解析服务');
  expect(parserDisplayName(' ')).toBe('未配置');
});

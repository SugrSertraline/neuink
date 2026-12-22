// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { readParserSource, useParserSource } from './useParserSource';

afterEach(() => { cleanup(); window.localStorage.clear(); });
it('restores the official MinerU service without reading a self-hosted endpoint', () => {
  window.localStorage.setItem('neuink.parserEndpoint', 'mineru-official');
  window.localStorage.setItem('neuink.parser.customEndpoint', 'http://localhost:18000');
  expect(readParserSource()).toBe('mineru-official');
  expect(renderHook(() => useParserSource()).result.current[0]).toBe('mineru-official');
});
it('retires old custom addresses without redirecting pending work or removing unrelated keys', () => {
  window.localStorage.setItem('neuink.parserEndpoint', 'http://localhost:18000');
  window.localStorage.setItem('neuink.parser.customEndpoint', 'http://localhost:18000');
  window.localStorage.setItem('neuink.parserApiKey', 'retired');
  window.localStorage.setItem('neuink.parser.oxrApiKey', 'private');
  expect(renderHook(() => useParserSource()).result.current[0]).toBe('');
  for (const storage of ['neuink.parserApiKey', 'neuink.parser.customEndpoint', 'neuink.parserEndpoint']) {
    expect(window.localStorage.getItem(storage)).toBeNull();
  }
  expect(window.localStorage.getItem('neuink.parser.oxrApiKey')).toBe('private');
});
it('restores the selected account service after restart', () => {
  window.localStorage.setItem('neuink.parserEndpoint', 'neuink-account');
  expect(readParserSource()).toBe('neuink-account');
  expect(renderHook(() => useParserSource()).result.current[0]).toBe('neuink-account');
});
it('updates an already mounted application when login selects account parsing', () => {
  const { result } = renderHook(() => useParserSource());
  expect(result.current[0]).toBe('');
  act(() => {
    window.localStorage.setItem('neuink.parserEndpoint', 'neuink-account');
    window.dispatchEvent(new Event('neuink-parser-source-changed'));
  });
  expect(result.current[0]).toBe('neuink-account');
});

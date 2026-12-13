export const OXR_PARSER_ENDPOINT = 'https://free-oxr.somark.cn/api/v1/parse/async';
export const SOMARK_PARSER_ENDPOINT = 'https://somark.cn/api/v1/parse/async';
export const OXR_PARSER_KEY_CHANGED = 'neuink-oxr-parser-key-changed';
const OXR_PARSER_KEY_STORAGE = 'neuink.parser.oxrApiKey';

export function isOxrParserEndpoint(endpoint: string) {
  return endpoint.trim().replace(/\/+$/, '').endsWith('/parse/async');
}

// Keep the original storage slot for existing SoMark accounts. Never send it to a compatible host.
export function parserCredential(endpoint: string, mineruKey: string, somarkKey: string) {
  const target = endpoint.trim().replace(/\/+$/, '');
  if (target === SOMARK_PARSER_ENDPOINT) return somarkKey;
  // The compatible multipart protocol requires an api_key field even for anonymous requests.
  if (target === OXR_PARSER_ENDPOINT) return 'dummy';
  if (target === 'neuink-account' || isOxrParserEndpoint(target)) return '';
  return mineruKey;
}

export function readOxrParserApiKey() {
  return typeof window === 'undefined' ? '' : window.localStorage.getItem(OXR_PARSER_KEY_STORAGE) ?? '';
}

export function persistOxrParserApiKey(key: string) {
  if (key.trim()) window.localStorage.setItem(OXR_PARSER_KEY_STORAGE, key);
  else window.localStorage.removeItem(OXR_PARSER_KEY_STORAGE);
  window.dispatchEvent(new Event(OXR_PARSER_KEY_CHANGED));
}

export const PARSER_AUTO_PARSE_STORAGE_KEY = 'neuink.parser.autoParseOnPdfImport';

export function readAutoParseOnPdfImport() {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(PARSER_AUTO_PARSE_STORAGE_KEY) === '1';
}

export function persistAutoParseOnPdfImport(enabled: boolean) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(PARSER_AUTO_PARSE_STORAGE_KEY, enabled ? '1' : '0');
  window.dispatchEvent(new Event('neuink-parser-auto-changed'));
}

export function getEffectiveParserEndpoint(parserEndpoint: string) {
  return parserEndpoint.trim();
}

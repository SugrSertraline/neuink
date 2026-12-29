export const OFFICIAL_MINERU_ENDPOINT = 'mineru-official';
export const OXR_PARSER_ENDPOINT = 'https://free-oxr.somark.cn/api/v1/parse/async';
export const SOMARK_PARSER_ENDPOINT = 'https://somark.cn/api/v1/parse/async';
export const OXR_PARSER_KEY_CHANGED = 'neuink-oxr-parser-key-changed';
const OXR_PARSER_KEY_STORAGE = 'neuink.parser.oxrApiKey';

/** Do not expose endpoint addresses, query strings or internal account IDs in the status bar. */
export function parserDisplayName(endpoint: string) {
  switch (endpoint.trim().replace(/\/+$/, '')) {
    case '': return '未配置';
    case 'neuink-account': return 'NeuInk 账号解析';
    case OFFICIAL_MINERU_ENDPOINT: return 'MinerU 官方服务';
    case SOMARK_PARSER_ENDPOINT: return 'SoMark';
    case OXR_PARSER_ENDPOINT: return 'OXR';
    default: return '已停用的解析服务';
  }
}

export function isOxrParserEndpoint(endpoint: string) {
  const target = endpoint.trim().replace(/\/+$/, '');
  return target === OXR_PARSER_ENDPOINT || target === SOMARK_PARSER_ENDPOINT;
}

// Keep the original storage slot for existing SoMark accounts. Never send it to a compatible host.
export function parserCredential(endpoint: string, somarkKey: string) {
  const target = endpoint.trim().replace(/\/+$/, '');
  if (target === SOMARK_PARSER_ENDPOINT) return somarkKey;
  // The compatible multipart protocol requires an api_key field even for anonymous requests.
  if (target === OXR_PARSER_ENDPOINT) return 'dummy';
  // The native client obtains the official Token directly from the credential store.
  return '';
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

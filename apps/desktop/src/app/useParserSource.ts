import { useEffect, useState } from 'react';
import { isOxrParserEndpoint, OFFICIAL_MINERU_ENDPOINT } from '@/shared/lib/parserSettings';
import { PARSER_ENDPOINT_STORAGE_KEY } from './appSupport';

export function readParserSource() {
  if (typeof window === 'undefined') return '';
  const saved = window.localStorage.getItem(PARSER_ENDPOINT_STORAGE_KEY)?.trim().replace(/\/+$/, '') ?? '';
  // A retired server must never silently redirect queued documents to a new provider.
  return saved === 'neuink-account' || saved === OFFICIAL_MINERU_ENDPOINT || isOxrParserEndpoint(saved) ? saved : '';
}

export function useParserSource() {
  const [source, setSource] = useState(readParserSource);
  useEffect(() => {
    window.localStorage.removeItem('neuink.parserApiKey');
    window.localStorage.removeItem('neuink.parser.customEndpoint');
    if (!readParserSource()) window.localStorage.removeItem(PARSER_ENDPOINT_STORAGE_KEY);
    const update = () => { if (readParserSource() === 'neuink-account') setSource('neuink-account'); };
    window.addEventListener('neuink-parser-source-changed', update);
    return () => window.removeEventListener('neuink-parser-source-changed', update);
  }, []);
  return [source, setSource] as const;
}

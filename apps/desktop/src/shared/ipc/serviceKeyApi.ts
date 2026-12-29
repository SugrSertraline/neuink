import { measuredInvoke } from '../lib/performanceLog';
import type { TranslationServiceProvider } from './selectionTranslationApi';

export type ServiceKeyRequest =
  | { service: 'translation'; provider: TranslationServiceProvider; endpoint: string }
  | { service: 'tavily' | 'clarivate' | 'official_mineru' }
  | { service: 'text' | 'visual' | 'rerank'; endpoint: string };

export function revealServiceApiKey(request: ServiceKeyRequest) {
  return measuredInvoke<string>('reveal_service_api_key', { request });
}

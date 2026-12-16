import { taskProfile } from '@/shared/lib/modelRouting';
import { generateText } from 'ai';
import { useEffect, useState } from 'react';

import { getLlmSettings, subscribeLlmSettings, type LlmProfile } from '@/shared/ipc/assistantApi';

import { createNeuinkModel, generationSettings } from '../../assistant/sdk/provider';

function containsCjk(value: string) {
  return /[\u3400-\u4dbf\u4e00-\u9fff]/u.test(value);
}

export async function rewriteAcademicSearchQuery(
  query: string,
  profile: LlmProfile,
  signal?: AbortSignal
) {
  const result = await generateText({
    ...generationSettings(profile),
    model: createNeuinkModel(profile),
    system: [
      'Rewrite a Chinese research query into concise English academic search terms for an English paper.',
      'Preserve named entities, acronyms, numbers, methods, datasets, and evaluation metrics.',
      'Return only one English query. Do not explain, translate literally, or add punctuation.'
    ].join('\n'),
    prompt: query.trim(),
    abortSignal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000),
    maxRetries: 0
  });
  const rewritten = result.text.trim().replace(/^['"`]|['"`]$/g, '').replace(/\s+/g, ' ');
  return rewritten || null;
}

export function useBilingualSearchQuery(query: string, enabled: boolean) {
  const [profile, setProfile] = useState<LlmProfile | null>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [rewrite, setRewrite] = useState<{ query: string; profile: LlmProfile; english: string | null; busy: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let changed = false;
    const applySettings = (settings: Awaited<ReturnType<typeof getLlmSettings>>) => {
      if (cancelled) return;
      const next = taskProfile(settings, 'search');
      const usable = Boolean(next?.base_url.trim() && next.model.trim());
      setProfile(usable ? next : null);
      setAvailable(usable);
    };
    const unsubscribe = subscribeLlmSettings(settings => { changed = true; applySettings(settings); });
    void getLlmSettings().then(settings => {
      if (!changed) applySettings(settings);
    }).catch(() => { if (!cancelled && !changed) setAvailable(false); });
    return () => { cancelled = true; unsubscribe(); };
  }, []);

  const term = query.trim();
  useEffect(() => {
    setRewrite(null);
    if (!enabled || !profile || !containsCjk(term) || term.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setRewrite({ query: term, profile, english: null, busy: true });
      void rewriteAcademicSearchQuery(term, profile, controller.signal).catch(() => null).then(english => {
        if (!controller.signal.aborted) setRewrite({ query: term, profile, english, busy: false });
      });
    }, 450);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [enabled, profile, term]);

  const current = enabled && rewrite?.query === term && rewrite.profile === profile ? rewrite : null;
  return {
    available, busy: current?.busy ?? false, englishQuery: current?.english ?? null,
    failed: Boolean(current && !current.busy && !current.english)
  };
}

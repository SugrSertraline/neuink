import { useEffect, useState } from 'react';
import type { LlmProfile } from '@/shared/ipc/assistantApi';
import type { FieldDefinition } from '@/shared/ipc/fieldDefinitionsApi';
import { isRating } from '@/modules/library/components/venueRatings';
import type { VenueEvidence } from '@/modules/library/components/venueIdentity';
import type { FieldReview } from './fieldReviewStore';

const inFlight = new Map<string, Promise<FieldReview>>();
const recent = new Map<string, { until: number; review: FieldReview }>();
let revision = 0;
if (typeof window !== 'undefined') window.addEventListener('neuink:research-settings', () => {
  revision++; recent.clear();
});

async function lookup(root: string, profile: LlmProfile | undefined, venue: string,
  definitions: FieldDefinition[], key: string, evidence: VenueEvidence): Promise<FieldReview> {
  const { verifyVenueRatings } = await import('@/modules/library/components/aiFieldCompletion');
  const signal = AbortSignal.timeout(65_000);
  const { suggestions, notice, canonical, incomplete } = await verifyVenueRatings(root, profile, venue, definitions, signal, evidence);
  const review: FieldReview = { state: suggestions.length ? 'pending' : 'empty', rows: suggestions, notice, canonical };
  if (recent.size >= 128) recent.delete(recent.keys().next().value!);
  recent.set(key, { until: Date.now() + (incomplete ? 60_000 : 3_600_000), review });
  return review;
}

export function useVenueRatings(reviewKey: string, root: string, venue: string, definitions: FieldDefinition[],
  profile: LlmProfile | undefined, enabled: boolean, evidence: VenueEvidence, open: boolean) {
  const [tick, setTick] = useState(0);
  const { type, issn, quote } = evidence;
  const key = JSON.stringify([reviewKey, revision, venue, type, issn, quote, definitions.map(d => [d.name, d.kind, d.options])]);
  const [result, setResult] = useState<{ key: string; review: FieldReview }>();
  const [checking, setChecking] = useState('');
  useEffect(() => {
    const refresh = () => setTick(n => n+1);
    window.addEventListener('neuink:research-settings', refresh);
    const interval = enabled && venue ? setInterval(refresh, 3_600_000) : null;
    return () => {
      window.removeEventListener('neuink:research-settings', refresh);
      if (interval !== null) clearInterval(interval);
    };
  }, [enabled,venue]);
  useEffect(() => {
    if (!enabled || !venue || venue.length > 256 || /[\r\n]/.test(venue) || !definitions.some(d => isRating(d.name))) return;
    const cached = recent.get(key);
    if (cached && cached.until > Date.now()) {
      setResult({key,review:cached.review}); setChecking(''); return;
    }
    let active = true;
    const timer = setTimeout(() => {
      setChecking(key);
      setResult(undefined);
      let task = inFlight.get(key);
      if (!task) {
        task = lookup(root,profile,venue,definitions,key,{type,issn,quote}).finally(() => inFlight.delete(key));
        inFlight.set(key,task);
      }
      void task.then(review => {
        if (active) setResult({key, review});
      }, () => {
        if (active) setResult({key, review:{state:'empty',rows:[],notice:'评级核查未完成，重新打开后自动重试。'}});
      }).finally(() => { if (active) setChecking(''); });
    }, 450);
    return () => { active = false; clearTimeout(timer); };
  }, [enabled, key, root, venue, definitions, profile, type, issn, quote, tick, open]);
  return { checking: enabled && checking === key, review: result?.key === key ? result.review : undefined };
}

import { expect, it } from 'vitest';
import { taskId, taskProfile, type ModelRouting } from './modelRouting';
import type { LlmSettingsState } from '../ipc/assistantApi';
import { translationSourceProfile } from '@/modules/reader/translation/translationSource';

it('inherits old settings and resolves task > tier > global, with no missing-profile fallback', () => {
  const routing: ModelRouting = { simple: 'light', complex: null, overrides: { title: 'profile:fixed', tags: 'complex' } };
  const settings = { assistant_profile_id: 'base', model_routing: routing, profiles: [{ id: 'base' }, { id: 'light' }] } as LlmSettingsState;
  expect(taskId({ assistant_profile_id: 'legacy' }, 'attributes')).toBe('legacy');
  expect(taskId(settings, 'attributes')).toBe('light');
  expect(taskId(settings, 'chat')).toBe('base');
  expect(taskId(settings, 'tags')).toBe('base');
  expect(taskProfile(settings, 'title')).toBeNull();
  expect(translationSourceProfile(settings, { kind: 'tier', tier: 'simple' }).id).toBe('light');
  routing.simple = 'missing';
  expect(() => translationSourceProfile(settings, { kind: 'tier', tier: 'simple' })).toThrow();
  expect(taskProfile(settings, 'attributes')).toBeNull();
});

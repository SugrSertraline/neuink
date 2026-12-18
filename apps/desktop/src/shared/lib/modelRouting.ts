import type { LlmSettingsState } from '../ipc/assistantApi';

export const TASKS = {
  attributes: ['AI 属性补全', 'simple'],
  title: ['论文标题核对', 'simple'],
  tags: ['推荐标签', 'simple'],
  search: ['双语搜索与检索范围', 'simple'],
  daily: ['每日建议', 'simple'],
  chat: ['助手对话与资料问答', 'complex'],
  folds: ['阅读详略生成', 'complex'],
  cards: ['论文卡片生成', 'complex'],
  plan: ['研究方案生成', 'complex'],
  methods: ['研究方法推荐', 'complex'],
  relations: ['卡片关系建议', 'complex'],
} as const;

export type ModelTask = keyof typeof TASKS;
export type ModelTier = 'global' | 'simple' | 'complex';
export type ModelRouting = {
  simple: string | null;
  complex: string | null;
  overrides: Partial<Record<ModelTask, ModelTier | `profile:${string}`>>;
};
export const EMPTY_ROUTING: ModelRouting = { simple: null, complex: null, overrides: {} };
export type ModelAssignments = { assistant: string | null; routing: ModelRouting };
type Settings = Pick<LlmSettingsState, 'assistant_profile_id' | 'model_routing'>;

export function tierId(settings: Settings, tier: ModelTier) {
  return (tier === 'global' ? null : settings.model_routing?.[tier]) ?? settings.assistant_profile_id;
}

export function taskId(settings: Settings, task: ModelTask) {
  const choice = settings.model_routing?.overrides[task] ?? TASKS[task][1];
  if (choice === 'global' || choice === 'simple' || choice === 'complex') return tierId(settings, choice);
  return choice.slice('profile:'.length);
}

export function taskProfile(settings: LlmSettingsState, task: ModelTask) {
  const id = taskId(settings, task);
  if (id === settings.assistant_profile_id && settings.assistant_profile) return settings.assistant_profile;
  return settings.profiles?.find(profile => profile.id === id) ?? null;
}

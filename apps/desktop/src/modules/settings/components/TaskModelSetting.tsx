import { Button } from '@/components/ui/button';
import { TASKS, taskId, type ModelTask, type ModelTier, type ModelRouting } from '@/shared/lib/modelRouting';
import { SettingsServiceSection, SettingSelect } from './SettingsPrimitives';
import type { SettingsPanelLayoutProps } from './SettingsPanelLayout';

const tiers = [['simple', '简单任务模型', '属性补全、标题核对、标签与搜索'],
  ['complex', '复杂任务模型', '助手对话、阅读详略']] as const;
const tasks = Object.keys(TASKS) as ModelTask[];

export function modelUsage(props: SettingsPanelLayoutProps, id: string) {
  const { assistant, routing } = props.assignments;
  return [
    ...(assistant === id ? ['全局默认'] : []),
    ...tiers.filter(([key]) => routing[key] === id).map(([, label]) => label),
    ...tasks.filter(key => routing.overrides[key] === 'profile:' + id).map(key => TASKS[key][0])
  ];
}

export function TaskModelSetting({ props }: { props: SettingsPanelLayoutProps }) {
  const { assignments, onAssignmentsChange, settings } = props;
  const { assistant, routing } = assignments;
  const profiles = settings.profiles.map(p => ({ value: p.id, label: p.name + ' · ' + p.model }));
  const disabled = props.busy || !profiles.length || props.modelsUnavailable;
  const label = (id: string | null) => settings.profiles.find(p => p.id === id)?.name ?? (id ? '连接已删除' : '未配置');
  const update = (change: Partial<ModelRouting>) => onAssignmentsChange({ assistant, routing: { ...routing, ...change } });
  const count = tasks.filter(key => routing.overrides[key] !== undefined).length;
  // Other clients may have additional task bindings in the same settings file.
  const resetVisibleTasks = () => {
    const overrides = { ...routing.overrides };
    for (const key of tasks) delete overrides[key];
    update({ overrides });
  };
  const current = { assistant_profile_id: assistant, model_routing: routing };
  const missing = tasks.filter(key => !profiles.some(p => p.value === taskId(current, key)));
  const tierLabel = (tier: ModelTier) => label((tier === 'global' ? null : routing[tier]) ?? assistant);
  return <>
    <SettingSelect id="models-global" label="全局默认模型" description="只需选一次，未单独指定的任务都会使用它。"
      value={profiles.some(item => item.value === assistant) ? assistant! : ''} options={profiles} disabled={disabled}
      placeholder={props.modelsUnavailable ? '正在读取模型' : assistant ? '连接已删除，请重新选择' : '请先添加模型连接'}
      onValueChange={id => onAssignmentsChange({ ...assignments, assistant: id })} />
    {tiers.map(([key, title, description]) => <SettingSelect key={key} id={'models-' + key}
      label={title} description={description} value={routing[key] && !profiles.some(item => item.value === routing[key]) ? '' : routing[key] ?? 'inherit'} disabled={disabled}
      placeholder="连接已删除，请重新选择"
      options={[{ value: 'inherit', label: '跟随全局 · ' + label(assistant) }, ...profiles]}
      onValueChange={id => update({ [key]: id === 'inherit' ? null : id })} />)}
    {!disabled && missing.length > 0 && <p role="alert" className="text-xs text-destructive">
      需要重新选择模型 · {missing.map(key => TASKS[key][0]).join('、')}</p>}
    <div className="settings-connections mt-2">
      <SettingsServiceSection id="models-tasks" title="按任务单独指定模型" status={count ? count + ' 项单独指定' : '全部跟随分类'}>
        {tasks.map(key => {
          const [title, category] = TASKS[key];
          const value = routing.overrides[key] ?? 'inherit';
          return <SettingSelect key={key} id={key === 'chat' ? 'models-assistant' : 'models-task-' + key}
            label={title} value={value.startsWith('profile:') && !profiles.some(item => 'profile:' + item.value === value) ? '' : value} disabled={disabled} placeholder="连接已删除，请重新选择"
            options={[
              { value: 'inherit', label: '跟随' + (category === 'simple' ? '简单' : '复杂') + '任务 · ' + tierLabel(category) },
              { value: 'global', label: '全局默认 · ' + label(assistant) },
              ...tiers.filter(([tier]) => tier !== category).map(([tier, name]) => ({ value: tier, label: name + ' · ' + tierLabel(tier) })),
              ...profiles.map(p => ({ value: 'profile:' + p.value, label: p.label }))
            ]} onValueChange={choice => {
              const overrides = { ...routing.overrides };
              if (choice === 'inherit') delete overrides[key];
              else overrides[key] = choice as NonNullable<typeof overrides[ModelTask]>;
              update({ overrides });
            }} />;
        })}
        <Button size="xs" variant="outline" disabled={disabled || !count} onClick={resetVisibleTasks}>恢复按分类分配</Button>
      </SettingsServiceSection>
    </div>
  </>;
}

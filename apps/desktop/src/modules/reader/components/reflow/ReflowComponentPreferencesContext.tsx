import { createContext, useContext, type ReactNode } from 'react';

import {
  DEFAULT_REFLOW_COMPONENT_PREFERENCES,
  reflowTextSizeScale,
  type ReflowComponentPreferences,
  type ReflowVisualSize
} from '@/shared/lib/readerPreferences';

import { visualComponentKey, type ReflowSegmentGroup } from './buildReflowBlocks';
import { type ReflowComponentKey } from '@/shared/lib/reflowContentPreferences';

const ReflowComponentPreferencesContext = createContext(
  DEFAULT_REFLOW_COMPONENT_PREFERENCES
);

export function ReflowComponentPreferencesProvider({
  children,
  value
}: {
  children: ReactNode;
  value: ReflowComponentPreferences;
}) {
  return (
    <ReflowComponentPreferencesContext.Provider value={value}>
      {children}
    </ReflowComponentPreferencesContext.Provider>
  );
}

export function useReflowComponentPreferences() {
  return useContext(ReflowComponentPreferencesContext);
}

export function isReflowGroupVisible(
  group: ReflowSegmentGroup,
  preferences: ReflowComponentPreferences
) {
  if (!preferences[reflowComponentKeyForGroup(group)].visible) {
    return false;
  }

  return true;
}

export function reflowGroupTextScale(
  group: ReflowSegmentGroup,
  preferences: ReflowComponentPreferences
) {
  const key = reflowComponentKeyForGroup(group);
  if (key === 'figure' || key === 'chart' || key === 'table') return 1;
  return reflowTextSizeScale(preferences[key].size);
}

export function reflowGroupEstimateScale(
  group: ReflowSegmentGroup,
  preferences: ReflowComponentPreferences
) {
  const key = reflowComponentKeyForGroup(group);
  if (group.kind !== 'visual') {
    if (key === 'figure' || key === 'chart') return 1;
    return reflowTextSizeScale(preferences[key].size);
  }

  const size = reflowGroupVisualSize(group, preferences);
  if (typeof size === 'number') return size;
  return size === 'compact' ? 0.75 : size === 'large' ? 1.5 : size === 'full' ? 1.8 : 1;
}

export function reflowGroupVisualSize(
  group: ReflowSegmentGroup,
  preferences: ReflowComponentPreferences
): ReflowVisualSize {
  const key = reflowComponentKeyForGroup(group);
  if (key === 'figure' || key === 'chart') {
    return preferences[key].size;
  }
  if (key === 'table') {
    const size = preferences.table.size;
    if (typeof size === 'number') return size;
    return size === 'small' ? 'compact' : size === 'large' ? 'large' : 'standard';
  }
  return 'standard';
}

export function reflowComponentKeyForGroup(group: ReflowSegmentGroup): ReflowComponentKey {
  const visual = visualComponentKey(group.body);
  if (visual) return visual;
  if (group.body.block_role === 'caption' || group.body.block_role === 'footnote') return 'supportingText';

  switch (group.body.segment_type) {
    case 'heading':
      return 'heading';
    case 'list':
      return 'list';
    case 'math':
      return 'math';
    case 'code':
      return 'code';
    case 'page_footnote':
    case 'aside_text':
      return 'supportingText';
    default:
      return 'paragraph';
  }
}

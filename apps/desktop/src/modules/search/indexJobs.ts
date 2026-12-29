import { useSyncExternalStore } from 'react';
import { prepareVisualSearchIndex, rebuildSearchIndex } from '@/shared/ipc/workspaceApi';

type IndexKind = 'text' | 'visual';
type BuildResult = {
  text?: Awaited<ReturnType<typeof rebuildSearchIndex>>;
  visual?: Awaited<ReturnType<typeof prepareVisualSearchIndex>>;
  errors: Partial<Record<IndexKind, string>>;
};
type Job = { active: IndexKind | null; preparing?: boolean; revision: number; errors: BuildResult['errors'] };
const idle: Job = { active: null, revision: 0, errors: {} };
const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();
function publish(root: string, job: Job) {
  jobs.set(root, job);
  listeners.forEach(listener => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useIndexJob(root: string | null) {
  return useSyncExternalStore(subscribe, () => root ? jobs.get(root) ?? idle : idle);
}

export function indexModelChanged(root: string, kind: IndexKind) {
  if (!root) return;
  const job = jobs.get(root) ?? idle;
  const errors = { ...job.errors };
  delete errors[kind];
  publish(root, { ...job, revision: job.revision + 1, errors });
}

// One owner per library, even when the user closes search or switches to Settings mid-build.
export async function buildSearchIndexes(
  root: string, selection: Record<IndexKind, boolean>, prepare?: Partial<Record<IndexKind, () => Promise<void>>>
): Promise<BuildResult | null> {
  const current = jobs.get(root) ?? idle;
  if (!root || current.active || (!selection.text && !selection.visual)) return null;
  const result: BuildResult = { errors: {} };
  const errors = { ...current.errors };
  for (const kind of ['text', 'visual'] as const) {
    if (!selection[kind]) continue;
    delete errors[kind];
    const building = { active: kind, revision: current.revision, errors: { ...errors } };
    try {
      const setup = prepare?.[kind];
      if (setup) {
        publish(root, { ...building, preparing: true });
        await setup();
      }
      publish(root, building);
      // The global text pass also refreshes the assistant's segment index, reusing cached vectors.
      if (kind === 'text') result.text = await rebuildSearchIndex(root);
      else result.visual = await prepareVisualSearchIndex(root);
    } catch (cause) {
      errors[kind] = result.errors[kind] = cause instanceof Error ? cause.message : String(cause);
    }
  }
  publish(root, { active: null, revision: current.revision + 1, errors });
  return result;
}

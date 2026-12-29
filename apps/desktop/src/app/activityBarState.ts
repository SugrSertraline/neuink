import type { WorkspaceSurface } from './workspaceSurface';

export type SidePanel = 'assistant' | 'library' | 'details' | 'search' | 'same-tag' | 'daily-dashboard' | 'ideation';

export function workspacePagePanel(kind: WorkspaceSurface['kind']) {
  return kind === 'library' || kind === 'daily-dashboard' || kind === 'ideation' ? kind : null;
}

/** The rail has one selection; workspace tabs identify the current document separately. */
export function resolveActivityNavigationItem(focusedKind: WorkspaceSurface['kind'], activePanel: SidePanel | null): SidePanel | null {
  return activePanel ?? workspacePagePanel(focusedKind);
}

/** Reading focus selects the detail target, never the user's selected side tool. */
export function resolveLibrarySidebarMode(sidePanel: SidePanel, hasEntry: boolean, hasTagNote: boolean) {
  if (sidePanel === 'library') return 'library';
  if (sidePanel !== 'details') return null;
  return hasTagNote ? 'note-details' : hasEntry ? 'entry-details' : 'empty-details';
}

export function resolveActiveActivityPanel({
  sidebarOpen,
  sidePanel
}: {
  focusedSurfaceKind: WorkspaceSurface['kind'];
  sidebarOpen: boolean;
  sidePanel: SidePanel;
}): SidePanel | null {
  if (sidebarOpen) {
    return sidePanel;
  }

  return null;
}

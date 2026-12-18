import { createContext } from 'react';
import type { EditRecoveryDraft } from '../ipc/editRecoveryApi';

/** A recovery dialog hosts the original editor without changing workspace navigation. */
export const RecoveryEditorContext = createContext<{
  root: string;
  draft: EditRecoveryDraft;
  onReady: (reference: { root: string; key: string }) => void;
} | null>(null);

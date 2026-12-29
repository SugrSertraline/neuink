import { createContext, memo, useContext, type ReactNode } from 'react';

const TabVisible = createContext(true);
export const useTabVisible = () => useContext(TabVisible);

// Commit the visibility transition once, so readers can release work. Keep
// editor state mounted and take the latest render function on reactivation.
export const RetainedReaderTab = memo(function RetainedReaderTab({ active, children }: {
  active: boolean;
  paused: boolean;
  children: () => ReactNode;
}) {
  return <TabVisible.Provider value={active}>{children()}</TabVisible.Provider>;
}, (previous, next) => previous.paused && next.paused && !previous.active && !next.active);

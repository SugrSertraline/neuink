import { memo, type ReactNode } from 'react';

// Keep the last visible rows mounted so scroll offsets and editors survive
// switching panes. Always take fresh props and callbacks when showing them.
export const RetainedPaperRows = memo(function RetainedPaperRows({ active, children }: {
  active: boolean;
  children: () => ReactNode;
}) {
  return active ? children() : null;
}, (_, next) => !next.active);

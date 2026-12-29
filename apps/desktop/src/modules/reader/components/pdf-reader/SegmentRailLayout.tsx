import type { ReactNode } from 'react';

import { PDF_RAIL_WIDTH } from './readerConstants';

export function SegmentRailLayout({
  children,
  overlay,
  rail
}: {
  children: ReactNode;
  overlay?: ReactNode;
  rail: ReactNode;
}) {
  return (
    <div
      className="relative grid size-full min-h-0 min-w-0 overflow-hidden"
      style={{
        gridTemplateColumns: 'minmax(0, 1fr)',
        gridTemplateRows: 'minmax(0, 1fr)'
      }}
    >
      {/* The outline, notes and annotations must cover even the front card and its drag guides. */}
      <div data-reader-rail className="absolute inset-y-0 left-0 z-[60]" style={{ width: PDF_RAIL_WIDTH }}>
        {rail}
      </div>
      {children}
      {overlay}
    </div>
  );
}

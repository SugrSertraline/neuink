import type { SourceSegment } from "@/shared/types/domain";

import { findSourceSegment } from '@/shared/lib/listItemSegments';

export function findSegmentByLogicalOrRealUid(
  segments: SourceSegment[],
  segmentUid: string,
) {
  return findSourceSegment(segments, segmentUid);
}

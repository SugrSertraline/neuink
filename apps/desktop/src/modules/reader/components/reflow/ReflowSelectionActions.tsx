import { PdfTextSelectionToolbar, type PdfTextSelectionToolbarProps } from '../pdf-reader/PdfTextSelectionToolbar';
import { useIdeationContext } from '@/modules/ideation/IdeationContext';
import type { SourceSegment } from '@/shared/types/domain';

export type IdeaSelection = { segment: SourceSegment; text: string };

export function ReflowSelectionActions({ onIdea, ...props }: PdfTextSelectionToolbarProps) {
  const ideation = useIdeationContext();
  return <PdfTextSelectionToolbar {...props} onIdea={ideation ? onIdea : undefined} />;
}

import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ChevronDown, ChevronRight, MousePointer2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DestructiveActionDialog } from '@/shared/components/DestructiveActionDialog';
import type { AnnotationTextSelection, SourceSegment } from '@/shared/types/domain';
import { ReadingExportButton } from '../../export/ReadingExportButton';
import { ReaderEmptyState, ReaderModeSwitch } from '../ReaderSurfacePrimitives';
import { SegmentBookmarkButton } from '../SegmentBookmarks';
import { SegmentNoteEditor, type SegmentNoteProps } from './SegmentNoteEditor';
import { SegmentSourceContextPreview } from './SegmentSourceContextPreview';
import { hasNoteText, logicalSegmentUid, segmentTypeLabel } from './readerUtils';
import { getSegmentNoteValidation, getSegmentNoteVisibleText } from './segmentNoteLimits';

type Props = Omit<SegmentNoteProps, 'segment'> & {
  segment: SourceSegment | null;
  annotationCount: number;
  highlightSelections?: AnnotationTextSelection[];
  pdfDocument?: PDFDocumentProxy | null;
  onModeChange: (mode: 'segment' | 'annotation') => void;
  onDelete?: () => Promise<boolean>;
  onSave: () => Promise<boolean> | boolean;
};

/** Dedicated records tab. Navigation, save and delete belong to its workspace. */
export function SegmentNoteWorkspace({ segment, annotationCount, highlightSelections, pdfDocument,
  onModeChange, onDelete, onSave, ...draft }: Props) {
  const [deleteUid, setDeleteUid] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const { busy, dirty, noteText, sourceEntryId, workspaceRoot } = draft;
  const overLimit = getSegmentNoteValidation(getSegmentNoteVisibleText(noteText)).overLimit;
  return <aside className="flex h-full min-h-0 min-w-0 flex-col gap-2 overflow-hidden bg-card p-3">
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      <ReaderModeSwitch className="mr-auto" value="segment" onValueChange={onModeChange}
        items={[{ label: '片段笔记', value: 'segment' }, { label: '批注', value: 'annotation', badge: annotationCount || null }]} />
      {segment && <>
        <SegmentBookmarkButton segment={segment} disabled={busy || overLimit} beforeRemember={dirty ? onSave : undefined} />
        <ReadingExportButton entryId={sourceEntryId} workspaceRoot={workspaceRoot} compact preselectScope
          scope={{ kinds: ['segment_note'], segment_uids: [segment.uid, logicalSegmentUid(segment)] }}
          scopeLabel="导出当前片段笔记" disabled={busy || dirty || !hasNoteText(noteText)}
          disabledReason={dirty ? '请先保存片段笔记再导出' : busy ? '请等待保存完成' : '当前片段没有已保存笔记'} />
        {onDelete && <Button size="icon-xs" variant="ghost" title="删除片段笔记" aria-label="删除片段笔记" disabled={busy}
          className="text-muted-foreground hover:text-destructive" onClick={() => setDeleteUid(segment.uid)}>
          <Trash2 aria-hidden size={14} />
        </Button>}
        <Button size="sm" disabled={busy || !dirty || overLimit} onClick={() => void onSave()}>{busy ? '保存中…' : '保存'}</Button>
      </>}
    </div>
    {segment ? <>
      <Button variant="ghost" size="sm" className="w-full justify-start text-muted-foreground"
        aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
        {expanded ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
        {expanded ? '收起原文' : '查看原文'} · 第 {segment.page_idx + 1} 页 · {segmentTypeLabel(segment.segment_type)}
        <span className="min-w-0 truncate font-normal">{segment.text || segment.markdown}</span>
      </Button>
      {expanded && <div className="max-h-[40%] overflow-auto overscroll-contain">
        <SegmentSourceContextPreview defaultExpanded embeddedOriginal highlightSelections={highlightSelections}
          pdfDocument={pdfDocument} segment={segment} sourceEntryId={sourceEntryId} workspaceRoot={workspaceRoot} />
      </div>}
      <SegmentNoteEditor key={logicalSegmentUid(segment)} {...draft} segment={segment} />
      {onDelete && <DestructiveActionDialog open={deleteUid === segment.uid} title="删除片段笔记？"
        description="此操作会移除当前片段的笔记，无法撤销。" confirmLabel="删除"
        busy={busy} onCancel={() => setDeleteUid(null)}
        onConfirm={async () => { if (await onDelete()) setDeleteUid(null); }} />}
    </> : <ReaderEmptyState title="选择一个片段" icon={MousePointer2}
      description="从记录列表或阅读器选择片段后，即可编辑笔记。" />}
  </aside>;
}

import type { Editor } from '@tiptap/core';
import { useEffect, useRef, useState } from 'react';
import { pdfBlockDrag } from '@/shared/lib/pdfBlockDrag';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import { insertSegmentMention } from './useInlineSegmentContext';

function hasVisualDropTarget(segment: { asset_path?: string | null; bbox?: number[] | null; segment_type?: string | null }) {
  const assetPath = segment.asset_path?.trim();
  if (assetPath && assetPath !== 'images/' && assetPath !== 'images') return true;
  return (
    (segment.segment_type === 'figure' || segment.segment_type === 'table' || segment.segment_type === 'math') &&
    Boolean(segment.bbox)
  );
}

/** The composer document owns the attachment and its undo history, just like @ mentions. */
export function usePdfBlockComposerDrop(editor: Editor | null, entries: LibraryEntry[], workspaceRoot: string | null, disabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || !editor || disabled) { setActive(false); return; }
    const unregister = pdfBlockDrag.register({
      element,
      accepts: item => item.workspaceRoot === workspaceRoot && entries.some(entry => entry.id === item.entryId)
        && (Boolean((item.segment.markdown || item.segment.text)?.trim()) || hasVisualDropTarget(item.segment))
        && editor.isEditable,
      onDrop: item => {
        const entry = entries.find(entry => entry.id === item.entryId);
        if (!entry || !editor.isEditable) return;
        insertSegmentMention(editor, { id: `segment:${entry.id}:${item.segment.uid}`, kind: 'segment', entryId: entry.id,
          entryTitle: entry.title, segmentUid: item.segment.uid, segmentType: item.segment.segment_type,
          pageIdx: item.segment.page_idx, text: item.segment.markdown || item.segment.text });
        editor.commands.focus(undefined, { scrollIntoView: false });
      },
    });
    const update = () => setActive(pdfBlockDrag.isTargetActive(element));
    const unsubscribe = pdfBlockDrag.subscribe(update);
    update();
    return () => { unregister(); unsubscribe(); };
  }, [disabled, editor, entries, workspaceRoot]);
  return { ref, active };
}

import { useLayoutEffect, useMemo, useRef, type PointerEvent } from 'react';
import { hoverInteractionBlocked, useHoverDismiss } from '@/components/ui/hover-interactions';
import { SourceSnapshotPreview } from '@/shared/components/SourceSnapshotPreview';
import { alignSavedTranslation } from '../../translation/sentenceAlignment';
import { useRecordSentences } from './recordSentenceLink';

/** Keep the saved paragraph intact when the sentence boundaries are ambiguous. */
export function RecordTranslation({ source, translation, uid, entryId, workspaceRoot }: {
  source: string;
  translation: string;
  uid: string;
  entryId: string;
  workspaceRoot: string | null;
}) {
  const pairs = useMemo(() => alignSavedTranslation(source, translation), [source, translation]);
  const { register, record, focus, owner } = useRecordSentences(uid);
  const activeRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => register?.(uid, source, pairs), [register, uid, source, pairs]);
  useHoverDismiss(() => focus(null));
  useLayoutEffect(() => {
    const line = activeRef.current;
    const body = line?.closest<HTMLElement>('.block-note-body');
    if (!line || !body || record?.owner === owner || body.scrollHeight <= body.clientHeight) return;
    // Reveal only within the card. scrollIntoView would also move the reading viewport.
    const rect = line.getBoundingClientRect(), bounds = body.getBoundingClientRect();
    const offset = rect.top < bounds.top ? rect.top - bounds.top : Math.max(0, rect.bottom - bounds.bottom);
    if (offset && bounds.height) body.scrollTop += offset * body.offsetHeight / bounds.height;
  }, [record, owner]);
  const preview = (markdown: string) => <SourceSnapshotPreview markdown={markdown} allowScroll={false}
    compact flush sourceEntryId={entryId} workspaceRoot={workspaceRoot} />;
  if (!register || !pairs) return preview(translation);

  const highlight = (event: PointerEvent, index: number) => {
    if (event.buttons || event.pointerType === 'touch' ||
        (record?.owner === owner && record.active?.sourceStartIndex === index)) return;
    if (!hoverInteractionBlocked()) focus(index);
  };
  return <div className="grid min-w-0 gap-1" data-record-sentences>
    {pairs.map((pair, index) => (
      <div key={pair.id} tabIndex={0} role="group" aria-label={`译文第 ${index + 1} 句`}
        ref={record?.active === pair ? activeRef : undefined}
        data-highlighted={record?.active === pair || undefined}
        onPointerEnter={event => highlight(event, pair.sourceStartIndex)}
        onPointerMove={event => highlight(event, pair.sourceStartIndex)}
        onPointerLeave={() => focus(null)}
        onPointerCancel={() => focus(null)}
        onFocus={() => { if (!hoverInteractionBlocked()) focus(pair.sourceStartIndex); }}
        onBlur={() => focus(null)}
        className="-mx-1 min-w-0 select-text rounded-sm px-1 py-0.5 outline-none motion-safe:transition-colors focus-visible:ring-1 focus-visible:ring-ring data-[highlighted]:bg-primary/15 data-[highlighted]:ring-1 data-[highlighted]:ring-primary/35">
        {preview(pair.translation)}
      </div>
    ))}
  </div>;
}

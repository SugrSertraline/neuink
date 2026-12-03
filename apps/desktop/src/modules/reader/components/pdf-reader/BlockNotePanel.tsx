import { useState, type ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { SourceSnapshotPreview } from '@/shared/components/SourceSnapshotPreview';
import { SegmentNoteEditor } from './SegmentNoteEditor';

type Props = ComponentProps<typeof SegmentNoteEditor> & { textScale?: number };

/** The parent owns the draft and persistence; this view owns only presentation mode. */
export function BlockNotePanel(props: Props) {
  return <BlockNoteContent key={`${props.sourceEntryId}:${props.segment?.uid ?? ''}`} {...props} />;
}

function BlockNoteContent(props: Props) {
  const [editing, setEditing] = useState(false);
  const [original, setOriginal] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  if (editing) return <div className="flex h-full min-h-0 flex-col">
    <div className="flex shrink-0 items-center justify-end gap-2 border-b px-3 py-1">
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
      <Button size="sm" variant="ghost" disabled={props.busy || saving} onClick={() => {
        props.onNoteTextChange(original); setEditing(false); setError('');
      }}>取消编辑</Button>
    </div>
    <div className="min-h-0 flex-1"><SegmentNoteEditor {...props} busy={props.busy || saving} onSave={async () => {
      setSaving(true); setError('');
      try {
        const result = await props.onSave();
        if (result === true) setEditing(false);
        else if (result === false) setError('保存未完成，编辑内容已保留');
        return result === true;
      } catch {
        setError('保存失败，编辑内容已保留'); return false;
      } finally { setSaving(false); }
    }} /></div>
  </div>;
  return <aside className="flex h-full min-h-0 flex-col bg-card text-card-foreground" data-block-note-mode="preview">
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
      <span className="text-xs text-muted-foreground">第 {(props.segment?.page_idx ?? 0) + 1} 页{props.dirty ? ' · 未保存草稿' : ''}</span>
      <div className="flex items-center gap-1">
        {props.showModeSwitch !== false && <Button size="sm" variant="ghost" onClick={() => props.onModeChange('annotation')}>批注{props.annotationCount ? ` (${props.annotationCount})` : ''}</Button>}
        <Button size="sm" variant="outline" disabled={!props.segment || props.busy} onClick={() => {
          setOriginal(props.noteText); setEditing(true);
        }}>编辑</Button>
        {props.showCloseButton !== false && <Button size="sm" variant="ghost" onClick={props.onClose}>关闭</Button>}
      </div>
    </div>
    <div className="block-note-body min-h-0 flex-1 overflow-auto overscroll-contain px-4 py-3" style={{ fontSize: `${Math.max(12, Math.min(24, 14 * (props.textScale ?? 1)))}px`, lineHeight: 1.75 }}>
      {props.noteText.trim() ? <SourceSnapshotPreview markdown={props.noteText} allowScroll={false} compact
        sourceEntryId={props.sourceEntryId} workspaceRoot={props.workspaceRoot} />
        : <p className="text-sm text-muted-foreground">暂无笔记，点击“编辑”添加内容。</p>}
    </div>
  </aside>;
}

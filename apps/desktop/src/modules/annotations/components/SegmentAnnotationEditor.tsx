import {
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useEditRecovery } from '@/shared/hooks/useEditRecovery';
import { checkpointEditRecovery, recoveryDraftKey } from '@/shared/lib/editRecovery';
import { EditRecoveryNotice } from '@/shared/components/EditRecoveryNotice';
import { DestructiveActionDialog } from '@/shared/components/DestructiveActionDialog';
import { AnnotationTypeBadge, ImportanceBadge, ImportanceRating, annotationDisplayLabel } from './AnnotationIndicators';
import { cn } from "@/lib/utils";
import { annotationPaperProps } from '../annotationPaper';
import { pageLabel } from "@/shared/lib/uiTerminology";
import type {
  Annotation,
  AnnotationId,
  AnnotationImportance,
  SourceSegment,
} from "@/shared/types/domain";

import {
  ANNOTATION_TYPES,
  annotationImportanceRank,
  getAnnotationTypeDefinition,
} from "../annotationRegistry";
import { segmentTypeLabel } from "../../reader/components/pdf-reader/readerUtils";
import { ReadingExportButton } from '../../reader/export/ReadingExportButton';
import { RecordEditorDialog } from "../../reader/components/pdf-reader/RecordEditorDialog";
import { SegmentSourceContextPreview } from "../../reader/components/pdf-reader/SegmentSourceContextPreview";
import {
  registerSegmentEditorCloseHandler,
  setSegmentEditorDirty,
} from "../../reader/components/segmentEditorDirtyRegistry";
import {
  ReaderEmptyState,
  ReaderModeSwitch,
} from "../../reader/components/ReaderSurfacePrimitives";

type EditorMode = "idle" | "create" | "edit";

type AnnotationDraft = {
  annotationId: AnnotationId | null;
  content: string;
  importance: AnnotationImportance;
  kind: string;
};

export function SegmentAnnotationEditor({
  dialogMode = false,
  compact = false,
  annotations,
  busy: externalBusy,
  className,
  draftScopeKey,
  onClose,
  onDelete,
  onModeChange,
  onSave,
  onSelectAnnotation,
  pdfDocument,
  relatedSegmentUids,
  selectedAnnotationId: focusedAnnotationId,
  showCloseButton = true,
  showModeSwitch = !compact,
  sourceInitiallyExpanded = false,
  segment,
  segments,
  sourceEntryId,
  workspaceRoot,
}: {
  dialogMode?: boolean;
  compact?: boolean;
  showModeSwitch?: boolean;
  annotations: Annotation[];
  busy: boolean;
  className?: string;
  draftScopeKey?: string;
  onClose: () => void;
  onDelete: (annotationId: AnnotationId) => void;
  onModeChange: (mode: "segment" | "annotation") => void;
  onSave: (draft: {
    annotationId?: AnnotationId | null;
    content: string;
    importance: AnnotationImportance;
    kind: string;
    segmentUid: string;
  }) => Promise<unknown> | unknown;
  onSelectAnnotation?: (annotation: Annotation) => void;
  pdfDocument?: PDFDocumentProxy | null;
  relatedSegmentUids?: string[];
  selectedAnnotationId?: AnnotationId | null;
  showCloseButton?: boolean;
  sourceInitiallyExpanded?: boolean;
  segment: SourceSegment | null;
  segments: SourceSegment[];
  sourceEntryId: string;
  workspaceRoot: string | null;
}) {
  const ownerId = `segment-annotation:${useId()}`;
  const editorElement = useRef<HTMLElement | null>(null);
  const [editorMode, setEditorMode] = useState<EditorMode>(dialogMode && !focusedAnnotationId ? "create" : "idle");
  const [selectedAnnotationId, setSelectedAnnotationId] =
    useState<AnnotationId | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Annotation | null>(null);
  const [draft, setDraft] = useState<AnnotationDraft>(emptyDraft());
  const [savingDraft, setSavingDraft] = useState(false);
  const savingRef = useRef(false);
  const dirtyRef = useRef(false);
  const liveDraft = useRef({ segmentUid: segment?.uid, draft });
  liveDraft.current = { segmentUid: segment?.uid, draft };
  const busy = externalBusy || savingDraft;
  const appliedFocusedAnnotationIdRef = useRef<AnnotationId | null>(null);
  const pendingSaveRef = useRef<{
    annotationId: AnnotationId | null;
    content: string;
    kind: string;
    importance: AnnotationImportance;
    existingIds: AnnotationId[];
    segmentUid: string;
  } | null>(null);

  const segmentByUid = useMemo(
    () => new Map(segments.map((item) => [item.uid, item])),
    [segments],
  );
  const currentSegmentUid = segment?.uid ?? null;
  const currentSegmentUids = useMemo(
    () => new Set(relatedSegmentUids ?? (currentSegmentUid ? [currentSegmentUid] : [])),
    [currentSegmentUid, relatedSegmentUids],
  );
  const currentSegmentAnnotations = useMemo(
    () =>
      annotations
        .filter((annotation) => currentSegmentUids.has(annotation.segment_uid))
        .sort(compareAnnotations),
    [annotations, currentSegmentUids],
  );
  const selectedAnnotation = selectedAnnotationId
    ? (currentSegmentAnnotations.find(
        (annotation) => annotation.annotation_id === selectedAnnotationId,
      ) ?? null)
    : null;
  const highlightSelections = useMemo(
    () => currentSegmentAnnotations.flatMap((annotation) =>
      annotation.text_selection ? [annotation.text_selection] : []
    ),
    [currentSegmentAnnotations]
  );
  const editingAnnotation = editorMode === "edit" ? selectedAnnotation : null;

  useEffect(() => {
    appliedFocusedAnnotationIdRef.current = null;
    pendingSaveRef.current = null;
    setEditorMode(dialogMode && !focusedAnnotationId ? "create" : "idle");
    setSelectedAnnotationId(null);
    setDeleteTarget(null);
    setDraft(emptyDraft());
  }, [currentSegmentUid, dialogMode]);

  useEffect(() => {
    if (!segment || dirtyRef.current || savingRef.current) {
      return;
    }

    if (
      focusedAnnotationId &&
      appliedFocusedAnnotationIdRef.current !== focusedAnnotationId
    ) {
      const focusedAnnotation = currentSegmentAnnotations.find(
        (annotation) => annotation.annotation_id === focusedAnnotationId,
      );
      if (focusedAnnotation) {
        appliedFocusedAnnotationIdRef.current = focusedAnnotationId;
        setSelectedAnnotationId(focusedAnnotation.annotation_id);
        setEditorMode(dialogMode ? "edit" : "idle");
        setDraft(dialogMode ? draftFromAnnotation(focusedAnnotation) : emptyDraft());
      }
    }
  }, [currentSegmentAnnotations, focusedAnnotationId, segment, dialogMode]);

  useEffect(() => {
    if (dirtyRef.current || savingRef.current || !selectedAnnotationId || currentSegmentAnnotations.length === 0) {
      return;
    }

    const currentSelection = currentSegmentAnnotations.find(
      (annotation) => annotation.annotation_id === selectedAnnotationId,
    );
    if (!currentSelection) {
      setSelectedAnnotationId(
        currentSegmentAnnotations[0]?.annotation_id ?? null,
      );
      if (editorMode === "edit") {
        setEditorMode("idle");
        setDraft(emptyDraft());
      }
    }
  }, [currentSegmentAnnotations, editorMode, selectedAnnotationId]);

  useEffect(() => {
    const pendingSave = pendingSaveRef.current;
    if (
      busy ||
      !segment ||
      !pendingSave ||
      pendingSave.segmentUid !== currentSegmentUid
    ) {
      return;
    }

    // This is selection synchronization only, and only after a confirmed save.
    const savedAnnotation = currentSegmentAnnotations.find((annotation) =>
      annotation.content.trim() === pendingSave.content &&
      annotation.kind === pendingSave.kind && annotation.importance === pendingSave.importance &&
      (pendingSave.annotationId ? annotation.annotation_id === pendingSave.annotationId : !pendingSave.existingIds.includes(annotation.annotation_id))
    );

    if (savedAnnotation) {
      pendingSaveRef.current = null;
      setSelectedAnnotationId(savedAnnotation.annotation_id);
    }
  }, [busy, currentSegmentAnnotations, currentSegmentUid, segment]);

  const dirty = useMemo(() => {
    if (editorMode === "idle") {
      return false;
    }
    const baseline = editingAnnotation
      ? draftFromAnnotation(editingAnnotation)
      : emptyDraft();
    return JSON.stringify(baseline) !== JSON.stringify(draft);
  }, [draft, editingAnnotation, editorMode]);
  dirtyRef.current = dirty || savingDraft;
  const recovery = useEditRecovery({ root: workspaceRoot, dirty, ready: Boolean(segment) && !busy,
    draft: segment ? { key: recoveryDraftKey('annotation', sourceEntryId, draftScopeKey ?? '', segment.uid), kind: 'annotation',
      ownerId: sourceEntryId, targetId: segment.uid, scopeKey: draftScopeKey ?? `segment-records:${sourceEntryId}`,
      label: `批注 · 第 ${segment.page_idx + 1} 页`, payload: { ...draft, baseline: editingAnnotation ? draftFromAnnotation(editingAnnotation) : null } } : null,
    restore: saved => {
      const value = saved.payload;
      if (typeof value.content !== 'string' || typeof value.kind !== 'string' || !['normal', 'important', 'core'].includes(String(value.importance))) throw new Error('Invalid annotation');
      const annotationId = typeof value.annotationId === 'string' ? value.annotationId : null;
      if (annotationId) {
        const current = currentSegmentAnnotations.find(item => item.annotation_id === annotationId);
        if (!current || JSON.stringify(draftFromAnnotation(current)) !== JSON.stringify(value.baseline)) throw new Error('Annotation has changed');
      }
      setSelectedAnnotationId(annotationId);
      setEditorMode(annotationId ? 'edit' : 'create');
      setDraft({ annotationId, content: value.content, kind: value.kind, importance: value.importance as AnnotationImportance });
    } });

  const canSave = Boolean(
    segment && draft.kind.trim() && draft.content.trim() && dirty,
  );
  const latestRelatedSegment = selectedAnnotation
    ? (segmentByUid.get(selectedAnnotation.segment_uid) ?? segment)
    : segment;
  const startNewAnnotation = () => {
    if (recovery.pending || recovery.loading) return;
    pendingSaveRef.current = null;
    setEditorMode("create");
    setSelectedAnnotationId(null);
    setDraft(emptyDraft());
  };

  const startEditAnnotation = (annotation: Annotation) => {
    if (recovery.pending || recovery.loading) return;
    pendingSaveRef.current = null;
    setSelectedAnnotationId(annotation.annotation_id);
    setEditorMode("edit");
    setDraft(draftFromAnnotation(annotation));
  };

  const cancelEditing = () => {
    recovery.discard();
    pendingSaveRef.current = null;
    setEditorMode("idle");
    setDraft(emptyDraft());
  };

  const saveDraft = async () => {
    if (busy || savingRef.current) return false;
    if (!segment || !canSave) {
      return !dirty;
    }

    const savedSnapshot = {
      annotationId: draft.annotationId,
      content: draft.content.trim(),
      kind: draft.kind,
      importance: draft.importance,
      existingIds: currentSegmentAnnotations.map(
        (annotation) => annotation.annotation_id,
      ),
      segmentUid: segment.uid,
    };
    savingRef.current = true;
    setSavingDraft(true);
    try {
      const result = await onSave({
        annotationId: draft.annotationId,
        content: draft.content,
        importance: draft.importance,
        kind: draft.kind,
        segmentUid: segment.uid,
      });
      const saved = result !== false && result !== null;
      if (!saved || liveDraft.current.segmentUid !== segment.uid || liveDraft.current.draft !== draft) return false;
      pendingSaveRef.current = savedSnapshot;
      dirtyRef.current = false;
      if (draftScopeKey) setSegmentEditorDirty(draftScopeKey, ownerId, false);
      setEditorMode("idle");
      setDraft(emptyDraft());
      return true;
    } catch {
      pendingSaveRef.current = null;
      return false;
    } finally {
      savingRef.current = false;
      setSavingDraft(false);
    }
  };

  useEffect(() => {
    if (!draftScopeKey) return;
    setSegmentEditorDirty(draftScopeKey, ownerId, dirty || savingDraft);
    return () => setSegmentEditorDirty(draftScopeKey, ownerId, false);
  }, [dirty, savingDraft, draftScopeKey, ownerId]);

  useEffect(() => {
    if (!draftScopeKey) return;
    return registerSegmentEditorCloseHandler(draftScopeKey, ownerId, {
      label: () => `批注${segment ? ` · 第 ${segment.page_idx + 1} 页` : ''}`,
      reveal: () => { editorElement.current?.scrollIntoView({ block: 'nearest' }); editorElement.current?.querySelector('textarea')?.focus(); },
      recovery: () => recovery.reference,
      isBusy: () => savingRef.current,
      checkpoint: () => {
        if (recovery.reference && segment && dirtyRef.current) checkpointEditRecovery(recovery.reference.root, {
          key: recovery.reference.key, kind: 'annotation', ownerId: sourceEntryId, targetId: segment.uid, scopeKey: draftScopeKey,
          label: `批注 · 第 ${segment.page_idx + 1} 页`, payload: { ...liveDraft.current.draft, baseline: editingAnnotation ? draftFromAnnotation(editingAnnotation) : null } });
      },
      discard: cancelEditing,
      save: saveDraft,
      isDirty: () => dirtyRef.current || savingRef.current,
    });
  }, [draftScopeKey, ownerId, saveDraft]);

  const remove = (target: Annotation, confirmed = false) => {
    if (busy || savingRef.current) return;
    if (!confirmed && dirty && (dialogMode || draft.annotationId === target.annotation_id)) {
      setDeleteTarget(target);
      return;
    }
    onDelete(target.annotation_id);
    if (selectedAnnotationId === target.annotation_id) setSelectedAnnotationId(null);
    if (draft.annotationId === target.annotation_id) {
      setEditorMode("idle");
      setDraft(emptyDraft());
    }
    setDeleteTarget(null);
    if (dialogMode) onClose();
  };

  const content = (
    <aside ref={editorElement} data-compact-annotation={compact || undefined} data-guide={segment ? 'annotation-editor' : undefined} className={cn(
      "grid min-h-0 min-w-0 max-w-full grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden border-l bg-card",
      dialogMode && "h-full border-l-0", className,
    )}>
      <div className={cn("min-w-0 border-b bg-muted/40 px-3 py-2", dialogMode && "pr-12")}>
        <EditRecoveryNotice recovery={recovery} />
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{dialogMode ? (focusedAnnotationId ? "编辑批注" : "新增批注") : compact ? "当前批注" : "当前片段批注"}</div>
            <div className="mt-0.5 truncate text-xs text-muted-foreground">
              {segment
                ? `${segmentTypeLabel(segment.segment_type)} · ${pageLabel(segment.page_idx)}`
                : "先选择一个 PDF 片段"}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {!dialogMode && <ReadingExportButton entryId={sourceEntryId} workspaceRoot={workspaceRoot} compact
              scope={{ kinds: ['annotation'], item_ids: currentSegmentAnnotations.map((item) => `annotation:${item.annotation_id}`) }}
              scopeLabel="导出当前片段批注" disabled={busy || dirty || !segment || currentSegmentAnnotations.length === 0}
              disabledReason={dirty ? '请先保存批注再导出' : busy ? '请等待保存完成' : '当前片段没有已保存批注'} preselectScope />}
            {busy ? <Badge variant="outline">保存中</Badge> : null}
            {!busy && dirty ? <Badge variant="secondary">未保存</Badge> : null}
            {!dialogMode && !busy && !dirty ? (
              <Badge variant="outline">
                {currentSegmentAnnotations.length} 条
              </Badge>
            ) : null}
            {showCloseButton ? (
              <Button
                size="icon-xs"
                title="关闭批注面板"
                type="button"
                variant="ghost"
                onClick={onClose}
              >
                <X size={14} aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </div>

        {showModeSwitch && <ReaderModeSwitch
          className="mt-2"
          items={[
            { label: "片段笔记", value: "segment" },
            {
              badge: currentSegmentAnnotations.length || null,
              label: "批注",
              value: "annotation",
            },
          ]}
          value="annotation"
          onValueChange={(mode) => {
            if (!dirty) onModeChange(mode);
          }}
        />}
      </div>

      <div className="min-h-0 min-w-0 overflow-auto p-3">
        {!segment ? (
          <ReaderEmptyState
            className="min-h-full"
            description="在 PDF 或重排视图中选择原文片段后，可以创建片段批注或选区批注。"
            title="选择一个片段"
          />
        ) : editorMode === "idle" ? (
          <div className={cn("grid min-h-full min-w-0 gap-2", compact ? "grid-rows-[auto_minmax(0,1fr)]" : "grid-rows-[auto_auto_minmax(0,1fr)]")}>
            {!compact && <SegmentSourceContextPreview
              defaultExpanded={sourceInitiallyExpanded}
              highlightSelections={highlightSelections}
              pdfDocument={pdfDocument}
              segment={segment}
              sourceEntryId={sourceEntryId}
              workspaceRoot={workspaceRoot}
            />}

            <div className="flex min-h-8 items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">已有批注</span>
                <span>{currentSegmentAnnotations.length}</span>
              </div>
              <Button
                disabled={busy}
                size="sm"
                type="button"
                onClick={startNewAnnotation}
              >
                <Plus size={14} aria-hidden="true" />
                新建
              </Button>
            </div>

            <section className="grid min-h-0 overflow-hidden rounded-md border bg-white">
              <div className="min-h-0 overflow-auto p-2">
                {currentSegmentAnnotations.length === 0 ? (
                  <div className="grid h-full place-items-center rounded-md border border-dashed bg-muted/20 px-4 py-10 text-center">
                    <div className="grid gap-2">
                      <div className="text-sm font-medium text-foreground">
                        当前片段还没有批注
                      </div>
                      <div className="text-xs text-muted-foreground">
                        点击右上角的新建按钮后再填写内容。
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-2">
                    {(compact ? currentSegmentAnnotations.filter(annotation => annotation.annotation_id === (selectedAnnotationId ?? focusedAnnotationId ?? currentSegmentAnnotations[0]?.annotation_id)) : currentSegmentAnnotations).map((annotation) => {
                      const isSelected =
                        selectedAnnotationId === annotation.annotation_id;
                      return (
                        <AnnotationCard
                          annotation={annotation}
                          key={annotation.annotation_id}
                          selected={isSelected}
                          onDelete={() => remove(annotation)}
                          onEdit={() => startEditAnnotation(annotation)}
                          onSelect={() => {
                            setSelectedAnnotationId(annotation.annotation_id);
                            onSelectAnnotation?.(annotation);
                          }}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>
        ) : (
          <div className={cn("grid min-h-full min-w-0 gap-2", compact ? "grid-rows-[minmax(0,1fr)]" : "grid-rows-[auto_minmax(0,1fr)]")}>
            {!compact && <SegmentSourceContextPreview
              defaultExpanded={sourceInitiallyExpanded}
              highlightSelections={highlightSelections}
              pdfDocument={pdfDocument}
              segment={segment}
              sourceEntryId={sourceEntryId}
              workspaceRoot={workspaceRoot}
            />}
              <AnnotationForm
                busy={busy || recovery.loading || Boolean(recovery.pending)}
                draft={draft}
                paperProps={annotationPaperProps(editingAnnotation ?? draft)}
                mode={editorMode}
                selectionScoped={Boolean(editingAnnotation?.text_selection)}
                quote={dialogMode ? editingAnnotation?.text_selection?.text : undefined}
              onCancel={dialogMode ? undefined : cancelEditing}
              onDelete={
                editingAnnotation
                  ? () => remove(editingAnnotation)
                  : undefined
              }
              onDraftChange={setDraft}
            />
          </div>
        )}
      </div>

      {!dialogMode && <div className="flex min-w-0 items-center justify-between gap-2 border-t bg-muted/30 px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {editorMode === "create"
            ? "正在创建当前片段的新批注"
            : editorMode === "edit"
              ? latestRelatedSegment
                ? `编辑中 · ${segmentTypeLabel(latestRelatedSegment.segment_type)} · ${pageLabel(
                    latestRelatedSegment.page_idx,
                  )}`
                : editingAnnotation?.text_selection
                  ? "正在编辑选区批注"
                  : "正在编辑片段批注"
              : segment
                ? `当前片段共有 ${currentSegmentAnnotations.length} 条批注`
                : "在 PDF 中选中片段后即可创建批注"}
        </span>

        {editorMode === "idle" ? null : (
          <div className="flex items-center gap-2">
            <Button
              disabled={!canSave || busy || !segment}
              size="sm"
              type="button"
              onClick={() => void saveDraft()}
            >
              {busy ? (
                <Loader2
                  className="animate-spin"
                  size={14}
                  aria-hidden="true"
                />
              ) : null}
              {draft.annotationId ? "保存" : "创建"}
            </Button>
          </div>
        )}
      </div>}

      <DestructiveActionDialog open={Boolean(deleteTarget)} title="删除批注" busy={busy}
        description="删除会丢弃尚未保存的修改。撤销只能恢复上次保存的内容。"
        subject={deleteTarget?.content.slice(0, 120) || "这条批注将被删除。"}
        confirmLabel="删除" onConfirm={() => { if (deleteTarget) remove(deleteTarget, true); }} onCancel={() => setDeleteTarget(null)} />
    </aside>
  );
  if (!dialogMode) return content;
  return <RecordEditorDialog title={focusedAnnotationId ? "编辑批注" : "新增批注"}
    dirty={dirty} busy={busy} onClose={onClose}
    onDiscard={() => { cancelEditing(); onClose(); }}
    onSave={async () => {
      if (!canSave || recovery.pending || recovery.loading || !await saveDraft()) return false;
      onClose();
      return true;
    }}>
    {content}
  </RecordEditorDialog>;
}

function AnnotationCard({
  annotation,
  selected,
  onDelete,
  onEdit,
  onSelect,
}: {
  annotation: Annotation;
  selected: boolean;
  onDelete: () => void;
  onEdit: () => void;
  onSelect: () => void;
}) {
  return (
    <div
      aria-pressed={selected}
      {...annotationPaperProps(annotation)}
      className={cn(
        "grid w-full gap-2 rounded-md border bg-white px-3 py-3 text-left transition-colors hover:border-primary/30 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected && "border-primary/35 bg-primary/5",
      )}
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Delete" && !event.repeat) {
          event.preventDefault();
          event.stopPropagation();
          onDelete();
          return;
        }
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onSelect();
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <AnnotationTypeBadge label={annotationDisplayLabel(annotation)} />
          <ImportanceBadge importance={annotation.importance} />
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            size="icon-xs"
            title="编辑批注"
            type="button"
            variant="ghost"
            onClick={(event) => {
              event.stopPropagation();
              onEdit();
            }}
          >
            <Pencil size={13} aria-hidden="true" />
          </Button>
          <Button
            className="text-muted-foreground hover:text-destructive"
            size="icon-xs"
            title="删除批注" aria-label="删除批注"
            type="button"
            variant="ghost"
            onClick={(event) => {
              event.stopPropagation();
              onDelete();
            }}
          >
            <Trash2 size={13} aria-hidden="true" />
          </Button>
        </div>
      </div>
      <div className="line-clamp-4 text-sm leading-6 text-foreground">
        {annotation.content}
      </div>
      {annotation.text_selection?.text ? (
        <div className="line-clamp-3 rounded border-l-2 border-warning-border bg-warning-surface px-2 py-1 text-xs leading-5 text-muted-foreground">
          “{annotation.text_selection.text}”
        </div>
      ) : null}
      <div className="text-[11px] text-muted-foreground">
        {formatUpdatedAt(annotation.updated_at)}
      </div>
    </div>
  );
}

function AnnotationForm({
  busy,
  draft,
  paperProps,
  mode,
  selectionScoped,
  quote,
  onCancel,
  onDelete,
  onDraftChange,
}: {
  busy: boolean;
  draft: AnnotationDraft;
  paperProps: ReturnType<typeof annotationPaperProps>;
  mode: Exclude<EditorMode, "idle">;
  selectionScoped: boolean;
  quote?: string;
  onCancel?: () => void;
  onDelete?: () => void;
  onDraftChange: (
    draft: AnnotationDraft | ((current: AnnotationDraft) => AnnotationDraft),
  ) => void;
}) {
  const selectedType = getAnnotationTypeDefinition(draft.kind);

  return (
    <section {...paperProps} className="grid min-h-full grid-rows-[auto_auto_minmax(0,1fr)] gap-3 rounded-md border bg-card p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {quote ? <blockquote className="line-clamp-3 border-l-2 border-primary/40 pl-3 text-sm leading-6 text-muted-foreground">
            {quote}
          </blockquote> : onCancel ? <><div className="text-sm font-semibold text-foreground">
            {mode === "create"
              ? "新建片段批注"
              : selectionScoped
                ? "编辑选区批注"
                : "编辑片段批注"}
          </div>
          <div className="mt-1 text-xs leading-5 text-muted-foreground">
            {selectionScoped
              ? "这条批注作用于选中的文字，可补充说明、类型和重要性。"
              : "这条批注作用于整个片段。先选类型和重要性，再写批注正文。"}
          </div></> : <span className="text-xs text-muted-foreground">整段批注</span>}
        </div>
        <div className="flex items-center gap-1">
          {onDelete ? (
            <Button
              className="text-muted-foreground hover:text-destructive"
              disabled={busy}
              size="icon-sm"
              title="删除批注" aria-label="删除批注"
              type="button"
              variant="ghost"
              onClick={onDelete}
            >
              <Trash2 size={14} aria-hidden="true" />
            </Button>
          ) : null}
          {onCancel && <Button
            disabled={busy}
            size="icon-sm"
            title="取消"
            type="button"
            variant="ghost"
            onClick={onCancel}
          >
            <X size={14} aria-hidden="true" />
          </Button>}
        </div>
      </div>

      <div className="grid gap-3">
        <div className="grid gap-1.5">
          <div className="text-xs font-medium text-muted-foreground">
            批注类型
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ANNOTATION_TYPES.map((item) => {
              const selected = draft.kind === item.id;
              return (
                <button
                  className={cn(
                    "rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors hover:border-primary/35 hover:bg-primary/5",
                    selected
                      ? "border-primary/45 bg-primary/10 text-primary"
                      : "border-border bg-muted/20 text-foreground",
                  )}
                  key={item.id}
                  disabled={busy}
                  aria-pressed={selected}
                  title={item.description}
                  type="button"
                  onClick={() =>
                    onDraftChange((current) => ({ ...current, kind: item.id }))
                  }
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-1.5">
          <div className="text-xs font-medium text-muted-foreground">
            重要性
          </div>
          <ImportanceRating disabled={busy}
            value={draft.importance}
            onChange={(importance) =>
              !busy && onDraftChange((current) => ({ ...current, importance }))
            }
          />
        </div>

        <div className="rounded-md bg-muted/30 px-2.5 py-2 text-[11px] leading-5 text-muted-foreground">
          {selectedType?.description ?? "为这个片段写一条清晰、结构化的批注。"}
        </div>
      </div>

      <label className="grid min-h-0 gap-1 text-xs text-muted-foreground">
        <span>批注内容</span>
        <Textarea
          className="min-h-[220px] resize-y px-3 text-sm leading-6"
          disabled={busy}
          placeholder="写下你对这个片段的理解、问题、方法亮点或后续动作..."
          value={draft.content}
          onChange={(event) =>
            onDraftChange((current) => ({
              ...current,
              content: event.target.value,
            }))
          }
        />
      </label>
    </section>
  );
}

function compareAnnotations(left: Annotation, right: Annotation) {
  return (
    annotationImportanceRank(right.importance) -
      annotationImportanceRank(left.importance) ||
    right.updated_at.localeCompare(left.updated_at)
  );
}

function draftFromAnnotation(annotation: Annotation): AnnotationDraft {
  return {
    annotationId: annotation.annotation_id,
    content: annotation.content,
    importance: annotation.importance,
    kind: annotation.kind,
  };
}

function emptyDraft(): AnnotationDraft {
  return {
    annotationId: null,
    content: "",
    importance: "normal",
    kind: ANNOTATION_TYPES[0]?.id ?? "",
  };
}

function formatUpdatedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString(undefined, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

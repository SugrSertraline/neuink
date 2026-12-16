
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import type { ScopeSnapshot } from '@/shared/ipc/assistantApi';
import type { AssistantContextItem } from '@/shared/types/assistant';

export type EntryContextTarget = {
  contentId?: string;
  contentKind?: 'entry' | 'note' | 'overview' | 'pdf' | 'reflow';
  contentTitle?: string;
  entry: LibraryEntry;
};

export function scopeLabel(scope: ScopeSnapshot) {
  if (scope.tag_names.length > 0) {
    return `Tag scope: ${scope.tag_names.join(' / ')}`;
  }
  if (scope.entry_titles.length === 1) {
    return `Entry: ${scope.entry_titles[0]}`;
  }
  return `Parsed entries: ${scope.entry_titles.length}`;
}

export function entryContentTargets(entry: LibraryEntry): EntryContextTarget[] {
  const targets: EntryContextTarget[] = [
    {
      contentKind: 'entry',
      contentTitle: 'Overall',
      entry
    }
  ];
  if (entry.pdfFileName) {
    targets.push({
      contentId: 'pdf',
      contentKind: 'pdf',
      contentTitle: 'PDF',
      entry
    });
  }
  for (const content of entry.contents) {
    if (content.kind !== 'note') {
      continue;
    }
    targets.push({
      contentId: content.note_id,
      contentKind: 'note',
      contentTitle: content.title,
      entry
    });
  }
  return targets;
}

export function entryMarkdownTargets(entry: LibraryEntry): EntryContextTarget[] {
  const targets: EntryContextTarget[] = [];
  if (entry.pdfFileName) {
    targets.push({
      contentId: 'pdf',
      contentKind: 'pdf',
      contentTitle: 'PDF',
      entry
    });
  }
  for (const content of entry.contents) {
    if (content.kind !== 'note') {
      continue;
    }
    targets.push({
      contentId: content.note_id,
      contentKind: 'note',
      contentTitle: content.title,
      entry
    });
  }
  return targets;
}

export function targetContextItemId(target: EntryContextTarget) {
  const kind = target.contentKind ?? 'entry';
  return kind === 'entry'
    ? `entry:${target.entry.id}`
    : `entry:${target.entry.id}:${kind}:${target.contentId ?? kind}`;
}

export function segmentKindLabel(segmentType: string | null | undefined) {
  switch (segmentType) {
    case 'figure':
      return '图';
    case 'table':
      return '表';
    case 'math':
      return '公式';
    default:
      return '片段';
  }
}

export function isSegmentPlaceholderText(text: string | null | undefined) {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return true;
  if (
    trimmed === '[Figure]' ||
    trimmed === '[Table]' ||
    trimmed === '[Equation]' ||
    trimmed === '[Code]' ||
    trimmed === '[Page Number]'
  ) {
    return true;
  }
  const normalized = trimmed.replace(/\\/g, '/');
  return (normalized.startsWith('images/') || normalized.startsWith('./images/')) && !/\s/.test(normalized);
}

export function contextItemChipTitle(item: AssistantContextItem) {
  if (item.kind !== 'entry') {
    if (isSegmentPlaceholderText(item.text)) {
      return item.segmentType ? `${segmentKindLabel(item.segmentType)} · p.${item.pageIdx + 1}` : compactText(item.segmentUid, 24);
    }
    return compactText(item.text, 24);
  }
  if (item.contentKind === 'note') {
    return compactText(item.contentTitle ?? item.entryTitle, 24);
  }
  return compactText(item.entryTitle, 24);
}

export function compactText(text: string, maxLength = 72) {
  const compacted = text.replace(/\s+/g, ' ').trim();
  return compacted.length > maxLength ? `${compacted.slice(0, Math.max(0, maxLength - 1))}…` : compacted;
}

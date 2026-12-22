import { useEffect, useMemo, useRef, useState } from 'react';
import { updateEntryField, type FieldDefinition } from '@/shared/ipc/fieldDefinitionsApi';
import { useVenueRatings } from '@/modules/reader/components/useVenueRatings';
import type { FieldSuggestion } from './aiFieldCompletion';
import type { LibraryEntry } from './LibrarySidebar';
import type { EntryFieldDraft } from './EntryFieldsEditor';
import { displayFieldValue, isRatingField, venueField } from './venueRatings';

const identity = [venueField, '出版类型', 'ISSN'];
const isVenueIdentity = (name: string) => identity.includes(name);
const isOfficialRating = (d: FieldDefinition) =>
  isRatingField(d) && ['CCF 等级', 'JCR 分区', '收录情况'].includes(d.name);

function compatible(row: FieldSuggestion, value: (name: string) => string) {
  const year = value('评价年份');
  const source = value('评价来源');
  return !!row.year && (!year || year === row.year) && (!source || source.includes(row.source));
}

function signature(fields: EntryFieldDraft[]) {
  return JSON.stringify(identity.map(key => fields.find(f => f.key === key)?.value.trim() ?? ''));
}

// Track only values supplied by this draft so an edit to the venue can undo them
// without touching imported fields, previous saves or the user's overrides.
export function useVenueDraft(root: string | null | undefined, definitions: FieldDefinition[], fields: EntryFieldDraft[],
  commit: (next: EntryFieldDraft[]) => void, disabled: boolean) {
  const [edited, setEdited] = useState('');
  const automatic = useRef(new Map<string, string>());
  const manual = useRef(new Set<string>());
  const result = useRef<FieldSuggestion[]>();
  const targets = useMemo(() => definitions.filter(isOfficialRating), [definitions]);
  const value = (key: string) => fields.find(f => f.key === key)?.value.trim() ?? '';
  const venue = value(venueField);
  const key = signature(fields);
  const enabled = !!root && !disabled && edited === key && !!venue &&
    definitions.some(d => d.name === venueField && !d.hidden) && targets.length > 0;
  const { checking, review } = useVenueRatings('draft:' + root, root ?? '', venue, targets, undefined, enabled,
    { type: value('出版类型'), issn: value('ISSN') }, false);
  useEffect(() => {
    if (disabled || edited !== key) {
      automatic.current.clear(); manual.current.clear(); result.current = undefined;
      if (edited) setEdited('');
    }
  }, [disabled, key, edited]);
  useEffect(() => {
    if (!enabled || !review || result.current === review.rows) return;
    result.current = review.rows;
    const next = [...fields];
    for (const row of review.rows) {
      if (!compatible(row, value) || !targets.some(d => d.name === row.name) || manual.current.has(row.name)) continue;
      const index = next.findIndex(f => f.key === row.name);
      if (index !== -1 && next[index].value.trim()) continue;
      const field = index === -1 ? { key: row.name, id: 'venue-' + row.name, value: row.value } : { ...next[index], value: row.value };
      automatic.current.set(row.name, row.value);
      if (index === -1) next.push(field);
      else next[index] = field;
    }
    if (next.some((f, i) => fields[i] !== f)) commit(next);
  }, [enabled, review, fields, commit, targets]);

  function change(next: EntryFieldDraft[]) {
    const nextKey = signature(next);
    if (nextKey !== key) {
      next = next.filter(f => automatic.current.get(f.key) !== f.value);
      automatic.current.clear(); manual.current.clear(); result.current = undefined;
      setEdited(nextKey);
    } else {
      for (const target of targets) {
        const after = next.find(f => f.key === target.name)?.value.trim() ?? '';
        if (after !== value(target.name)) {
          automatic.current.delete(target.name);
          manual.current.add(target.name);
        }
      }
    }
    commit(next);
  }

  const summary = review?.rows.map(row => {
    const current = value(row.name);
    return row.name + ' ' + displayFieldValue(row.value) + '（' + row.year + '）' +
      (current && current !== row.value ? '，保留已有值' : !current && !compatible(row, value) ? '，与已有评价年份或来源不一致' : '');
  }).join(' · ');
  const status = enabled && (checking || summary || review?.notice) ? <div role="status" className="grid min-w-0 gap-1 text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
    {checking ? '正在核对刊会评级…' : <>
      {summary && <span title={review?.rows.map(row => row.quote + '\n' + row.source).join('\n')}>{summary}</span>}
      {review?.notice && <span>{review.notice}</span>}
    </>}
  </div> : null;
  return { change, status };
}

// The library's inline editor has already committed its field. Only supplement
// that explicit edit, never scan the library or wait on the network to close a cell.
export function useInlineVenueRatings(root: string | null, entries: LibraryEntry[], definitions: FieldDefinition[],
  external: Set<string>, refresh?: () => Promise<void>) {
  const latest = useRef({ root, entries, external, refresh });
  latest.current = { root, entries, external, refresh };
  const pending = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const tasks = pending.current;
    return () => { tasks.forEach(controller => controller.abort()); tasks.clear(); };
  }, [root]);

  const [queue, setQueue] = useState<{ entry: LibraryEntry; name: string; value: string | null; root: string }[]>([]);
  useEffect(() => {
    if (!queue.length) return;
    setQueue([]);
    for (const job of queue) {
      if (job.root === root) void supplement(job.entry, job.name, job.value);
    }
  }, [queue, root]);

  async function supplement(entry: LibraryEntry, name: string, value: string | null) {
    if (!root || !refresh) return;
    const id = entry.id;
    const fields = { ...entry.fields, [name]: value ?? '' };
    const venue = fields[venueField]?.trim();
    const targets = definitions.filter(d => isOfficialRating(d) && !fields[d.name]?.trim());
    if (!venue || venue.length > 256 || /[\r\n]/.test(venue) || !targets.length ||
        !definitions.some(d => d.name === venueField && !d.hidden)) return;
    const controller = new AbortController();
    pending.current.set(id, controller);
    const active = () => {
      const current = latest.current;
      const item = current.entries.find(e => e.id === id);
      return !controller.signal.aborted && root === current.root && item && !item.sourceInfo?.kinds.length &&
        !current.external.has(id) && identity.every(key => (fields[key] ?? '').trim() === (item.fields[key] ?? '').trim());
    };
    let changed = false;
    try {
      if (!active()) return;
      const { verifyVenueRatings } = await import('./aiFieldCompletion');
      if (!active()) return;
      const review = await verifyVenueRatings(root, undefined, venue, targets, controller.signal,
        { type: fields['出版类型'], issn: fields.ISSN });
      for (const row of review.suggestions) {
        const definition = targets.find(d => d.name === row.name);
        if (!active()) break;
        const current = latest.current.entries.find(e => e.id === id)?.fields;
        if (!definition || !current || current[row.name]?.trim() || !compatible(row, key => current[key]?.trim() ?? '')) continue;
        // A concurrent manual fill wins even if the visible list has not refreshed yet.
        await updateEntryField(root, id, definition, null, row.value);
        changed = true;
      }
    } catch {
      // The user's saved venue remains valid when offline or a conditional write loses.
    } finally {
      if (pending.current.get(id) === controller) pending.current.delete(id);
      if (changed && root === latest.current.root) await latest.current.refresh?.().catch(() => undefined);
    }
  }

  return (entry: LibraryEntry, name: string, value: string | null) => {
    if (!root || !refresh || !isVenueIdentity(name)) return;
    pending.current.get(entry.id)?.abort();
    setQueue(jobs => [...jobs.filter(job => job.entry.id !== entry.id), { root, entry, name, value }]);
  };
}

// @vitest-environment jsdom
import { useState } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type FieldDefinition, updateEntryField, readFieldDefinitions } from '@/shared/ipc/fieldDefinitionsApi';
import { EntryDefinedFieldValues, EntryFieldsEditor, type EntryFieldDraft } from './EntryFieldsEditor';
import { venueField } from './venueRatings';
import { useInlineVenueRatings } from './useVenueDraft';
import type { LibraryEntry } from './LibrarySidebar';

const lookup = vi.hoisted(() => vi.fn());
vi.mock('./aiFieldCompletion', () => ({ verifyVenueRatings: lookup }));
vi.mock('@/shared/ipc/fieldDefinitionsApi', () => ({
  readFieldDefinitions: vi.fn(), saveFieldDefinitions: vi.fn(), updateEntryField: vi.fn(),
}));
const defs: FieldDefinition[] = [venueField, '出版类型', 'CCF 等级', 'JCR 分区'].map(name => ({ name, hidden: false, kind: 'text', options: [] }));
const grade = (value: string) => ({ suggestions: [{ name: 'CCF 等级', value, year: '2026', quote: 'catalog', source: 'ccf.org.cn' }] });
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(readFieldDefinitions).mockResolvedValue(defs);
  lookup.mockResolvedValue(grade('A'));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
function Editor({ create = false, initial = '' }) {
  const [fields, change] = useState<EntryFieldDraft[]>(initial ? [{ id: 'old', key: 'CCF 等级', value: initial }] : []);
  const Form = create ? EntryFieldsEditor : EntryDefinedFieldValues;
  return <Form workspaceRoot={create ? 'create' : 'edit'} fields={fields} onFieldsChange={change} />;
}
const input = (name: string) => screen.getByLabelText(name + '的值') as HTMLInputElement;
const type = (key: string, value: string) => fireEvent.change(input(key), { target: { value } });

it.each([false, true])('debounces lookup, keeps focus and honors clears in create=%s', async create => {
  render(<Editor create={create} />);
  const field = await screen.findByLabelText(venueField + '的值');
  field.focus();
  type(venueField, 'IC');
  type(venueField, 'ICML 2025');
  expect(document.activeElement).toBe(field);
  await waitFor(() => expect(input('CCF 等级').value).toBe('A'), { timeout: 2000 });
  expect(lookup).toHaveBeenCalledTimes(1);
  type('CCF 等级', '');
  expect(input('CCF 等级').value).toBe('');
  expect(updateEntryField).not.toHaveBeenCalled();
});

it('withdraws only draft-generated values on identity changes', async () => {
  render(<Editor />);
  await screen.findByLabelText(venueField + '的值');
  type(venueField, 'CVPR');
  await waitFor(() => expect(input('CCF 等级').value).toBe('A'), { timeout: 2000 });
  type(venueField, 'Unknown');
  expect(input('CCF 等级').value).toBe('');
  type('CCF 等级', 'C');
  type(venueField, 'KDD');
  await screen.findByText(/保留已有值/, {}, { timeout: 2000 });
  expect(input('CCF 等级').value).toBe('C');
});

it('ignores stale responses and never replaces a pre-existing grade', async () => {
  let resolve!: (value: ReturnType<typeof grade>) => void;
  lookup.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  render(<Editor initial="C" />);
  await screen.findByLabelText(venueField + '的值');
  type(venueField, 'older');
  await waitFor(() => expect(lookup).toHaveBeenCalledOnce(), { timeout: 2000 });
  type(venueField, 'current');
  await act(async () => { resolve(grade('B')); });
  expect(input('CCF 等级').value).toBe('C');
  expect(screen.queryByText(/CCF 等级 B/)).toBeNull();
});

it('supplements only the committed inline edit with an empty-field precondition', async () => {
  const refresh = vi.fn(async () => {});
  const entry = { id: 'p', fields: { [venueField]: 'ICML' } } as unknown as LibraryEntry;
  const { result } = renderHook(() => useInlineVenueRatings('root', [entry], defs, new Set(), refresh));
  act(() => result.current(entry, venueField, 'old'));
  expect(lookup).not.toHaveBeenCalled();
  act(() => result.current(entry, venueField, 'ICML'));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(updateEntryField).toHaveBeenCalledExactlyOnceWith('root', 'p', defs[2], null, 'A');
});

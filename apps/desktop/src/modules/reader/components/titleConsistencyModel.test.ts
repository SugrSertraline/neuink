import { expect, it, vi } from 'vitest';
import { getLlmSettings } from '@/shared/ipc/assistantApi';
import { runJsonModelTask } from '@/modules/assistant/sdk/modelTasks';
import type { TitleConsistency } from '@/shared/ipc/workspaceApi';
import { parseTitleReview, reviewTitleConsistency } from './titleConsistencyModel';

vi.mock('@/shared/ipc/assistantApi', () => ({ getLlmSettings: vi.fn() }));
vi.mock('@/modules/assistant/sdk/modelTasks', () => ({ runJsonModelTask: vi.fn() }));

const inspection: TitleConsistency = {
  entry_title: 'upload', pdf_file_name: 'upload.pdf', source_revision: 'rev', confirmed: false,
  evidence: ['Journal heading', 'A Reliable Paper Title', 'Abstract', 'Paper body']
};

it('accepts a grounded model title even when the first heading heuristic missed it', () => {
  const result = parseTitleReview({ status: 'mismatch', paper_title: 'A Reliable Paper Title',
    entry_mismatch: true, pdf_mismatch: true, reason: '第二行是论文标题。' }, inspection);
  expect(result).toMatchObject({ status: 'mismatch', suggestedTitle: 'A Reliable Paper Title', entryMismatch: true,
    pdfMismatch: true, suggestedPdfFileName: 'A Reliable Paper Title.pdf' });
});

it('rejects a title that is absent from the parsed page', () => {
  expect(() => parseTitleReview({ status: 'mismatch', paper_title: 'Invented Paper Title' }, inspection))
    .toThrow('无法在解析文字中核实');
});

it('checks underscores against the printed heading without a model, even for a typed filename', async () => {
  const paper = { ...inspection, entry_title: 'A_Reliable__Paper＿Title', pdf_file_name: 'A Reliable Paper Title.PDF' };
  const before = vi.mocked(getLlmSettings).mock.calls.length;
  expect(await reviewTitleConsistency(paper)).toMatchObject({ status: 'mismatch', suggestedTitle: 'A Reliable Paper Title',
    entryMismatch: true, pdfMismatch: false, reason: expect.stringContaining('下划线') });
  expect(await reviewTitleConsistency({ ...paper, evidence: ['A Reliable', 'Paper Title', 'An Author'] }))
    .toMatchObject({ status: 'mismatch', suggestedTitle: 'A Reliable Paper Title', entryMismatch: true });
  expect(await reviewTitleConsistency({ ...paper, confirmed: true })).toBeNull();
  expect(vi.mocked(getLlmSettings).mock.calls.length).toBe(before);
});

it('uses the printed separator when a model echoes the filename or removes a real underscore', () => {
  expect(parseTitleReview({ status: 'match', paper_title: 'A_Reliable_Paper_Title' }, {
    ...inspection, entry_title: 'A Reliable Paper Title', pdf_file_name: 'A_Reliable_Paper_Title.pdf'
  })).toMatchObject({ entryMismatch: false, pdfMismatch: true, suggestedPdfFileName: 'A Reliable Paper Title.pdf' });
  const technical = { ...inspection, entry_title: 'Model_v2 in NLP', pdf_file_name: 'Model_v2 in NLP.pdf', evidence: ['Model_v2 in NLP'] };
  expect(parseTitleReview({ status: 'match', paper_title: 'Model v2 in NLP' }, technical)).toBeNull();
  expect(parseTitleReview({ status: 'match', paper_title: 'Model v2 in NLP' }, {
    ...technical, evidence: ['Model_v2', 'in NLP']
  })).toBeNull();
  expect(parseTitleReview({ status: 'match', paper_title: 'Model v2 in NLP' }, {
    ...technical, evidence: ['Journal Name. Model_v2 in NLP. An Author.']
  })).toMatchObject({ status: 'uncertain' });
});

it('keeps uncertain title checks visible but hides a definite match', () => {
  expect(parseTitleReview({ status: 'uncertain', paper_title: '', reason: '首页没有清晰标题。' }, inspection))
    .toEqual({ status: 'uncertain', reason: '首页没有清晰标题。' });
  expect(parseTitleReview({ status: 'match', paper_title: '' }, inspection)).toMatchObject({ status: 'uncertain' });
  expect(parseTitleReview({ status: 'match', paper_title: 'A Reliable Paper Title' }, {
    ...inspection, entry_title: 'A Reliable Paper Title', pdf_file_name: 'A Reliable Paper Title.pdf'
  })).toBeNull();
  expect(parseTitleReview({ status: 'match', paper_title: 'A Reliable Paper Title' }, inspection))
    .toMatchObject({ status: 'mismatch', entryMismatch: true, pdfMismatch: true });
});

it('uses the configured assistant model with bounded parsed-page evidence', async () => {
  vi.mocked(getLlmSettings).mockResolvedValue({ assistant_profile: { id: 'model-1', model: 'chosen-model',
    base_url: 'https://model.example', max_output_tokens: 2000 }, profiles: [] } as never);
  vi.mocked(runJsonModelTask).mockResolvedValue({ status: 'mismatch', paper_title: 'A Reliable Paper Title',
    reason: '首页第二行是标题。' });
  const result = await reviewTitleConsistency(inspection, true);
  expect(result).toMatchObject({ status: 'mismatch', suggestedTitle: 'A Reliable Paper Title' });
  expect(runJsonModelTask).toHaveBeenCalledWith(expect.objectContaining({
    name: 'paper_title_check', settings: expect.objectContaining({ model: 'chosen-model', max_output_tokens: 2000 }),
    prompt: expect.stringContaining('A Reliable Paper Title')
  }));
});

it('allows enough output by default when the assistant profile has no token limit', async () => {
  vi.mocked(getLlmSettings).mockResolvedValue({ assistant_profile: { id: 'model-2', model: 'reasoning-model',
    base_url: 'https://model.example' }, profiles: [] } as never);
  vi.mocked(runJsonModelTask).mockResolvedValue({ status: 'uncertain', paper_title: '' });
  await reviewTitleConsistency(inspection, true);
  expect(runJsonModelTask).toHaveBeenCalledWith(expect.objectContaining({
    settings: expect.objectContaining({ max_output_tokens: 4096 })
  }));
});

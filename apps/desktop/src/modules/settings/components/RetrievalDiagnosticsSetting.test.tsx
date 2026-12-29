// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RetrievalDiagnosticsSetting } from './RetrievalDiagnosticsSetting';
import { clearSearchFeedback } from '@/shared/ipc/workspaceApi';
import { readRetrievalSettings, writeRetrievalSettings } from '@/shared/lib/retrievalMode';

vi.mock('@/shared/ipc/workspaceApi', () => ({
  clearSearchFeedback: vi.fn(async () => undefined)
}));

vi.mock('@/shared/lib/retrievalMode', () => ({
  readRetrievalSettings: vi.fn(async () => ({
    unified: true,
    query_replay: false,
    local_feedback: true,
    multivector: {
      enabled: false,
      mode: 'bge_m3_hybrid',
      max_full_scope_segments: 600,
      rescore_window: 100
    }
  })),
  writeRetrievalSettings: vi.fn(async (settings) => settings)
}));

afterEach(cleanup);

beforeEach(() => {
  vi.mocked(clearSearchFeedback).mockReset();
  vi.mocked(clearSearchFeedback).mockResolvedValue(undefined);
  vi.mocked(readRetrievalSettings).mockClear();
  vi.mocked(writeRetrievalSettings).mockClear();
});

describe('RetrievalDiagnosticsSetting', () => {
  it('loads both local switches and saves them without losing retrieval settings', async () => {
    render(<RetrievalDiagnosticsSetting active root="/lib" />);
    await waitFor(() =>
      expect(
        screen.getByRole('switch', { name: '记录本地检索反馈（隐式）' }).getAttribute('aria-checked')
      ).toBe('true')
    );
    fireEvent.click(screen.getByRole('switch', { name: '保存检索诊断记录（本地）' }));
    await waitFor(() => expect(writeRetrievalSettings).toHaveBeenCalled());
    expect(vi.mocked(writeRetrievalSettings).mock.calls[0][0]).toMatchObject({
      unified: true,
      query_replay: true,
      local_feedback: true
    });

    fireEvent.click(screen.getByRole('switch', { name: '记录本地检索反馈（隐式）' }));
    await waitFor(() => expect(writeRetrievalSettings).toHaveBeenCalledTimes(2));
    expect(vi.mocked(writeRetrievalSettings).mock.calls[1][0].local_feedback).toBe(false);
  });

  it('clears local feedback for the selected workspace', async () => {
    render(<RetrievalDiagnosticsSetting active root="/lib" />);
    await waitFor(() => expect(readRetrievalSettings).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: '清除本地检索反馈' }));
    await waitFor(() => expect(clearSearchFeedback).toHaveBeenCalledWith('/lib'));
  });
});

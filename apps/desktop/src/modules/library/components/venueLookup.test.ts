import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Directory, DirectoryRow } from './ccfDirectory';
import { canonicalName, formatIssn, matchVenue } from './venueIdentity';
import { journalSuggestion } from './venueLookup';
import { fetchCcfCatalog, fetchJcrReport } from '@/shared/ipc/venueApi';
import { readDirectory } from './ccfDirectory';
import { lookupOfficial } from './venueLookup';

vi.mock('@/shared/ipc/venueApi', () => ({ fetchCcfCatalog: vi.fn(), fetchJcrReport: vi.fn() }));
vi.mock('./ccfDirectory', () => ({ readDirectory: vi.fn() }));
function record(short: string, name: string, kind: DirectoryRow['kind'] = '会议'): DirectoryRow {
  return { short, name, kind, grade:'A', page:12, area:'人工智能' };
}
const directory: Directory = { year: 2026, rows: [
  record('ICML', 'International Conference on Machine Learning'),
  record('AAAI', 'AAAI Conference on Artificial Intelligence'),
  record('NeurIPS', 'Conference on Neural Information Processing Systems'),
  record('ASE', 'Automated Software Engineering','期刊'),
  record('ASE', 'International Conference on Automated Software Engineering'),
  record('FSCD （原 RTA ）', 'Example Full Name'),
  record('TKDE', 'IEEE Transactions on Knowledge and Data Engineering', '期刊'),
] };
afterEach(() => { vi.useRealTimers(); });
describe('catalogue identity', () => {
  it.each([
    ['The Thirty-Ninth AAAI Conference on Artificial Intelligence (AAAI-25)', 'AAAI'],
    ['Proceedings of the Fortieth AAAI Conference on Artificial Intelligence','AAAI'],
    ['AAAI-25','AAAI'], ['AAAI 2026','AAAI'], ["ICML '25",'ICML'],
    ['第42届 ICML','ICML'], ['NIPS 2017','NeurIPS'], ['RTA','FSCD'],
    ['Proceedings of the 42 <sup>nd</sup> International Conference on Machine Learning','ICML'],
    ['Proceedings of the 42 <sup>nd</sup> International Conference on Machine Learning, Vancouver, Canada. PMLR 267, 2025.','ICML'],
  ])('normalizes %s', (raw, expected) => {
    expect(canonicalName(matchVenue(directory,raw)!)).toBe(expected);
  });
  it('does not guess ambiguous abbreviations, inconsistent names, or tracks', () => {
    for (const example of ['ASE', 'ICML 2025 Workshop', 'Findings of AAAI','AAAI Demo', 'AAAI (ICML)', 'AAAI 2026 short papers']) {
      expect(matchVenue(directory, example)).toBeUndefined();
    }
    expect(matchVenue(directory,'ICML',{quote:'Companion Proceedings of ICML'})).toBeUndefined();
    expect(matchVenue(directory,'ICML',{type:'预印本'})).toBeUndefined();
    expect(matchVenue(directory,'ASE',{type:'会议'})?.kind).toBe('会议');
    expect(matchVenue(directory,'ASE',{type:'期刊'})?.kind).toBe('期刊');
  });
  it('maps a dated KDD acronym to the actual SIGKDD directory entry', () => {
    const kdd = record('SIGKDD', 'ACM SIGKDD Conference on Knowledge Discovery and Data Mining');
    expect(matchVenue({ year: 2026, rows: [kdd] }, 'KDD 2025')).toBe(kdd);
    expect(matchVenue({ year: 2026, rows: [kdd] }, 'KDD 2025 Workshop')).toBeUndefined();
  });
  it('uses only valid ISSNs and never picks the best of conflicting JIF categories', () => {
    expect(formatIssn('10414347')).toBe('1041-4347');
    expect(formatIssn('1041-4348')).toBe('');
    const ranks = [{category:'AI', quartile:'Q1' as const}, {category:'DB', quartile:'Q2' as const}];
    const multiple = journalSuggestion({ id:'A',year:2024,ranks });
    expect(multiple.row).toBeUndefined();
    expect(multiple.notice).toContain('DB · Q2');
    expect(journalSuggestion({ id:'A',year:2024,ranks:ranks.slice(0,1) }).row).toMatchObject({value:'Q1',year:'2024'});
  });
  it('distinguishes listed workshops from satellite tracks and handles repeated subject entries', () => {
    const wk = record('IWQoS','IEEE/ACM International Workshop on Quality of Service');
    const source = {year:2026,rows:[...directory.rows,wk,{...directory.rows[0],area:'其他'}]};
    expect(matchVenue(source,wk.name)).toBe(wk);
    expect(matchVenue(source,'ICML',{quote:'ICML Workshop on AI'})).toBeUndefined();
    expect(matchVenue(source,'ICML')?.grade).toBe('A');
    source.rows[source.rows.length-1].grade = 'B';
    expect(matchVenue(source,'ICML')).toBeUndefined();
  });
  it('requests once, checks newer versions on expiry and does not turn a failure into a stale grade', async () => {
    vi.useFakeTimers();
    vi.mocked(fetchCcfCatalog).mockResolvedValueOnce(new Uint8Array([1]).buffer)
      .mockResolvedValueOnce(new Uint8Array([2]).buffer).mockRejectedValueOnce(new Error('offline'));
    vi.mocked(readDirectory).mockResolvedValueOnce(directory).mockResolvedValueOnce({
      year: 2027, rows: directory.rows.map(row=>({...row,grade:'B'})),
    });
    vi.mocked(fetchJcrReport).mockResolvedValue({id:'TKDE',year:2025,ranks:[{category:'CS',quartile:'Q1'}]});
    const call = () => lookupOfficial('TKDE', {issn:'1041-4347'}, true, true, true, true);
    const results = await Promise.all([call(),call()]);
    expect(results[0].suggestions.map(x => [x.year,x.value])).toEqual([['2026','A'],['2025','Q1']]);
    expect(fetchCcfCatalog).toHaveBeenCalledOnce();
    expect(fetchJcrReport).toHaveBeenCalledExactlyOnceWith('IEEE Transactions on Knowledge and Data Engineering','1041-4347');
    vi.advanceTimersByTime(86_400_001);
    expect((await call()).suggestions[0]).toMatchObject({year:'2027',value:'B'});
    expect(fetchJcrReport).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(86_400_001);
    const failed = await call();
    expect(failed.incomplete).toBe(true);
    expect(failed.suggestions.map(x => x.name)).toEqual(['JCR 分区']);
    const skipped = await lookupOfficial('ICML Workshop',{},true,true,true,true);
    expect(skipped.suggestions).toEqual([]);
    expect(fetchJcrReport).toHaveBeenCalledTimes(3);
    vi.mocked(fetchJcrReport).mockResolvedValueOnce({ id:'first', year:2025, ranks:[{category:'CS',quartile:'Q2',edition:'ESCI'}] })
      .mockResolvedValueOnce({ id:'second', year:2025, ranks:[{category:'CS',quartile:'Q2',edition:'SCIE'}] });
    const lookup = (venue: string) => lookupOfficial(venue, { type:'期刊' }, false, true, true, true, true);
    expect((await lookup('ESCI Journal')).suggestions.map(s => s.name)).toEqual(['JCR 分区']);
    expect((await lookup('SCIE Journal')).suggestions.map(s => s.value)).toEqual(['Q2', 'SCI']);
  });
});

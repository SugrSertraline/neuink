import { measuredInvoke } from '../lib/performanceLog';

export type JournalReport = {
  id: string; year: number;
  ranks: { category: string; edition?: string | null; quartile: 'Q1' | 'Q2' | 'Q3' | 'Q4' }[];
};

export const fetchCcfCatalog = () => measuredInvoke<ArrayBuffer>('fetch_ccf_catalog');
export const fetchJcrReport = (name: string, issn: string) =>
  measuredInvoke<JournalReport | null>('fetch_jcr_report', { name, issn });

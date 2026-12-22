import { countPaperTerms, rankPaperTerms, type Passage, type TermCounts } from './paperTerms';

const papers = new Map<string, TermCounts>();
self.onmessage = ({ data }: MessageEvent<{ id: string; passages?: Passage[]; counts?: TermCounts } | null>) => {
  if (!data) {
    postMessage(rankPaperTerms(papers));
    papers.clear();
    return;
  }
  const counts = data.counts ?? countPaperTerms(data.passages ?? []);
  papers.set(data.id, counts);
  postMessage(data.counts ? null : counts);
};

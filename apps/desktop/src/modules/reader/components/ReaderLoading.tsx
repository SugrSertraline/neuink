import { BookOpen } from 'lucide-react';
import { LoadingStatus } from '@/components/ui/loading-status';

/** A stable presentation across metadata, bytes and document preparation; never claims measured progress. */
export function ReaderLoading({ reflow = false }: { reflow?: boolean }) {
  return <LoadingStatus label={reflow ? '正在打开重排版…' : '正在打开条目…'} icon={BookOpen} />;
}

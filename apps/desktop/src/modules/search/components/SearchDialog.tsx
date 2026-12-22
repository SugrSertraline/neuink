import { CommandDialog } from '@/components/ui/command';
import { SearchWorkspace, type SearchProps } from './SearchWorkspace';

export function SearchDialog({ open, onOpenChange, ...props }: SearchProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return <CommandDialog title="全局搜索" description="搜索条目、标签、笔记、原文片段和设置"
    open={open} onOpenChange={onOpenChange}
    className="top-[max(1rem,calc(50%-19rem))] h-[38rem] max-h-[calc(100%-2rem)] grid-rows-[minmax(0,1fr)] gap-0 has-[[data-search-empty=true]]:h-[20rem] motion-safe:transition-[height] sm:max-w-[44rem] [&>[data-slot=dialog-close]]:top-3.5">
    {open && <SearchWorkspace {...props} onClose={() => onOpenChange(false)} />}
  </CommandDialog>;
}

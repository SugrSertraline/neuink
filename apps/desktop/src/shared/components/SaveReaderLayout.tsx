import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DestructiveActionDialog } from './DestructiveActionDialog';
import { Input } from '@/components/ui/input';
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import type { ReaderPreferences } from '@/shared/lib/readerPreferences';

export function SaveReaderLayout({ title, names, initial, children, onSave, onRemove, active }: {
  title: string;
  names: string[];
  initial: ReaderPreferences;
  children: (draft: ReaderPreferences, update: (value: ReaderPreferences) => void) => ReactNode;
  onSave: (name: string, draft: ReaderPreferences) => void;
  onRemove: () => void;
  active?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(initial);
  const [input, setInput] = useState('');
  const [confirm, setConfirm] = useState<string>();
  const name = input.trim();
  const duplicate = names.includes(name);
  return <div className="flex items-center gap-1">
    <Dialog open={open} onOpenChange={next => {
      if (next) { setInput(''); setDraft(initial); }
      setOpen(next);
    }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="xs">新建方案</Button>
      </DialogTrigger>
      <DialogContent layout="bounded" className="gap-3 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>选择整体方案，再调整具体配置项。创建后切换到新方案，原方案保持不变。</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col gap-4" onSubmit={event => {
          event.preventDefault();
          event.stopPropagation();
          if (!name || duplicate) return;
          onSave(name, draft);
          setOpen(false);
        }}>
          <DialogBody className="grid content-start gap-4 p-1">
            <label className="grid gap-1.5">方案名称
              <Input aria-label="新方案名称" placeholder="输入方案名称，最多 20 个字符" required
                maxLength={20} value={input} aria-invalid={duplicate} onChange={e => setInput(e.target.value)}
                onKeyDown={e => { if (e.key !== 'Escape') e.stopPropagation(); }} />
            </label>
            {duplicate && <span role="alert" className="text-xs text-destructive">方案名称已存在</span>}
            {children(draft, setDraft)}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">取消</Button></DialogClose>
            <Button type="submit" disabled={!name || duplicate}>创建并使用</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    {active && <>
      <Button type="button" size="xs" variant="destructive" onClick={() => setConfirm(active)}>删除当前方案</Button>
      <DestructiveActionDialog open={confirm === active} title="删除阅读方案" subject={active}
        description="删除后无法恢复此方案。其他方案、论文和笔记都会保留。"
        confirmLabel="确认删除" onCancel={() => setConfirm(undefined)}
        onConfirm={() => { setConfirm(undefined); onRemove(); }} />
    </>}
  </div>;
}

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { combineNotes, noteBlocks, type NoteChoices, type NoteSide } from './noteMergeBlocks';

type Props = {
  left: string;
  right: string;
  base?: string;
  draft: string | null;
  selected: NoteSide | null;
  disabled: boolean;
  onChange: (value: string) => void;
};

function Lines({ text }: { text: string }) {
  if (!text) return <span className="text-muted-foreground">此处无内容</span>;
  const visible = text.replace(/\r?\n$/, '');
  if (!visible.trim()) return <span className="text-muted-foreground">空行</span>;
  if (text.length > 1200) return <details>
    <summary className="cursor-pointer truncate text-primary">展开 {text.length} 个字符</summary>{visible}
  </details>;
  return <>{visible}</>;
}

const sides = ['left', 'right'] as const;
const names = { left: '左侧', right: '右侧' };

export function CloudNoteMerge({ left, right, base, draft, selected, disabled, onChange }: Props) {
  const blocks = useMemo(() => noteBlocks(left, right), [left, right]);
  const [plan, setPlan] = useState<NoteChoices | null>(null);
  const editing = draft !== null;
  const manual = editing && (!plan || combineNotes(blocks, plan) !== draft);
  const changes = blocks.filter(block => !block.context);
  function apply(next: NoteChoices) {
    setPlan(next);
    onChange(combineNotes(blocks, next));
  }
  function start(side: NoteSide) {
    apply({ start: side, parts: {} });
  }

  return <>
    <div className="divide-y divide-border border-t border-border text-[13px] leading-5">
      {blocks.map(block => block.context
        ? <div key={block.id} className="whitespace-pre-wrap px-3 py-2 text-muted-foreground [overflow-wrap:anywhere]">
            <Lines text={block.left} />
          </div>
        : <div key={block.id} className="grid grid-cols-2 divide-x divide-border">
          {sides.map(side => {
            const picked = !editing ? selected === side : !manual && (plan?.parts[block.id] ?? plan?.start) === side;
            const line = side === 'left' ? block.leftLine : block.rightLine;
            return <div key={side} className={cn('min-w-0 px-3 py-2', side === 'left' ? 'bg-info-surface' : 'bg-success-surface',
              picked && 'ring-1 ring-inset ring-primary')}>
              <div className="mb-1 flex min-h-6 items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">第 {line} 行</span>
                {editing && changes.length > 1 && <Button size="xs" variant={picked ? 'default' : 'outline'}
                  aria-pressed={picked} disabled={disabled || manual} aria-label={`第 ${line} 行取${names[side]}`}
                  onClick={() => plan && apply({ ...plan, parts: { ...plan.parts, [block.id]: side } })}>
                  {picked ? '已取' : '取'}{names[side]}
                </Button>}
              </div>
              <div className="whitespace-pre-wrap [overflow-wrap:anywhere]"><Lines text={block[side]} /></div>
              {block.left.replace(/\r?\n$/, '') === block.right.replace(/\r?\n$/, '') && block[side] &&
                <span className="text-xs text-muted-foreground">{block[side].endsWith('\r\n') ? 'CRLF 换行' : block[side].endsWith('\n') ? 'LF 换行' : '末尾无换行'}</span>}
            </div>;
          })}
        </div>)}
    </div>
    <div className="space-y-2 border-t border-border p-3">
      {!editing ? <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">可{changes.length > 1 ? '逐段选取并' : ''}手动编辑正文。</span>
        <Button size="sm" variant="outline" disabled={disabled} onClick={() => start(selected ?? 'left')}>手动合并</Button>
      </div> : <>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="cloud-merge-result" className="mr-auto text-[13px] font-medium">合并结果</label>
          {!manual && base !== undefined && base !== left && base !== right && <Button size="xs" variant="outline" disabled={disabled}
            onClick={() => { setPlan(null); onChange(base); }}>从共同基线编辑</Button>}
          {!manual && sides.map(side => <Button key={side} size="xs" variant="outline" disabled={disabled}
            onClick={() => start(side)}>全部取{names[side]}</Button>)}
        </div>
        <Textarea id="cloud-merge-result" aria-label="合并后的笔记正文" className="min-h-32 bg-background leading-6"
          value={draft} disabled={disabled} onChange={event => onChange(event.target.value)} />
        <p className="text-xs text-muted-foreground">{manual ? '已保留手动编辑。放弃合并编辑后可以重新选取版本。'
          : '可直接编辑合并结果，确认保存后才会写入。'}</p>
      </>}
    </div>
  </>;
}

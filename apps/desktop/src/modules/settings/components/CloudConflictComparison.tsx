import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { CloudNoteMerge } from './CloudNoteMerge';
import type { NoteSide } from './noteMergeBlocks';
import type { CloudConflict, CloudConflictNote } from '@/shared/ipc/cloudAccountApi';

const labels: Record<string, string> = {
  entry: '论文', note: '笔记', annotation: '批注', segment_note: '段落笔记', tag: '标签',
  board: '构思画板', card: '研究卡片', translation: '译文', fold: '阅读详略', parse_snapshot: '解析快照',
  reading_state: '阅读进度', user_collection: '自定义集合', title: '标题', markdown: '正文',
  name: '名称', text: '内容', content: '内容', fields: '属性', tags: '标签', description: '描述',
  updated_at: '修改时间', created_at: '创建时间', links: '链接', color: '颜色', importance: '重要性',
  entry_id: '论文标识', note_id: '笔记标识', references: '引用', resources: '附件', version: '版本状态',
};
const label = (key: string) => Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : key;
export const conflictKind = (id: string) => label(id.split(':')[0]);

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function fields(value: unknown, note?: CloudConflictNote | null) {
  const rows = new Map<string, string>();
  if (value == null) {
    rows.set('version', '不存在或已删除');
    return rows;
  }
  rows.set('version', '已保留');
  const document = record(value) && record(value.document) ? value.document : null;
  const collect = (key: string, data: unknown, depth: number) => {
    if (record(data) && depth < 3 && Object.keys(data).length) {
      for (const [name, child] of Object.entries(data)) collect(key ? key + '.' + name : name, child, depth + 1);
    } else {
      rows.set(key || 'content', typeof data === 'string' ? data : JSON.stringify(data, null, 2));
    }
  };
  collect('', document ? document.payload : value, 0);
  if (document?.references) collect('references', document.references, 0);
  if (note === null && record(document?.payload) && document.payload.content_resource === 'note.json') {
    rows.set('note.markdown', '正文尚未读取');
  }
  if (note) {
    rows.set('note.title', note.title);
    rows.set('note.markdown', note.markdown);
    if ('links' in note) collect('note.links', note.links, 0);
  }
  if (Array.isArray(document?.resources)) {
    for (const file of document.resources) {
      const key = 'resources.' + file.name;
      rows.set(key, file.size + ' 字节 · ' + file.hash);
    }
  }
  return rows;
}

function Cell({ text }: { text?: string }) {
  if (text === undefined) return <span className="text-muted-foreground">无此项</span>;
  if (!text) return <span className="text-muted-foreground">空白</span>;
  if (text.length > 800) return <details><summary className="cursor-pointer text-primary">展开全文（{text.length} 字符）</summary>{text}</details>;
  return text;
}

type ComparisonProps = {
  detail: CloudConflict;
  selected: NoteSide | null;
  disabled: boolean;
  draft: string | null;
  onSelect: (side: NoteSide) => void;
  onMerge: (value: string) => void;
};

export function CloudConflictComparison({ detail, selected, disabled, draft, onSelect, onMerge }: ComparisonProps) {
  const canChoose = detail.local != null && !detail.remote.deleted;
  const leftNote = detail.notes?.[1], rightNote = detail.notes?.[2];
  const canEdit = canChoose && leftNote && rightNote && !detail.merge_blocked;
  function heading(side: NoteSide, text: string) {
    const picked = selected === side;
    return <div className={cn('flex flex-wrap items-center justify-between gap-2 px-3 py-2.5', picked && 'bg-primary/10')}>
      <h3 className="font-semibold">{text}</h3>
      {canChoose && draft === null && <Button size="sm" variant={picked ? 'default' : 'outline'}
        aria-pressed={picked} disabled={disabled} onClick={() => onSelect(side)}>
        {side === 'left' ? '使用左侧' : '使用右侧'}
      </Button>}
    </div>;
  }
  const { local, remote, base, changed, unchanged } = useMemo(() => {
    const local = fields(detail.local, detail.notes?.[1]);
    const remote = fields(detail.remote.deleted ? null : detail.remote.content, detail.notes?.[2]);
    const base = fields(detail.base, detail.notes?.[0]);
    if (detail.notes?.[1] && detail.notes?.[2] && !detail.merge_blocked) {
      // The digest covers the same note body already shown in full.
      local.delete('resources.note.json');
      remote.delete('resources.note.json');
    }
    const keys = [...new Set([...local.keys(), ...remote.keys()])];
    const changed = keys.filter(key => local.get(key) !== remote.get(key));
    const unchanged = keys.filter(key => local.get(key) === remote.get(key));
    return { local, remote, base, changed, unchanged };
  }, [detail]);
  const title = local.get('note.title') || remote.get('note.title') || local.get('title') || remote.get('title')
    || local.get('entry.title') || remote.get('entry.title') || local.get('tag.name') || remote.get('tag.name');
  function row(key: string) {
    const name = key.startsWith('resources.') ? '附件 · ' + key.slice(10) : key.split('.').map(label).join(' · ');
    return <div key={key} className="border-t border-border">
      <div className="bg-muted/50 px-3 py-1.5 text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">{name}</div>
      <div className="grid grid-cols-2 divide-x divide-border whitespace-pre-wrap text-[13px] leading-5 [overflow-wrap:anywhere]">
        {[local, remote].map((side, i) => <div key={i} className={cn('min-w-0 px-3 py-2', selected === (i === 0 ? 'left' : 'right') && 'bg-primary/5')}>
          {base.has(key) && side.get(key) !== base.get(key) && <span className="mb-1 block text-[11px] font-medium text-warning">相对基线已修改</span>}
          <Cell text={side.get(key)} />
        </div>)}
      </div>
    </div>;
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
      <span className="min-w-0 flex-1 break-all font-medium" title={detail.remote.object_id}>{conflictKind(detail.remote.object_id)} · {title || detail.remote.object_id}</span>
      <span className="font-medium">{changed.length} 个字段有差异</span>
    </div>
    <div className="rounded-md border border-border">
      <div className="sticky top-0 z-10 grid grid-cols-2 divide-x divide-border rounded-t-md bg-popover text-[13px]">
        {heading('left', '本地版本')}
        {heading('right', '云端版本 · #' + detail.remote.revision)}
      </div>
      {canEdit && <CloudNoteMerge left={leftNote.markdown} right={rightNote.markdown} base={detail.notes?.[0]?.markdown}
        draft={draft} selected={selected} onChange={onMerge} disabled={disabled} />}
      {detail.merge_blocked && <p className="border-t px-3 py-2 text-xs text-warning">{detail.merge_blocked}</p>}
      {changed.filter(key => !canEdit || key !== 'note.markdown').map(row)}
      {!!unchanged.length && <details className="border-t border-border">
        <summary className="cursor-pointer px-3 py-2 text-xs text-muted-foreground">相同内容（{unchanged.length}）</summary>
        {unchanged.map(row)}
      </details>}
    </div>
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer py-1">共同基线与原始数据</summary>
      <pre className="mt-1 whitespace-pre-wrap break-all">{JSON.stringify({ 共同基线: detail.base, 基线正文: detail.notes?.[0], 本地: detail.local, 云端: detail.remote.content }, null, 2)}</pre>
    </details>
  </div>;
}

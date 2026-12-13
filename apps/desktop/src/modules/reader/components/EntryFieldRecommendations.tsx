import { useEffect, useRef, useState } from 'react';
import { ListPlus, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getLlmSettings, type LlmProfile } from '@/shared/ipc/assistantApi';
import { taskId } from '@/shared/lib/modelRouting';
import { readFieldDefinitions, updateEntryField, type FieldDefinition } from '@/shared/ipc/fieldDefinitionsApi';
import { readPdfReader } from '@/shared/ipc/workspaceApi';
import type { SourceSegment } from '@/shared/types/domain';
import type { LibraryEntry } from '@/modules/library/components/LibrarySidebar';
import type { FieldSuggestion } from '@/modules/library/components/aiFieldCompletion';

type Props = {
  root: string;
  entry: Pick<LibraryEntry, 'id' | 'title' | 'fields' | 'sourceInfo' | 'pdfContentHash'>;
  segments?: SourceSegment[];
  refresh: () => Promise<void>;
};

function endpoint(profile: LlmProfile) {
  try {
    const url = new URL(profile.base_url);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const local = ['localhost', '[::1]'].includes(url.hostname) || /^127\./.test(url.hostname) && /^\d+(\.\d+){3}$/.test(url.hostname);
    return { local, origin: url.origin };
  } catch { return null; }
}

export function EntryFieldRecommendations(props: Props) {
  if (props.entry.sourceInfo?.kinds.length) return null;
  return <FieldDialog key={JSON.stringify([props.root, props.entry.id, props.entry.pdfContentHash])} {...props} />;
}

function FieldDialog({ root, entry, refresh, segments }: Props) {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'generating' | 'saving' | 'error'>('loading');
  const [profiles, setProfiles] = useState<LlmProfile[]>([]);
  const [profileId, setProfileId] = useState('');
  const [definitions, setDefinitions] = useState<FieldDefinition[]>([]);
  const [rows, setRows] = useState<FieldSuggestion[]>([]);
  const [selected, setSelected] = useState(new Set<string>());
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const profile = profiles.find(item => item.id === profileId);
  const service = profile && endpoint(profile);
  const saving = phase === 'saving';
  const generating = phase === 'generating';
  const available = definitions.filter(d => !entry.fields[d.name]?.trim());
  const pending = rows.filter(row => available.some(d => d.name === row.name));
  const checked = pending.filter(row => selected.has(row.name));

  useEffect(() => {
    if (!open) return;
    const session = new AbortController();
    controller.current = session;
    setPhase('loading');
    setNotice(''); setError(''); setRows([]);
    void Promise.all([getLlmSettings(), readFieldDefinitions(root), import('@/modules/library/components/aiFieldCompletion')])
      .then(([settings, defs, { missingPaperFields }]) => {
        if (session.signal.aborted) return;
        const models = settings.profiles.filter(p => p.model.trim() && endpoint(p));
        const assigned = models.find(p => p.id === taskId(settings, 'attributes'));
        const explicit = settings.model_routing?.overrides.attributes || settings.model_routing?.simple;
        const preferred = explicit || (assigned && endpoint(assigned)?.local)
          ? assigned : models.find(p => endpoint(p)?.local) ?? assigned ?? models[0];
        setProfiles(models); setProfileId(preferred?.id ?? '');
        setDefinitions(missingPaperFields(defs, {}));
        setPhase('ready');
      }).catch(() => {
        if (!session.signal.aborted) { setError('读取模型或属性配置失败，请重新打开。'); setPhase('error'); }
      });
    return () => { session.abort(); controller.current = null; };
  }, [open, root]);

  const generate = async () => {
    const signal = controller.current?.signal;
    if (!profile || !signal || phase !== 'ready' || !available.length) return;
    setPhase('generating'); setError(''); setNotice(''); setRows([]);
    try {
      const paper = segments ?? (await readPdfReader(root, entry.id, true)).segments;
      signal.throwIfAborted();
      let text = '';
      for (const segment of paper) {
        text += (segment.text.trim() || segment.markdown || '') + '\n';
        if (text.length >= 24000) break;
      }
      if (!text.trim()) { setError('没有可用正文，请先解析论文。'); return; }
      const { extractPaperFields } = await import('@/modules/library/components/aiFieldCompletion');
      const result = await extractPaperFields(profile, entry.title, text, available, signal);
      signal.throwIfAborted();
      setRows(result.suggestions);
      setSelected(new Set(result.suggestions.map(row => row.name)));
      if (!result.suggestions.length) setNotice('没有找到带原文依据的空白属性。');
    } catch {
      if (!signal.aborted) setError('生成失败，请检查所选模型的连接、上下文长度和 JSON 输出支持。');
    } finally { if (!signal.aborted) setPhase('ready'); }
  };

  const apply = async () => {
    const signal = controller.current?.signal;
    if (!signal || phase !== 'ready' || !checked.length) return;
    setPhase('saving'); setError(''); setNotice('');
    const saved = new Set<string>();
    const failed: string[] = [];
    for (const row of checked) {
      if (signal.aborted) return;
      const definition = available.find(d => d.name === row.name);
      if (!definition) continue;
      try {
        // The backend checks both the original field definition and the exact old value.
        await updateEntryField(root, entry.id, definition, entry.fields[row.name] ?? null, row.value);
        saved.add(row.name);
      } catch { failed.push(row.name); }
    }
    if (signal.aborted) return;
    setRows(previous => previous.filter(row => !saved.has(row.name)));
    setDefinitions(previous => previous.filter(d => !saved.has(d.name)));
    let refreshFailed = false;
    try { await refresh(); } catch { refreshFailed = true; }
    if (signal.aborted) return;
    setPhase('ready');
    if (saved.size) setNotice(`已保存 ${saved.size} 项属性。`);
    setError([failed.length ? `未保存：${failed.join('、')}。请检查属性是否已更改。` : '',
      refreshFailed ? '刷新条目失败，请重新打开条目查看已保存的属性。' : ''].filter(Boolean).join(' '));
  };

  return <Dialog open={open} onOpenChange={next => {
    if (saving) return;
    if (!next) { controller.current?.abort(); setProfiles([]); setRows([]); }
    setOpen(next);
  }}>
    <DialogTrigger asChild><Button size="sm" variant="outline" className="shrink-0" title="推荐属性" aria-label="推荐属性">
      <ListPlus size={14} aria-hidden /><span className="pdf-reader-toolbar-label">推荐属性</span>
    </Button></DialogTrigger>
    <DialogContent layout="bounded" closeDisabled={saving} className="gap-3 sm:max-w-[42rem]">
      <DialogHeader><DialogTitle>推荐属性</DialogTitle>
        <DialogDescription className="line-clamp-2">{entry.title}</DialogDescription></DialogHeader>
      <DialogBody className="space-y-3 text-sm">
        {phase === 'loading' ? <p role="status">正在读取模型和属性配置…</p> : phase === 'error' ? null
          : !available.length ? <p>当前可推荐的属性均已填写或隐藏。</p>
          : !profile ? <p>请先在设置中添加模型，支持本机 OpenAI 兼容服务。</p>
          : <>
            <Select value={profileId} disabled={saving || generating} onValueChange={id => {
              setProfileId(id); setRows([]); setNotice(''); setError('');
            }}>
              <SelectTrigger className="w-full" aria-label="属性推荐模型"><SelectValue /></SelectTrigger>
              <SelectContent>{profiles.map(p => <SelectItem key={p.id} value={p.id}>
                {endpoint(p)?.local ? '本机 · ' : ''}{p.name} · {p.model}
              </SelectItem>)}</SelectContent>
            </Select>
            <p className="break-words text-xs leading-5 text-muted-foreground">
              {service?.local ? '本机服务' : '非本机地址'} {service?.origin}。点击生成后，将标题和正文片段发送到此服务，不发送笔记和批注，不额外联网查找。
            </p>
            <Button size="sm" variant="outline" disabled={saving || generating} onClick={() => void generate()}>
              {generating && <Loader2 className="animate-spin" size={14} />}{generating ? '正在提取…' : rows.length ? '重新生成' : '生成推荐属性'}
            </Button>
            {!pending.length && !generating && <p className="text-xs leading-5 text-muted-foreground">可补全 {available.map(d => d.name).join('、')}</p>}
            {pending.map(row => <div key={row.name} className="space-y-1.5 border-t border-border pt-3">
              <label className="flex items-start gap-2"><Checkbox disabled={saving} className="mt-0.5" checked={selected.has(row.name)}
                onCheckedChange={v => setSelected(prev => {
                  const next = new Set(prev); if (v === true) next.add(row.name); else next.delete(row.name); return next;
                })} /><span className="shrink-0 font-medium">{row.name}</span><span className="min-w-0 break-words">{row.value}</span></label>
              <blockquote className="ml-6 break-words border-l-2 border-border pl-2 text-xs leading-5 text-muted-foreground">{row.quote}</blockquote>
            </div>)}
          </>}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </DialogBody>
      <DialogFooter>
        <span className="mr-auto self-center text-xs text-muted-foreground">请核对原文，仅填入空白属性。</span>
        {generating ? <Button variant="outline" onClick={() => setOpen(false)}>取消生成</Button>
          : <Button disabled={saving || !checked.length} onClick={() => void apply()}>{saving ? '保存中…' : `保存所选属性（${checked.length}）`}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

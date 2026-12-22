import { useActionNotice } from '@/shared/hooks/useActionNotice';
import { pendingTagRecommendations } from './pdf-reader/entryTagSuggestionStore';
import { RecommendedTagControls } from './pdf-reader/RecommendedTagControls';
import { useTabVisible } from './RetainedReaderTab';
import { fieldReviewKey, readFieldReview, saveFieldReview, subscribeFieldReview, type FieldReview } from './fieldReviewStore';
import { useVenueRatings } from './useVenueRatings';
import { useDialogCompletion } from '@/shared/hooks/useDialogCompletion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ListPlus, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FieldValue } from '@/modules/library/components/EntryFieldsEditor';
import { casYearField, isRatingField, venueField } from '@/modules/library/components/venueRatings';
import { VenueRatingFields } from './VenueRatingFields';
import { useReadingViewSession } from './navigation/readingViewContext';
import { useReadingSession } from '../parallel-reading/ReadingSessionContext';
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
  overview?: boolean;
  enabled?: boolean;
  menuTrigger?: React.RefObject<HTMLButtonElement>;
  renderMenu?: (label?: string, open?: () => void) => React.ReactNode;
  tags?: React.ComponentProps<typeof RecommendedTagControls>;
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

// Share in-flight work across split readers.
const automatic = new Map<string, { promise: Promise<FieldSuggestion[]>; request: AbortController }>();

function FieldDialog({ root, entry, refresh, segments, tags, overview, renderMenu, menuTrigger, enabled = true }: Props) {
  const reviewKey = fieldReviewKey(root, entry.id, entry.pdfContentHash);
  const [review, setReview] = useState(() => readFieldReview(reviewKey));
  const view = useReadingViewSession();
  const session = useReadingSession();
  const active = useTabVisible() && enabled && (view?.active ?? session?.active ?? true);
  const [started, setStarted] = useState(false);
  const cancelled = useRef(false);
  const [auto, setAuto] = useState(false);
  const [open, setOpen] = useState(false);
  const complete = useDialogCompletion(setOpen);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'generating' | 'saving' | 'error'>('loading');
  const [profiles, setProfiles] = useState<LlmProfile[]>([]);
  const [profileId, setProfileId] = useState('');
  const [definitions, setDefinitions] = useState<FieldDefinition[]>([]);
  const [ratingDefs, setRatingDefs] = useState<FieldDefinition[]>([]);
  const [manualRatings, setRatings] = useState<Record<string, FieldSuggestion>>({});
  const [updates, setUpdates] = useState<Record<string, string>>({});
  const [venueEdited, setVenueEdited] = useState(false);
  const [written, setWritten] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<FieldSuggestion[]>(review?.rows ?? []);
  const [selected, setSelected] = useState(() => new Set(review?.rows.map(row => row.name)));
  const [notice, setNotice] = useState('');
  const announce = useActionNotice(setNotice);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const controller = useRef<AbortController | null>(null);
  const profile = profiles.find(item => item.id === profileId);
  const service = profile && endpoint(profile);
  const saving = phase === 'saving';
  const generating = phase === 'generating';
  const available = definitions.filter(d => !entry.fields[d.name]?.trim() && !written[d.name]);
  const pending = rows.filter(row => available.some(d => d.name === row.name));
  const pendingTags = tags ? pendingTagRecommendations(tags.recommendedTags, tags.appliedPaths) : [];
  const tagCount = pendingTags.filter(tag => tags?.selectedRecommendedTagPaths.includes(tag.path)).length;
  const reviewed = review?.state === 'confirmed' && (review.dismissed || (!pendingTags.length && !tags?.busy && !tags?.error));
  const hideInReader = !overview && !open && reviewed;
  const ratingValues = { ...written, ...entry.fields };
  const option = (name: string) => pending.find(row => row.name === name && selected.has(name));
  const field = (name: string) => (ratingValues[name] || option(name)?.value || '').trim();
  const venue = hideInReader || (review?.dismissed && !open) || !definitions.some(d => d.name === venueField) ? '' : field(venueField);
  const requested = useMemo(() => ratingDefs.filter(d => !entry.fields[d.name]?.trim() && !written[d.name]),
    [ratingDefs, entry.fields, written]);
  const targets = useMemo(() => ratingDefs.filter(d => d.name === 'CCF 等级' || d.name === 'JCR 分区' ||
    (review?.state !== 'confirmed' && requested.includes(d))), [ratingDefs, requested, review?.state]);
  const { checking, review: verified } = useVenueRatings(reviewKey, root, venue, targets, profile,
    active && (phase === 'ready' || generating) && !cancelled.current,
    { type: field('出版类型'), issn: field('ISSN'), quote: venueEdited ? '' : option(venueField)?.quote }, open);
  const displayRow = (row: FieldSuggestion) => row.name === venueField && !venueEdited && verified?.canonical
    ? { ...row, value: verified.canonical } : row;
  const checked = pending.filter(row => selected.has(row.name)).map(displayRow);
  const changes = (verified?.rows ?? []).filter(row => ratingValues[row.name]?.trim() && ratingValues[row.name] !== row.value);
  const approval = (row: FieldSuggestion) => JSON.stringify([venue, ratingValues[row.name], row.value, row.year, row.source]);
  const ratings = { ...manualRatings };
  const currentYear = ratingValues[casYearField] || manualRatings[casYearField]?.value;
  let ratingConflict = false;
  for (const row of verified?.rows ?? []) {
    if (manualRatings[row.name] || !requested.some(d => d.name === row.name)) continue;
    if (row.name === '中科院分区') {
      if (currentYear && row.year !== currentYear) { ratingConflict = true; continue; }
      if (row.year && !manualRatings[casYearField] && requested.some(d => d.name === casYearField)) {
        ratings[casYearField] = { name: casYearField, value: row.year, source: '', quote: '' };
      }
    }
    ratings[row.name] = row;
  }
  const ratingChanges = [...requested.map(d => ratings[d.name]).filter(row => row?.value.trim()),
    ...changes.filter(row => updates[row.name] === approval(row))];
  const year = ratingChanges.find(row => row.name === casYearField)?.value;
  const invalidYear = Boolean(year && (!/^20\d\d$/.test(year) || Number(year) > 2025));
  const count = checked.length + tagCount + ratingChanges.length;
  const busy = saving || generating || tags?.busy;
  const badge = (review?.rows.filter(row => !entry.fields[row.name]?.trim()).length ?? 0)
    + (verified?.rows.filter(row => ratings[row.name]?.value).length ?? 0) + changes.length
    + pendingTags.length;
  const label = overview ? (badge ? `核对 ${badge} 项建议` : '查看推荐') : tags ? '标签与属性' : '推荐属性';
  const cache = (next: FieldReview) => {
    if (!saveFieldReview(reviewKey, next)) setError('本机存储不可用，本次确认仅在当前会话有效。');
  };
  useEffect(() => subscribeFieldReview(reviewKey, next => {
    setReview(next);
    setRows(next.rows);
    setSelected(new Set(next.rows.map(row => row.name)));
    setAuto(false);
  }), [reviewKey]);

  useEffect(() => {
    if (open) { setStarted(true); return; }
    if (!active || started || cancelled.current || hideInReader || review?.dismissed) return;
    if (review && !entry.fields[venueField] && !review.rows.some(row => row.name === venueField)) return;
    const timer = setTimeout(() => setStarted(true), 400);
    return () => clearTimeout(timer);
  }, [active, open, started, review, hideInReader, entry.fields[venueField]]);

  useEffect(() => {
    if (!started) return;
    const session = new AbortController();
    controller.current = session;
    setPhase('loading');
    setNotice(''); setError('');
    void Promise.all([getLlmSettings().catch(() => null), readFieldDefinitions(root), import('@/modules/library/components/aiFieldCompletion')])
      .then(([settings, defs, { missingPaperFields }]) => {
        if (session.signal.aborted) return;
        const models = settings?.profiles.filter(p => p.model.trim() && endpoint(p)) ?? [];
        const assigned = settings && models.find(p => p.id === taskId(settings, 'attributes'));
        const explicit = settings?.model_routing?.overrides.attributes || settings?.model_routing?.simple;
        const preferred = explicit || (assigned && endpoint(assigned)?.local)
          ? assigned : models.find(p => endpoint(p)?.local) ?? assigned ?? models[0];
        setAuto(!readFieldReview(reviewKey) && Boolean(preferred && (endpoint(preferred)?.local || preferred === assigned)));
        setProfiles(models); setProfileId(preferred?.id ?? '');
        setDefinitions(missingPaperFields(defs, {}));
        setRatingDefs(defs.filter(isRatingField));
        if (!settings) setError('读取模型配置失败，仍可手动填写评级。');
        setPhase('ready');
      }).catch(() => {
        if (!session.signal.aborted) { setError('读取模型或属性配置失败，请重新打开。'); setPhase('error'); }
      });
    return () => { session.abort(); controller.current = null; };
  }, [started, root, reviewKey]);

  const generate = async (background = false) => {
    const signal = controller.current?.signal;
    if (!profile || !signal || phase !== 'ready' || !available.length) return;
    setAuto(false);
    setVenueEdited(false);
    setPhase('generating'); setError(''); setNotice('');
    const key = JSON.stringify([root, entry.id, entry.pdfContentHash, entry.title, profile.id, profile.model, profile.base_url, available]);
    const extract = async (signal: AbortSignal) => {
      const paper = segments?.length ? segments : (await readPdfReader(root, entry.id, true)).segments;
      signal.throwIfAborted();
      let text = '';
      for (const segment of paper) {
        text += (segment.text.trim() || segment.markdown || '') + '\n';
        if (text.length >= 24000) break;
      }
      if (!text.trim()) throw new Error('empty');
      const { extractPaperFields } = await import('@/modules/library/components/aiFieldCompletion');
      const result = await extractPaperFields(profile, entry.title, text, available, signal);
      return result.suggestions;
    };
    try {
      let task = background ? automatic.get(key) : undefined;
      if (!task || task.request.signal.aborted) {
        const run = new AbortController();
        task = { request: run, promise: extract(run.signal) };
        automatic.set(key, task);
        if (automatic.size > 32) automatic.delete(automatic.keys().next().value!);
        const current = task;
        const release = () => { if (automatic.get(key) === current) automatic.delete(key); };
        void task.promise.then(suggestions => {
          if (!run.signal.aborted && (!background || !readFieldReview(reviewKey))) {
            cache({ state: suggestions.length ? 'pending' : 'empty', rows: suggestions });
          }
          release();
        }, release);
      }
      request.current = task.request;
      await task.promise;
      signal.throwIfAborted();
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error && cause.message === 'empty' ? '没有可用正文，请先解析论文。' : '生成失败，请检查所选模型的连接、上下文长度和 JSON 输出支持。');
    } finally { if (!signal.aborted) setPhase('ready'); }
  };

  useEffect(() => {
    if (!cancelled.current && active && auto && !review && phase === 'ready' && available.length) void generate(true);
  }, [active, auto, phase, available.length, review]);

  const apply = async () => {
    const signal = controller.current?.signal;
    if (!signal || busy || !count || invalidYear) return;
    setPhase('saving'); setError(''); setNotice('');
    if (tagCount && tags) {
      let applied = false;
      try { applied = await tags.onApply() !== false; }
      catch { /* Keep the unsaved selection available for retry. */ }
      if (signal.aborted) return;
      if (!applied) {
        setPhase('ready');
        setError('标签保存失败，请稍后重试。');
        return;
      }
    }
    if (signal.aborted) return;
    const saved = new Set<string>();
    const failed: string[] = [];
    for (const row of [...checked, ...ratingChanges]) {
      if (signal.aborted) return;
      const definition = [...available, ...ratingDefs].find(d => d.name === row.name);
      if (!definition) continue;
      if (row.source && ratingChanges.includes(row) && failed.some(name => [venueField, 'ISSN', '出版类型'].includes(name))) {
        failed.push(row.name); continue;
      }
      try {
        // The backend checks both the original field definition and the exact old value.
        await updateEntryField(root, entry.id, definition, entry.fields[row.name] ?? null, row.value.trim());
        saved.add(row.name);
      } catch { failed.push(row.name); }
    }
    if (signal.aborted) return;
    if (saved.size && failed.length) {
      // A partial save changes the set of blank fields. Keep unsaved candidates for retry.
      const retry = ratingChanges.filter(row => !row.source && failed.includes(row.name));
      setRatings(previous => ({ ...previous, ...Object.fromEntries(retry.map(row => [row.name, row])) }));
    }
    // A tag-only confirmation finishes the combined review if no fields are waiting.
    const tagsOnly = tagCount > 0 && !failed.length && !checking && !changes.length && phase === 'ready' && !error;
    if (checked.some(row => saved.has(row.name)) || ((saved.size || tagsOnly) && !pending.length)) {
      const remaining = failed.length ? pending.filter(row => !saved.has(row.name)) : [];
      cache({ state: failed.length ? 'pending' : 'confirmed', rows: remaining });
    }
    setWritten(previous => ({ ...previous, ...Object.fromEntries([...checked, ...ratingChanges]
      .filter(row => saved.has(row.name)).map(row => [row.name, row.value])) }));
    let refreshFailed = false;
    try { if (saved.size) await refresh(); } catch { refreshFailed = true; }
    if (signal.aborted) return;
    setPhase('ready');
    if (!failed.length && !refreshFailed && (saved.size || tagCount)) {
      const summary = [tagCount ? `${tagCount} 个标签` : '', saved.size ? `${saved.size} 项属性` : ''].filter(Boolean);
      complete(`已保存${summary.join('和')}`);
      return;
    }
    if (saved.size) announce(`已保存 ${saved.size} 项属性。`);
    setError([failed.length ? `未保存：${failed.join('、')}。请检查属性是否已更改。` : '',
      refreshFailed ? '刷新条目失败，请重新打开条目查看已保存的属性。' : ''].filter(Boolean).join(' '));
  };

  return <Dialog open={open} onOpenChange={next => {
    if (saving) return;
    if (!next && (phase === 'error' || !profiles.length)) { cancelled.current = true; setStarted(false); }
    if (!next) setUpdates({});
    setOpen(next);
  }}>
    {hideInReader ? renderMenu?.() : renderMenu ? renderMenu(badge ? `${label} · ${badge}` : label, () => setOpen(true)) :
    <DialogTrigger asChild><Button size={overview ? 'xs' : 'sm'} variant={overview ? 'link' : 'outline'} className="shrink-0" title={label} aria-label={label}>
      {generating || checking || tags?.phase === 'generating' ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <ListPlus size={14} aria-hidden />}<span className={overview ? undefined : 'pdf-reader-toolbar-label'}>{label}{!overview && badge ? ` · ${badge}` : ''}</span>
    </Button></DialogTrigger>}
    <DialogContent onCloseAutoFocus={event => {
      if (menuTrigger?.current) {
        event.preventDefault();
        menuTrigger.current.focus({ preventScroll: true });
      }
    }} layout="bounded" closeDisabled={saving} className="gap-3 sm:max-w-[42rem]">
      <DialogHeader><DialogTitle>{label}</DialogTitle>
        <DialogDescription className="line-clamp-2">{entry.title}</DialogDescription></DialogHeader>
      <DialogBody className="space-y-3 text-sm">
        {tags && <RecommendedTagControls {...tags} inline busy={tags.busy || saving} />}
        {tags && <h3 className="font-medium">推荐属性</h3>}
        {review?.state === 'confirmed' && <p className="text-xs text-muted-foreground">已确认，不再自动检查此版本的属性。</p>}
        {review?.state === 'empty' && <p className="text-xs text-muted-foreground">已检查，暂未找到有原文依据的属性。</p>}
        {phase === 'loading' ? <p role="status">正在读取模型和属性配置…</p> : phase === 'error' ? null
          : !available.length ? <p className="text-xs text-muted-foreground">论文基本信息没有待补全的字段。</p>
          : !profile ? <p>请先在设置中添加模型，支持本机 OpenAI 兼容服务。</p>
          : <>
            <Select value={profileId} disabled={busy} onValueChange={id => {
              setAuto(false); setProfileId(id); setRows([]); setNotice(''); setError('');
            }}>
              <SelectTrigger className="w-full" aria-label="属性推荐模型"><SelectValue /></SelectTrigger>
              <SelectContent>{profiles.map(p => <SelectItem key={p.id} value={p.id}>
                {endpoint(p)?.local ? '本机 · ' : ''}{p.name} · {p.model}
              </SelectItem>)}</SelectContent>
            </Select>
            <p className="break-words text-xs leading-5 text-muted-foreground">
              {service?.local ? '本机服务' : '非本机地址'} {service?.origin}。提取仅使用标题和正文片段，不发送笔记和批注。启用网页检索后，自动按刊会名称核查评级。
            </p>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void generate()}>
              {generating && <Loader2 className="animate-spin" size={14} />}{generating ? '正在提取…' : rows.length || review ? '重新生成属性' : '生成推荐属性'}
            </Button>
            {!pending.length && !generating && <p className="text-xs leading-5 text-muted-foreground">可补全 {available.map(d => d.name).join('、')}</p>}
            {pending.map(displayRow).map(row => <div key={row.name} className="space-y-1.5 border-t border-border pt-3">
              <label className="flex items-start gap-2"><Checkbox disabled={saving} className="mt-0.5" checked={selected.has(row.name)}
                onCheckedChange={v => setSelected(prev => {
                  const next = new Set(prev); if (v === true) next.add(row.name); else next.delete(row.name); return next;
                })} /><span className="shrink-0 font-medium">{row.name}</span></label>
              <div className="ml-6">
                <FieldValue definition={available.find(d => d.name === row.name)}
                  field={{ id: row.name, key: row.name, value: row.value }} disabled={saving}
                  onChange={value => {
                    if (row.name === venueField) setVenueEdited(true);
                    setRows(prev => prev.map(item => item.name === row.name ? { ...item, value } : item));
                  }} />
              </div>
              <blockquote className="ml-6 break-words border-l-2 border-border pl-2 text-xs leading-5 text-muted-foreground">{row.quote}</blockquote>
            </div>)}
          </>}
        {ratingDefs.length > 0 && phase !== 'loading' && phase !== 'error' && <VenueRatingFields
          definitions={ratingDefs} values={ratingValues} drafts={ratings} disabled={Boolean(busy)} checking={checking}
          verified={verified?.rows} canonical={verified?.canonical}
          approved={row => updates[row.name] === approval(row)}
          onApprove={(row,yes) => setUpdates(prev => ({ ...prev, [row.name]: yes ? approval(row) : '' }))}
          venue={venue} invalidYear={invalidYear}
          notice={ratingConflict ? '中科院分区年份不一致，已跳过该分区。' : verified?.notice}
          onChange={(name, value) => setRatings(prev => ({ ...prev, [name]: { name, value, quote: '', source: '' } }))} />}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </DialogBody>
      <DialogFooter>
        <span className="mr-auto self-center text-xs text-muted-foreground">{changes.length ? '已有评级仅在勾选更新后更改。' : ratingChanges.length ? '包含已填评级，已有值保持不变。' : tags ? '只添加所选标签，填写勾选的空白属性。' : '可直接修改推荐值，仅填入勾选的空白属性。'}</span>
        <Button variant="ghost" disabled={busy || phase === 'loading'} onClick={() => {
          if (tags && (tags.recommendedTags.length || !tags.generatedAt)) tags.onDismiss();
          setRatings({});
          cache({ state: 'confirmed', rows: [], dismissed: true });
          setOpen(false);
        }}>保留现状，不再推荐</Button>
        {generating ? <Button variant="outline" onClick={() => { cancelled.current = true; request.current?.abort(); controller.current?.abort(); setStarted(false); setPhase('loading'); setOpen(false); }}>取消生成</Button>
          : <Button disabled={busy || !count || invalidYear || phase === 'loading' || checked.some(row => !row.value.trim())} onClick={() => void apply()}>{saving ? '保存中…' : `一键填写（${count}）`}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

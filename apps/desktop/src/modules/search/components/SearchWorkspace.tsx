import { useRef, useState } from 'react';
import { Eye, EyeOff, Languages, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Command, CommandInput } from '@/components/ui/command';
import { cn } from '@/lib/utils';
import { recordSearchFeedback, type SearchHit } from '@/shared/ipc/workspaceApi';
import { useBilingualSearchQuery } from '../hooks/useBilingualSearchQuery';
import { useGlobalSearch } from '../hooks/useGlobalSearch';
import { useSearchPreferences } from '../hooks/useSearchPreferences';
import { useIndexJob } from '../indexJobs';
import { AppearanceCommand, isAppearanceCommand } from './AppearanceCommand';
import { IdeationCommand, isIdeationCommand } from './IdeationCommand';
import { SearchIndexControl, type IndexProps } from './SearchIndexControl';
import { SearchModeControl } from './SearchModeControl';
import { SearchResultList } from './SearchResultList';

export type SearchProps = IndexProps & {
  root: string | null;
  status: 'loading' | 'ready' | 'error';
  onOpenResult: (hit: SearchHit) => void;
  onOpenIdeation?: () => boolean;
};

export function SearchWorkspace({ root, status, onOpenSetting, onOpenIdeation, onOpenResult, index, buildStatus, onClose }:
  SearchProps & { onClose?: () => void }) {
  const [query, setQuery] = useState('');
  const [composing, setComposing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { preferences, update } = useSearchPreferences();
  const mode = preferences.keyword ? 'keyword' : 'hybrid';
  const dialog = Boolean(onClose);
  const label = dialog ? '全局搜索' : '搜索资料';
  const ready = Boolean(root) && status === 'ready';
  const appearance = isAppearanceCommand(query);
  const ideation = isIdeationCommand(query);
  const command = appearance || ideation;
  const search = command || composing ? '' : query.trim();
  const { revision } = useIndexJob(root);
  const bilingual = useBilingualSearchQuery(search, preferences.bilingual && ready);
  const { busy, error, results } = useGlobalSearch({
    root, status, query: search, englishQuery: bilingual.englishQuery, mode, limit: dialog ? 80 : 60,
    revision: preferences.keyword ? 0 : revision
  });
  const openSetting = onOpenSetting && ((id: string) => { onOpenSetting(id); onClose?.(); });
  const openResultWithFeedback = (hit: SearchHit) => {
    const target = hit.target;
    if (root) {
      void recordSearchFeedback(root, {
        kind: 'source_open',
        surface: 'search',
        query: search,
        entry_id: target.entry_id,
        ...(target.kind === 'segment'
          ? { segment_uid: target.segment_uid, page_idx: target.page_idx }
          : target.kind === 'page'
            ? { page_idx: target.page_idx }
            : {})
      }).catch(() => undefined);
    }
    onOpenResult(hit);
    onClose?.();
  };
  const markBadResult = () => {
    if (!root) return;
    void recordSearchFeedback(root, { kind: 'bad_result', surface: 'search', query: search }).catch(
      () => undefined
    );
  };
  const finish = () => { setQuery(''); onClose?.(); };
  const showAI = bilingual.available !== false || !!openSetting;
  const configureAI = bilingual.available === false;
  const aiTitle = configureAI ? '配置双语搜索模型' : '使用任务模型为中文查询补充英文学术检索词';
  return <Command label={label} shouldFilter={false} data-material={dialog ? undefined : 'sidebar-canvas'}
    className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] rounded-none! p-0"
    onKeyDownCapture={event => {
      if (event.key === 'Enter' && (composing || event.nativeEvent.isComposing)) event.stopPropagation();
    }}>
    <div data-material={dialog ? undefined : 'sidebar-toolbar'} data-search-empty={!query.trim()}
      className={cn('@container/search min-w-0 border-b', dialog ? 'bg-popover p-3' : 'p-2')}>
      <div className={cn('relative [&_[data-slot=command-input-wrapper]]:p-0', dialog && 'mr-8')}>
        <CommandInput ref={input} aria-label={label} autoFocus placeholder="搜索论文、笔记、片段或设置"
          className={cn('min-w-0 pl-1.5 text-[13px]', dialog ? 'pr-12' : 'pr-8')} value={query} onValueChange={setQuery}
          onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)} />
        {query && <Button type="button" size={dialog ? 'sm' : 'icon-sm'} variant="ghost" aria-label="清空搜索"
          className="absolute right-0.5 top-0.5 text-muted-foreground" onKeyDown={event => event.stopPropagation()}
          onClick={() => { setQuery(''); input.current?.focus(); }}>{dialog ? '清空' : <X />}</Button>}
      </div>
      {!command && <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5"
        onKeyDown={event => { if (event.key !== 'Escape') event.stopPropagation(); }}>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-1 @min-[600px]/search:w-auto @min-[600px]/search:gap-3">
          <SearchModeControl mode={mode} disabled={!ready} onModeChange={next => update({ keyword: next === 'keyword' })} />
          <div className="ml-auto flex items-center gap-1">
            {showAI && <Button type="button" size="sm" variant="ghost" disabled={!ready || bilingual.available === null}
              aria-label={configureAI ? aiTitle : 'AI 双语扩展'} title={aiTitle}
              aria-pressed={configureAI ? undefined : preferences.bilingual}
              className="gap-1 px-1.5 text-xs text-muted-foreground aria-pressed:bg-accent aria-pressed:text-primary"
              onClick={() => configureAI ? openSetting?.('models-task-search') : update({ bilingual: !preferences.bilingual })}>
              {bilingual.busy ? <Loader2 className="motion-safe:animate-spin @max-[290px]/search:hidden" /> : <Languages className="@max-[290px]/search:hidden" />}
              AI 双语
            </Button>}
            <Button type="button" size="sm" variant="ghost" aria-label="悬停预览" aria-pressed={preferences.preview}
              title={preferences.preview ? '关闭悬停预览' : '开启悬停预览'}
              className="gap-1 px-1.5 text-xs text-muted-foreground aria-pressed:bg-accent aria-pressed:text-primary"
              onClick={() => update({ preview: !preferences.preview })}>
              {preferences.preview ? <Eye /> : <EyeOff />}<span className="@max-[370px]/search:hidden">悬停预览</span>
            </Button>
          </div>
        </div>
        {ready && root && mode === 'hybrid' && <SearchIndexControl key={root} root={root}
          index={index} buildStatus={buildStatus} onOpenSetting={openSetting} returnFocus={() => input.current?.focus()} />}
        {bilingual.englishQuery && <p className="w-full truncate text-xs text-muted-foreground" title={bilingual.englishQuery}>
          <span className="mr-1.5 text-primary">英文检索词</span>{bilingual.englishQuery}
        </p>}
        {bilingual.failed && <p className="w-full text-xs text-muted-foreground" role="status">双语扩展暂不可用，已按原词搜索。</p>}
      </div>}
    </div>
    {ideation ? <IdeationCommand enabled={ready && Boolean(onOpenIdeation)} onOpen={() => { if (onOpenIdeation?.()) finish(); }} />
      : appearance ? <AppearanceCommand onExecuted={finish} />
      : <SearchResultList settingsQuery={query} onOpenSetting={openSetting} busy={busy} error={error}
          className="h-full min-h-0" hoverPreviewEnabled={preferences.preview} results={results} root={root}
          onOpenResult={openResultWithFeedback} onMarkBadResult={markBadResult} />}
  </Command>;
}

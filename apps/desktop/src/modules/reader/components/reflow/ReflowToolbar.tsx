import { Children, isValidElement, useEffect, useState, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { EntryContentHeader, ReaderDocumentHeading } from '../EntryContentHeader';
import { useReflowToolbarLayout } from './useReflowToolbarLayout';
import { ReaderControlsRow } from '../ReaderControlsRow';

export function ReflowToolbar({ actions, compact, entryTitle, segmentCount, appearance, translationMode, componentSettings, busy, children, navigation, primaryTools, zoom, search }: {
  zoom?: ReactNode;
  search?: ReactNode;
  actions?: ReactNode;
  componentSettings?: ReactNode;
  segmentCount?: number;
  navigation?: ReactNode;
  primaryTools?: ReactNode;
  compact: boolean; entryTitle: string; appearance: ReactNode; translationMode: ReactNode; busy: boolean; children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const items = Children.toArray([primaryTools, children]);
  const keys = items.map((item, index) => isValidElement(item) ? String(item.key ?? index) : String(index));
  const layout = useReflowToolbarLayout(compact, menuOpen, JSON.stringify(keys), Boolean(actions));
  const collapsed = compact || layout.primaryCollapsed;
  const visibleCount = compact ? 0 : Math.min(items.length, layout.visibleCount);
  const menuActions = (compact || layout.narrowHeader) && actions;
  const menuAppearance = collapsed && !compact && appearance;
  const hasOverflow = Boolean(menuActions || menuAppearance || visibleCount < items.length);
  useEffect(() => { if (!hasOverflow) setMenuOpen(false); }, [hasOverflow]);
  const hiddenClass = 'absolute -left-[10000px] top-0 invisible pointer-events-none';
  const tools = <Popover open={menuOpen && hasOverflow} onOpenChange={setMenuOpen}>
      <PopoverTrigger asChild><Button ref={layout.menuRef} aria-hidden={!hasOverflow || undefined}
        className={`reflow-toolbar-menu shrink-0 ${hasOverflow ? '' : hiddenClass}`} size="sm" variant={busy ? 'secondary' : 'outline'} aria-label="重排阅读工具菜单" title="更多阅读工具"><MoreHorizontal aria-hidden="true" /><span className="reflow-toolbar-menu-label">{busy ? '翻译中' : '阅读工具'}</span></Button></PopoverTrigger>
      <PopoverContent viewportAligned align="end" collisionPadding={8} aria-label="重排阅读工具" tabIndex={-1}
        className="reflow-tools-popover max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[var(--radix-popover-content-available-width)] gap-0 divide-y overflow-y-auto overscroll-contain px-3 py-1"
        onOpenAutoFocus={event => {
          // Focusing the first select immediately opens its tooltip over the menu.
          if (!(event.target instanceof HTMLElement)) return;
          event.preventDefault();
          event.target.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={event => {
          if (layout.menuRef.current?.getAttribute('aria-hidden') !== 'true') return;
          event.preventDefault();
          const controls = layout.rowRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]');
          [...controls ?? []].find(control => !control.closest('[aria-hidden="true"]'))?.focus({ preventScroll: true });
        }}>
        {menuOpen && <>
          {menuAppearance && <div className="flex items-center justify-between gap-2 py-2 text-xs font-medium">
            字号与背景{menuAppearance}
          </div>}
          {items.slice(visibleCount).map((item, index) => (
            <div key={keys[visibleCount + index]} className="min-w-0 py-2 empty:hidden">{item}</div>
          ))}
          {menuActions && <div className="flex flex-wrap items-center gap-2 py-2 empty:hidden">{menuActions}</div>}
        </>}
      </PopoverContent>
    </Popover>;
  const plan = <div ref={layout.languageRef} data-reflow-language-tools className="reader-display-options">
    {translationMode}{componentSettings}
  </div>;
  const widthTools = zoom && <div ref={layout.zoomRef} data-reflow-width-tools className="flex shrink-0 items-center gap-1.5">{zoom}</div>;
  return <div className="reflow-toolbar pdf-reader-toolbar min-w-0 border-b bg-background" data-collapsed={collapsed}>
    {compact ? <div aria-label="重排阅读工具" data-reader-compact-toolbar className="flex min-h-9 min-w-0 shrink-0 items-center flex-wrap gap-1 bg-background px-2 py-1 text-xs">
      {navigation}<div className="min-w-0 flex-1" />
      <div data-reflow-tools-left className="flex min-w-0 flex-wrap items-center gap-1">{plan}{widthTools}{appearance}</div>
      {search}{tools}
    </div> : <>
      <EntryContentHeader className="border-b-0" entryTitle={entryTitle} showEntryTitle={false}
        contentTitle={<ReaderDocumentHeading title={entryTitle}>
          <span className="shrink-0">重排视图</span>
          {segmentCount !== undefined && <span className="shrink-0">{segmentCount} 个片段</span>}
          {busy && <span role="status" className="truncate">正在翻译</span>}
        </ReaderDocumentHeading>}>
        {!layout.narrowHeader && actions}
      </EntryContentHeader>
      <ReaderControlsRow label="重排" navigation={navigation} search={search} display={
        <div ref={layout.rowRef} aria-label="重排阅读工具" data-reflow-tools-left className="reflow-toolbar-controls relative flex min-w-0 w-full flex-wrap items-center gap-1.5">
          <div className={`max-w-full shrink-0 ${layout.stacked ? 'basis-full' : ''}`}>{plan}</div>
          {widthTools}
          <div ref={layout.primaryRef} data-reflow-primary-tools aria-hidden={collapsed || undefined}
            className={`w-max shrink-0 empty:hidden ${collapsed ? hiddenClass : ''}`}>{(menuOpen && collapsed) || !appearance ? null : <div className="flex items-center gap-1.5">{appearance}</div>}</div>
          {items.map((item, index) => <div key={keys[index]} data-reflow-toolbar-item={index} aria-hidden={index >= visibleCount || undefined}
            className={`w-max shrink-0 empty:hidden ${index >= visibleCount ? hiddenClass : ''}`}>{menuOpen && index >= visibleCount ? null : item}</div>)}
          {tools}
        </div>
      } />
    </>}
  </div>;
}

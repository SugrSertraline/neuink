import { Switch } from '@/components/ui/switch';
import { canHighlightPdfRegion, readingMode, sideSentenceTranslationEnabled, type ReaderPreferences } from '@/shared/lib/readerPreferences';
import { HoverContentSwitch } from './HoverContentSwitch';

export function ReaderPreviewControls({ preferences, mode, update }: {
  preferences: ReaderPreferences;
  mode: 'pdf' | 'reflow';
  update: (changes: Partial<ReaderPreferences>) => void;
}) {
  const enabled = mode === 'pdf' ? preferences.hoverPreviewEnabled : preferences.reflowHoverSourceEnabled;
  const sideOnly = mode === 'pdf' && readingMode(preferences) === 'cards' && !enabled;
  const sideSentence = sideSentenceTranslationEnabled(preferences);
  const changeSentenceTranslation = (checked: boolean) => update({
    pdfSentenceHoverEnabled: true,
    pdfSentenceHoverShowOriginal: preferences.pdfSentenceHoverEnabled && preferences.pdfSentenceHoverShowOriginal,
    pdfSentenceHoverShowTranslation: checked,
    ...(sideOnly && checked ? { hoverPreviewShowTranslation: true } : {}),
  });
  return <>
    {mode === 'pdf' ? <HoverPreviewToggle checked={preferences.hoverPreviewShowRegion} disabled={!canHighlightPdfRegion(preferences)}
      label="区域高亮" onClick={() => update({ hoverPreviewShowRegion: !preferences.hoverPreviewShowRegion })} /> : null}
    <HoverContentSwitch label="解析后原文" checked={preferences.hoverPreviewShowOriginal} disabled={!enabled}
      sentence={preferences.pdfSentenceHoverEnabled && preferences.pdfSentenceHoverShowOriginal}
      onVisibilityChange={checked => update({ hoverPreviewShowOriginal: checked })}
      onSentenceChange={mode === 'pdf' ? checked => update({ pdfSentenceHoverEnabled: true,
        pdfSentenceHoverShowTranslation: preferences.pdfSentenceHoverEnabled && preferences.pdfSentenceHoverShowTranslation,
        pdfSentenceHoverShowOriginal: checked }) : undefined} />
    {sideOnly ? <div>
      <HoverPreviewToggle checked={sideSentence} label="侧卡逐句译文" onClick={() => changeSentenceTranslation(!sideSentence)} />
      <p className="px-2 text-xs text-muted-foreground">悬停原文时预览当前句。已打开译文侧卡时在卡内显示，移开恢复整段。</p>
    </div> : <HoverContentSwitch label="译文" checked={preferences.hoverPreviewShowTranslation} disabled={!enabled}
      sentence={preferences.pdfSentenceHoverEnabled && preferences.pdfSentenceHoverShowTranslation}
      onVisibilityChange={checked => update({ hoverPreviewShowTranslation: checked })}
      onSentenceChange={mode === 'pdf' ? changeSentenceTranslation : undefined} />}
    <HoverPreviewToggle checked={preferences.hoverPreviewShowNote} disabled={!enabled}
      label="片段笔记" onClick={() => update({ hoverPreviewShowNote: !preferences.hoverPreviewShowNote })} />
    <HoverPreviewToggle checked={preferences.hoverPreviewShowAnnotation} disabled={!enabled}
      label="悬停批注" onClick={() => update({ hoverPreviewShowAnnotation: !preferences.hoverPreviewShowAnnotation })} />
  </>;
}

export function HoverPreviewToggle({
  checked,
  disabled = false,
  label,
  onClick
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <label className="flex min-h-8 items-center justify-between rounded-md px-2 text-sm hover:bg-muted has-[:disabled]:text-muted-foreground">
      <span>{label}</span>
      <Switch
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onCheckedChange={onClick}
      />
    </label>
  );
}

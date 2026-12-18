import { Download, ListChecks, Pause, Play, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export function ReaderTaskActions({ translationBusy, translationPaused, translationStopPending,
  onPauseTranslation, onResumeTranslation, onCancelTranslation, onExportPaper,
  onExportTranslation, onOpenTranslationTask }: {
  translationBusy: boolean;
  translationPaused: boolean;
  translationStopPending?: boolean;
  onPauseTranslation: () => void;
  onResumeTranslation?: () => void;
  onCancelTranslation?: () => void;
  onExportPaper?: () => void;
  onExportTranslation?: () => void;
  onOpenTranslationTask?: () => void;
}) {
  return <>
    {translationBusy ? (
      <ToolbarTooltip content="暂停当前翻译任务">
      <Button disabled={Boolean(translationStopPending)} aria-label="暂停翻译" className="pdf-reader-toolbar-overflow-action shrink-0" size="sm" type="button" variant="outline" onClick={onPauseTranslation}>
        <Pause size={14} aria-hidden="true" />
        <span className="pdf-reader-toolbar-label">暂停</span>
      </Button>
      </ToolbarTooltip>
    ) : null}

    {translationPaused && onResumeTranslation ? <Button disabled={Boolean(translationStopPending)} className="pdf-reader-toolbar-overflow-action shrink-0" size="sm" aria-label="继续翻译" title="继续翻译" onClick={onResumeTranslation}><Play size={14} aria-hidden="true" /><span className="pdf-reader-toolbar-label">继续翻译</span></Button> : null}
    {(translationBusy || translationPaused) && onCancelTranslation ? <Button disabled={Boolean(translationStopPending)} className="pdf-reader-toolbar-overflow-action shrink-0" size="sm" variant="outline" aria-label="取消翻译" title="取消翻译" onClick={onCancelTranslation}><X size={14} aria-hidden="true" /><span className="pdf-reader-toolbar-label">取消翻译</span></Button> : null}

    {onExportPaper ? (
      <ToolbarTooltip content="导出解析全文、中文译稿或中英对照，支持 Word、TXT 和图片资料包">
        <Button aria-label="导出论文内容" className="pdf-reader-toolbar-overflow-action shrink-0" size="sm" type="button" variant="outline" onClick={onExportPaper}>
          <Download size={14} aria-hidden="true" /><span className="pdf-reader-toolbar-label">导出</span>
        </Button>
      </ToolbarTooltip>
    ) : null}
    {!onExportPaper && !translationBusy && onExportTranslation ? (
      <ToolbarTooltip content="导出当前条目的译文笔记">
      <Button aria-label="导出译文笔记" className="pdf-reader-toolbar-overflow-action shrink-0" size="sm" type="button" variant="outline" onClick={onExportTranslation}>
        <Download size={14} aria-hidden="true" />
        <span className="pdf-reader-toolbar-label">导出</span>
      </Button>
      </ToolbarTooltip>
    ) : null}

    {onOpenTranslationTask ? (
      <ToolbarTooltip content="打开翻译任务，选择片段并开始或继续翻译">
      <Button
        aria-label={translationBusy ? '翻译任务进行中' : '翻译任务'}
        className="pdf-reader-toolbar-overflow-action shrink-0"
        size="sm"
        type="button"
        variant={translationBusy ? 'secondary' : 'outline'}
        onClick={onOpenTranslationTask}
      >
        <ListChecks size={14} aria-hidden="true" />
        <span className="pdf-reader-toolbar-label">
          {translationBusy ? '翻译任务进行中' : '翻译任务'}
        </span>
      </Button>
      </ToolbarTooltip>
    ) : null}
  </>;
}

export function ToolbarTooltip({ content, children }: { content: string; children: import("react").ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>{content}</TooltipContent>
    </Tooltip>
  );
}

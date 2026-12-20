import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PaperCardEditor } from './PaperCardEditor';
import type { useSelectionCardExtraction } from './useSelectionCardExtraction';

export function SelectionCardExtractDialog({ state, close, makeManual, save, saving, canSave, restoreFocus }: ReturnType<typeof useSelectionCardExtraction>) {
  if (!state) return null;
  if (state.phase === 'editing') return <PaperCardEditor key={state.card.id} card={state.card} isNew busy={saving}
    error={state.error ?? ''} onSave={(card, addToBasket) => void save(card, addToBasket)} onClose={close}
    selectionPreview={{ canSave, quote: state.request.quote, onCloseAutoFocus: restoreFocus }} />;

  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent layout="bounded" onCloseAutoFocus={restoreFocus} onPointerDownOutside={event => event.preventDefault()}>
      <DialogHeader>
        <DialogTitle>划选提卡</DialogTitle>
        <DialogDescription>使用已配置的助手模型整理所选原文，确认后保存。</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-3">
        {state.phase === 'extracting'
          ? <p role="status" className="text-sm text-muted-foreground">正在提取卡片…</p>
          : <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        <blockquote className="whitespace-pre-wrap break-words border-l-2 pl-3 text-sm text-muted-foreground">{state.request.quote}</blockquote>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={close}>取消</Button>
        {state.phase === 'failed' && <Button onClick={makeManual}>改为手动建卡</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

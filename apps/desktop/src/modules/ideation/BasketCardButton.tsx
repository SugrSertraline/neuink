import { Button } from '@/components/ui/button';
import { useIdeationContext } from './IdeationContext';

export function BasketCardButton({ cardId }: { cardId: string }) {
  const context = useIdeationContext();
  if (!context) return null;
  const added = context.isInBasket(cardId);
  return <Button size="xs" variant="ghost" onClick={() => {
    if (added) context.removeFromBasket(cardId);
    else context.addToBasket(cardId);
  }}>{added ? '移出篮子' : '加入篮子'}</Button>;
}

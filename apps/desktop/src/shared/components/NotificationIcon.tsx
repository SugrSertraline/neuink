import { Bell, CheckCircle2, CircleAlert, Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ToastTone } from '../hooks/useToast';

const styles = {
  default: { Icon: Bell, label: '通知', color: 'text-muted-foreground' },
  info: { Icon: Info, label: '提示', color: 'text-primary' },
  success: { Icon: CheckCircle2, label: '成功', color: 'text-success' },
  danger: { Icon: CircleAlert, label: '错误', color: 'text-destructive' },
};

export function NotificationIcon({ tone = 'default' }: { tone?: ToastTone }) {
  const { Icon, color, label } = styles[tone];
  return <Icon role="img" aria-label={label} className={cn('mt-0.5 size-4 shrink-0', color)} />;
}

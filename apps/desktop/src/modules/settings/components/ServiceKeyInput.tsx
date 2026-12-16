import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { revealServiceApiKey, type ServiceKeyRequest } from '@/shared/ipc/serviceKeyApi';

type Props = Omit<ComponentPropsWithoutRef<'input'>, 'type' | 'value' | 'onBlur'> & {
  value: string;
  serviceName: string;
  stored?: ServiceKeyRequest;
  onLeave?: () => void;
};

// A stored preview never enters the editable draft, autosave or form recovery.
export function ServiceKeyInput({ serviceName, stored, value, placeholder, className, disabled, onChange, onLeave, ...props }: Props) {
  const [mode, setMode] = useState<'hidden' | 'loading' | 'shown' | 'failed'>('hidden');
  const [preview, setPreview] = useState<string | null>(null);
  const generation = useRef(0);
  const hide = useCallback(() => {
    generation.current++;
    setPreview(null);
    setMode('hidden');
  }, []);
  const scope = JSON.stringify(stored) ?? serviceName;
  const empty = !value;
  useLayoutEffect(() => {
    hide();
    return () => { generation.current++; };
  }, [scope, disabled, empty, hide]);
  useEffect(() => {
    if (mode !== 'shown' && mode !== 'loading') return;
    window.addEventListener('blur', hide);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('blur', hide);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [mode, hide]);

  const toggle = async () => {
    if (mode === 'shown' || mode === 'loading') return hide();
    if (value) return setMode('shown');
    if (!stored) return;
    const id = ++generation.current;
    setMode('loading');
    try {
      const secret = await revealServiceApiKey(stored);
      if (id !== generation.current) return;
      if (!secret) return setMode('failed');
      setPreview(secret);
      setMode('shown');
    } catch {
      if (id === generation.current) setMode('failed');
    }
  };
  const shown = mode === 'shown' && !disabled;
  const label = `${mode === 'loading' ? '取消查看' : shown ? '隐藏' : '查看'}${serviceName}密钥`;
  return <div className="w-full min-w-0" onBlur={event => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    hide();
    onLeave?.();
  }} onKeyDown={event => {
    if (event.key === 'Escape' && mode !== 'hidden') {
      event.stopPropagation();
      event.preventDefault();
      hide();
    }
  }}>
    <div className="relative">
      <Input {...props} className={cn(className, 'pr-9 [&::-ms-reveal]:hidden')} disabled={disabled}
        autoComplete="off" spellCheck={false} autoCapitalize="none" type={shown ? 'text' : 'password'}
        placeholder={stored ? '••••••••••••' : placeholder} readOnly={preview !== null}
        value={shown && preview !== null ? preview : value}
        onChange={event => {
          if (preview !== null) return;
          if (mode === 'loading' || mode === 'failed' || !event.target.value) hide();
          onChange?.(event);
        }} />
      <Button type="button" size="icon-sm" variant="ghost" className="absolute right-0.5 top-0.5 text-muted-foreground"
        aria-label={label} title={label} aria-pressed={shown} disabled={disabled || (!value && !stored)}
        onClick={() => void toggle()}>
        {mode === 'loading' ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : shown ? <EyeOff /> : <Eye />}
      </Button>
    </div>
    {mode === 'failed' && <p className="mt-1 text-xs text-destructive" role="alert">无法查看已保存的密钥，请重试。</p>}
  </div>;
}

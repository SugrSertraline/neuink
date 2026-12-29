import { useRef } from 'react';

/** Leading-edge debounce. Different targets always respond immediately. */
export function useClickBurst(quietMs = 180) {
  const last = useRef<{ key: string; at: number } | null>(null);
  return (key: string) => {
    const at = performance.now();
    const repeat = last.current?.key === key && at - last.current.at < quietMs;
    last.current = { key, at };
    return repeat;
  };
}

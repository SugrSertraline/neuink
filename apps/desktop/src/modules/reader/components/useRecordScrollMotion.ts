import { useEffect, type RefObject } from 'react';

export function useRecordScrollMotion(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    const viewport = ref.current;
    if (!viewport || !enabled) return;
    // Only switch styles at the edges of a scroll burst. No per-frame React updates.
    let idle: number | undefined;
    const finish = () => {
      idle = undefined;
      delete viewport.dataset.recordScrolling;
    };
    const onScroll = () => {
      if (idle === undefined) viewport.dataset.recordScrolling = 'true';
      else window.clearTimeout(idle);
      idle = window.setTimeout(finish, 120);
    };
    viewport.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      viewport.removeEventListener('scroll', onScroll);
      window.clearTimeout(idle);
      finish();
    };
  }, [ref, enabled]);
}

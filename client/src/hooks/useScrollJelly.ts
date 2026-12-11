import { useEffect, type RefObject } from 'react';
import { createBottomScrollJellyObserver } from '../lib/scrollJelly';
import { isPerfLiteActive } from '../lib/perfGuard';
import { usePureModeStore } from '../stores/pureModeStore';

interface UseScrollJellyOptions {
  enabled?: boolean;
  itemSelector?: string;
  /** 切换 Tab 或列表数据源时刷新观察起点，避免首屏闪烁 */
  resetKey?: string | number;
}

/**
 * 为原生滚动容器启用底部果冻弹性上浮入场（零回流 IntersectionObserver + 甩屏熔断 + 并发预算上限）。
 */
export function useScrollJelly(
  scrollRef: RefObject<HTMLElement | null>,
  { enabled = true, itemSelector, resetKey }: UseScrollJellyOptions = {},
): void {
  const pureMode = usePureModeStore((s) => s.enabled);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !enabled || pureMode) return;
    const observer = createBottomScrollJellyObserver(el, {
      itemSelector,
      disabled: () => usePureModeStore.getState().enabled || isPerfLiteActive(),
    });
    return () => {
      observer.destroy();
    };
  }, [enabled, itemSelector, pureMode, resetKey, scrollRef]);
}

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { markListScrollActive } from '../lib/coverBorderTrim';
import { useScrollJelly } from './useScrollJelly';

interface Options {
  count: number;
  itemSize: number;
  overscan?: number;
  minVirtualCount?: number;
  defaultViewportHeight?: number;
  resetKey?: string | number;
  jellyScroll?: boolean;
}

interface VirtualWindowResult {
  startIndex: number;
  endIndex: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
}

const STEP_GRANULARITY = 2;

/**
 * 分批渐进挂载：首帧仅挂载首屏及缓冲行（默认 20 行），随后按帧增量补齐到全量，
 * 既避免切页/切歌单时一次性创建百行 DOM 卡顿，又避免滚动途中反复卸载/重建行节点破坏合成器线程滚动。
 */
export function useProgressiveRenderCount(
  totalCount: number,
  resetKey: string | number,
  initialCount = 20,
  batchSize = 24,
): number {
  const [rendered, setRendered] = useState(() => Math.min(totalCount, initialCount));
  const lastResetKeyRef = useRef(resetKey);

  useLayoutEffect(() => {
    if (lastResetKeyRef.current !== resetKey) {
      lastResetKeyRef.current = resetKey;
      setRendered(Math.min(totalCount, initialCount));
    } else {
      setRendered((prev) => {
        if (prev > totalCount) return totalCount;
        if (prev === 0 && totalCount > 0) return Math.min(totalCount, initialCount);
        return prev;
      });
    }
  }, [initialCount, resetKey, totalCount]);

  useEffect(() => {
    if (rendered >= totalCount) return;
    let rafId = 0;
    const step = () => {
      rafId = 0;
      setRendered((prev) => Math.min(totalCount, prev + batchSize));
    };
    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [batchSize, rendered, totalCount]);

  return Math.min(totalCount, rendered);
}

function computeWindow(
  scrollTop: number,
  clientHeight: number,
  count: number,
  itemSize: number,
  overscan: number,
  minVirtualCount: number,
): { start: number; end: number } {
  if (count <= minVirtualCount || itemSize <= 0) {
    return { start: 0, end: count };
  }
  const safeHeight = clientHeight > 0 ? clientHeight : 520;
  const rawStart = Math.max(0, Math.floor(scrollTop / itemSize) - overscan);
  const start = Math.floor(rawStart / STEP_GRANULARITY) * STEP_GRANULARITY;
  const visibleCount = Math.ceil(safeHeight / itemSize) + overscan * 2 + STEP_GRANULARITY;
  const end = Math.min(count, start + visibleCount);
  return { start, end };
}

/**
 * 轻量流式虚拟窗口：仅在列表项超过阈值时按需挂载可视区附近的行，
 * 通过上下占位高度保持原生滚动条与普通文档流布局
 */
export function useVirtualListWindow(
  scrollRef: RefObject<HTMLElement | null>,
  {
    count,
    itemSize,
    overscan = 6,
    minVirtualCount = 120,
    defaultViewportHeight = 520,
    resetKey,
    jellyScroll = true,
  }: Options,
): VirtualWindowResult {
  const [range, setRange] = useState<{ start: number; end: number }>(() =>
    computeWindow(0, defaultViewportHeight, count, itemSize, overscan, minVirtualCount),
  );

  const syncWindow = useCallback(() => {
    const el = scrollRef.current;
    const scrollTop = el ? el.scrollTop : 0;
    const clientHeight = el && el.clientHeight > 0 ? el.clientHeight : defaultViewportHeight;
    const next = computeWindow(scrollTop, clientHeight, count, itemSize, overscan, minVirtualCount);
    setRange((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
  }, [count, defaultViewportHeight, itemSize, minVirtualCount, overscan, scrollRef]);

  useLayoutEffect(() => {
    syncWindow();
  }, [syncWindow, resetKey]);

  const hasItems = count > 0;
  useScrollJelly(scrollRef, {
    enabled: jellyScroll && hasItems,
    resetKey,
  });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !hasItems) return;
    let endTimer: ReturnType<typeof setTimeout> | null = null;
    const clearScrolling = () => {
      if (endTimer !== null) {
        clearTimeout(endTimer);
        endTimer = null;
      }
      if (el.dataset.scrolling) {
        delete el.dataset.scrolling;
      }
    };
    const markScrolling = () => {
      markListScrollActive(320);
      if (!el.dataset.scrolling) {
        el.dataset.scrolling = '1';
      }
      if (endTimer !== null) clearTimeout(endTimer);
      endTimer = setTimeout(clearScrolling, 240);
    };
    el.addEventListener('scroll', markScrolling, { passive: true });
    el.addEventListener('pointerdown', clearScrolling, { passive: true, capture: true });
    return () => {
      el.removeEventListener('scroll', markScrolling);
      el.removeEventListener('pointerdown', clearScrolling, true);
      clearScrolling();
    };
  }, [hasItems, scrollRef]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || count <= minVirtualCount) return;
    let scrollRafId = 0;
    const onScroll = () => {
      if (scrollRafId) return;
      scrollRafId = window.requestAnimationFrame(() => {
        scrollRafId = 0;
        syncWindow();
      });
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    let resizeRafId = 0;
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (resizeRafId) return;
          resizeRafId = window.requestAnimationFrame(() => {
            resizeRafId = 0;
            syncWindow();
          });
        })
      : null;
    resizeObserver?.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      resizeObserver?.disconnect();
      if (scrollRafId) window.cancelAnimationFrame(scrollRafId);
      if (resizeRafId) window.cancelAnimationFrame(resizeRafId);
    };
  }, [count, minVirtualCount, scrollRef, syncWindow]);

  if (count <= minVirtualCount) {
    return {
      startIndex: 0,
      endIndex: count,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
    };
  }

  const startIndex = Math.min(range.start, Math.max(0, count - 1));
  const endIndex = Math.max(startIndex, Math.min(count, range.end));
  const topSpacerPx = startIndex * itemSize;
  const bottomSpacerPx = Math.max(0, (count - endIndex) * itemSize);

  return {
    startIndex,
    endIndex,
    topSpacerPx,
    bottomSpacerPx,
  };
}

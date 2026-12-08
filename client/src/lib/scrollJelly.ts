import { markListScrollActive } from './coverBorderTrim';

export const SCROLL_JELLY_CLASS = 'om-scroll-jelly-in';
export const SCROLL_JELLY_MAX_CONCURRENT = 8;
export const SCROLL_JELLY_MAX_BATCH = 6;
export const SCROLL_JELLY_FLING_PX_PER_SEC = 2200;
export const SCROLL_JELLY_FLING_COOLDOWN_MS = 280;
const SCROLL_VELOCITY_WINDOW_MS = 260;
const SCROLL_VELOCITY_MIN_WINDOW_MS = 48;
export const SCROLL_JELLY_STAGGER_MS = 28;
export const SCROLL_JELLY_MAX_STAGGER_MS = 84;
export const SCROLL_JELLY_CLEANUP_MS = 560;
export const SCROLL_JELLY_BOTTOM_ZONE_RATIO = 0.42;

export interface ScrollMotionState {
  lastScrollTop: number;
  lastScrollTs: number;
  scrollingDown: boolean;
  windowStartTs: number;
  windowDownPx: number;
  flingUntilTs: number;
}

export function createScrollMotionState(initialScrollTop = 0, now = 0): ScrollMotionState {
  return {
    lastScrollTop: initialScrollTop,
    lastScrollTs: now,
    scrollingDown: false,
    windowStartTs: now,
    windowDownPx: 0,
    flingUntilTs: 0,
  };
}

/**
 * 仅依据 passive scroll 的 scrollTop 与时间戳更新方向与甩屏保护态（0 次子元素回流读）。
 * 采用短时滚动窗口（>=48ms）估算持续下滑速度，避免普通滚轮单格 100px 脉冲误触发甩屏熔断，
 * 同时在高速连续甩屏或拖拽滚动条时迅速熔断以保障帧率。
 */
export function updateScrollMotionState(
  state: ScrollMotionState,
  nextScrollTop: number,
  now: number,
): ScrollMotionState {
  const deltaY = nextScrollTop - state.lastScrollTop;
  if (deltaY < -0.5) {
    return {
      lastScrollTop: nextScrollTop,
      lastScrollTs: now,
      scrollingDown: false,
      windowStartTs: now,
      windowDownPx: 0,
      flingUntilTs: 0,
    };
  }
  if (deltaY <= 0.5) {
    return {
      ...state,
      lastScrollTop: nextScrollTop,
      lastScrollTs: now,
    };
  }

  const gapMs = state.lastScrollTs > 0 ? Math.max(0, now - state.lastScrollTs) : SCROLL_VELOCITY_WINDOW_MS + 1;
  const resetWindow = !state.scrollingDown
    || state.windowStartTs <= 0
    || gapMs > SCROLL_VELOCITY_WINDOW_MS;

  let windowStartTs: number;
  let windowDownPx: number;
  if (resetWindow) {
    windowStartTs = now;
    windowDownPx = deltaY;
  } else if (now - state.windowStartTs > SCROLL_VELOCITY_WINDOW_MS * 1.5) {
    // 持续长距离滚动时平滑折叠半窗，避免固定周期硬清零导致甩屏保护间歇失效
    windowStartTs = now - SCROLL_VELOCITY_WINDOW_MS * 0.5;
    windowDownPx = state.windowDownPx * 0.5 + deltaY;
  } else {
    windowStartTs = state.windowStartTs;
    windowDownPx = state.windowDownPx + deltaY;
  }

  const effectiveWindowMs = Math.max(SCROLL_VELOCITY_MIN_WINDOW_MS, now - windowStartTs);
  const velocityPxPerSec = (windowDownPx * 1000) / effectiveWindowMs;
  const continuingFling = now < state.flingUntilTs && deltaY >= 24;

  const flingUntilTs = (velocityPxPerSec >= SCROLL_JELLY_FLING_PX_PER_SEC || continuingFling)
    ? Math.max(state.flingUntilTs, now + SCROLL_JELLY_FLING_COOLDOWN_MS)
    : state.flingUntilTs;

  return {
    lastScrollTop: nextScrollTop,
    lastScrollTs: now,
    scrollingDown: true,
    windowStartTs,
    windowDownPx,
    flingUntilTs,
  };
}

export function isFlingActive(state: ScrollMotionState, now: number): boolean {
  return now < state.flingUntilTs;
}

export interface VirtualRevealPlan {
  indices: number[];
  delaysMs: number[];
  skippedReason: 'none' | 'initial' | 'not_down' | 'fling' | 'batch_overflow' | 'budget_full';
}

/**
 * 为 react-window 等虚拟列表计算本次向下滚动新露头的底部索引与阶梯延迟（O(1) 整数运算）。
 */
export function planVirtualBottomReveal(input: {
  prevStopIndex: number;
  nextStopIndex: number;
  activeCount: number;
  isFlinging: boolean;
  isScrollingDown?: boolean;
  maxBatch?: number;
  maxConcurrent?: number;
}): VirtualRevealPlan {
  const maxBatch = input.maxBatch ?? SCROLL_JELLY_MAX_BATCH;
  const maxConcurrent = input.maxConcurrent ?? SCROLL_JELLY_MAX_CONCURRENT;
  if (input.prevStopIndex < 0) {
    return { indices: [], delaysMs: [], skippedReason: 'initial' };
  }
  if (input.isScrollingDown === false) {
    return { indices: [], delaysMs: [], skippedReason: 'not_down' };
  }
  const delta = input.nextStopIndex - input.prevStopIndex;
  if (delta <= 0) {
    return { indices: [], delaysMs: [], skippedReason: 'not_down' };
  }
  if (input.isFlinging) {
    return { indices: [], delaysMs: [], skippedReason: 'fling' };
  }
  if (delta > maxBatch) {
    return { indices: [], delaysMs: [], skippedReason: 'batch_overflow' };
  }
  const available = Math.max(0, maxConcurrent - input.activeCount);
  if (available <= 0) {
    return { indices: [], delaysMs: [], skippedReason: 'budget_full' };
  }
  const count = Math.min(delta, available);
  const indices: number[] = [];
  const delaysMs: number[] = [];
  for (let i = 0; i < count; i += 1) {
    indices.push(input.prevStopIndex + 1 + i);
    delaysMs.push(Math.min(i * SCROLL_JELLY_STAGGER_MS, SCROLL_JELLY_MAX_STAGGER_MS));
  }
  return { indices, delaysMs, skippedReason: 'none' };
}

export interface IntersectionRectLike {
  top: number;
  bottom: number;
  height: number;
}

/**
 * 判定 IntersectionObserver 条目是否从滚动容器底部区域进入（直接复用 IO 免费几何，不触发布局回流）。
 */
export function isEnteringFromBottom(
  entryRect: IntersectionRectLike,
  rootRect: IntersectionRectLike | null | undefined,
): boolean {
  if (!rootRect || rootRect.height <= 0) return false;
  const thresholdTop = rootRect.top + rootRect.height * SCROLL_JELLY_BOTTOM_ZONE_RATIO;
  return entryRect.top >= thresholdTop;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

class ActiveJellyBudget {
  private active = new Set<HTMLElement>();
  private cleanupTimers = new WeakMap<HTMLElement, number>();
  private cleanupHandlers = new WeakMap<HTMLElement, () => void>();

  get size(): number {
    return this.active.size;
  }

  trigger(el: HTMLElement, delayMs: number): boolean {
    if (this.active.size >= SCROLL_JELLY_MAX_CONCURRENT && !this.active.has(el)) {
      return false;
    }
    this.clearElement(el);
    el.style.setProperty('--om-jelly-delay', `${delayMs}ms`);
    el.classList.add(SCROLL_JELLY_CLASS);
    this.active.add(el);

    const finish = () => {
      this.clearElement(el);
    };
    const onAnimationEnd = (event: AnimationEvent) => {
      if (event.target !== el) return;
      finish();
    };
    el.addEventListener('animationend', onAnimationEnd);
    this.cleanupHandlers.set(el, () => {
      el.removeEventListener('animationend', onAnimationEnd);
    });
    const timer = window.setTimeout(finish, SCROLL_JELLY_CLEANUP_MS + delayMs);
    this.cleanupTimers.set(el, timer);
    return true;
  }

  clearElement(el: HTMLElement): void {
    const timer = this.cleanupTimers.get(el);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.cleanupTimers.delete(el);
    }
    const off = this.cleanupHandlers.get(el);
    if (off) {
      off();
      this.cleanupHandlers.delete(el);
    }
    el.classList.remove(SCROLL_JELLY_CLASS);
    el.style.removeProperty('--om-jelly-delay');
    this.active.delete(el);
  }

  clearAll(): void {
    for (const el of Array.from(this.active)) {
      this.clearElement(el);
    }
  }
}

export interface VirtualScrollJellyController {
  onVisibleWindowChange: (visibleStartIndex: number, visibleStopIndex: number) => void;
  reset: () => void;
  destroy: () => void;
  getActiveCount: () => number;
}

/**
 * 面向 react-window 虚拟列表的零重渲染果冻入场控制器。
 */
export function createVirtualIndexScrollJellyController(
  scrollEl: HTMLElement,
  options: {
    disabled?: () => boolean;
    resolveSlot: (scrollRoot: HTMLElement, visualIndex: number) => HTMLElement | null;
  },
): VirtualScrollJellyController {
  const budget = new ActiveJellyBudget();
  let motion = createScrollMotionState(scrollEl.scrollTop, 0);
  let prevStopIndex = -1;
  let rafId = 0;
  let pendingTrigger: Array<{ index: number; delayMs: number }> = [];

  const onScroll = () => {
    markListScrollActive(320);
    motion = updateScrollMotionState(motion, scrollEl.scrollTop, performance.now());
  };
  scrollEl.addEventListener('scroll', onScroll, { passive: true });

  const flushPending = () => {
    rafId = 0;
    const batch = pendingTrigger;
    pendingTrigger = [];
    if (batch.length === 0 || prefersReducedMotion() || options.disabled?.()) return;
    for (const item of batch) {
      const slot = options.resolveSlot(scrollEl, item.index);
      if (!slot) continue;
      budget.trigger(slot, item.delayMs);
    }
  };

  return {
    onVisibleWindowChange: (_visibleStartIndex, visibleStopIndex) => {
      const now = performance.now();
      const currentTop = scrollEl.scrollTop;
      if (currentTop !== motion.lastScrollTop) {
        motion = updateScrollMotionState(motion, currentTop, now);
      }
      if (prefersReducedMotion() || options.disabled?.()) {
        prevStopIndex = visibleStopIndex;
        return;
      }
      const isRecentDownScroll = motion.scrollingDown
        && motion.lastScrollTs > 0
        && now - motion.lastScrollTs <= 220;
      const plan = planVirtualBottomReveal({
        prevStopIndex,
        nextStopIndex: visibleStopIndex,
        activeCount: budget.size,
        isFlinging: isFlingActive(motion, now),
        isScrollingDown: isRecentDownScroll,
      });
      prevStopIndex = visibleStopIndex;
      if (plan.indices.length === 0) return;

      for (let i = 0; i < plan.indices.length; i += 1) {
        pendingTrigger.push({ index: plan.indices[i], delayMs: plan.delaysMs[i] });
      }
      if (!rafId) {
        rafId = window.requestAnimationFrame(flushPending);
      }
    },
    reset: () => {
      prevStopIndex = -1;
      pendingTrigger = [];
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      budget.clearAll();
      motion = createScrollMotionState(scrollEl.scrollTop, 0);
    },
    destroy: () => {
      scrollEl.removeEventListener('scroll', onScroll);
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      pendingTrigger = [];
      budget.clearAll();
    },
    getActiveCount: () => budget.size,
  };
}

export interface BottomScrollJellyObserverOptions {
  /** 明确指定每个需要参与动效的卡片/行选择器；未提供时自动匹配首个列表容器的直接子元素 */
  itemSelector?: string;
  /** 动态禁用判断（如纯净模式） */
  disabled?: () => boolean;
}

function collectObservableItems(scrollEl: HTMLElement, itemSelector?: string): HTMLElement[] {
  if (itemSelector) {
    return Array.from(scrollEl.querySelectorAll<HTMLElement>(itemSelector));
  }
  const children = Array.from(scrollEl.children).filter((n): n is HTMLElement => n instanceof HTMLElement);
  if (children.length === 0) return [];
  // 常见列表容器结构：scrollRoot > div.space-y-* > rows[]
  if (children.length === 1 && children[0].children.length > 0) {
    return Array.from(children[0].children).filter((n): n is HTMLElement => n instanceof HTMLElement);
  }
  return children;
}

/**
 * 面向原生滚动容器的底部果冻入场观察器（单 IntersectionObserver + 浅层 MutationObserver，零回流）。
 */
export function createBottomScrollJellyObserver(
  scrollEl: HTMLElement,
  options: BottomScrollJellyObserverOptions = {},
): { refresh: () => void; destroy: () => void } {
  if (typeof IntersectionObserver === 'undefined') {
    return { refresh: () => {}, destroy: () => {} };
  }

  const budget = new ActiveJellyBudget();
  const observed = new WeakSet<HTMLElement>();
  const revealed = new WeakSet<HTMLElement>();
  let motion = createScrollMotionState(scrollEl.scrollTop, performance.now());
  let initializedAt = performance.now();
  let destroyed = false;
  let refreshRaf = 0;

  const onScroll = () => {
    markListScrollActive(320);
    motion = updateScrollMotionState(motion, scrollEl.scrollTop, performance.now());
  };
  scrollEl.addEventListener('scroll', onScroll, { passive: true });

  const io = new IntersectionObserver(
    (entries) => {
      if (destroyed || prefersReducedMotion() || options.disabled?.()) return;
      const now = performance.now();
      // 刚绑定/切换 Tab 后首个 IO 回调周期内直接放行已可见节点，避免首屏乱跳
      const isInitialBurst = now - initializedAt < 140 && scrollEl.scrollTop <= 2;
      const flinging = isFlingActive(motion, now);

      const enteringFromBottom: HTMLElement[] = [];

      for (const entry of entries) {
        const target = entry.target;
        if (!(target instanceof HTMLElement)) continue;

        if (!entry.isIntersecting) {
          // 仅当元素从底边滚出视口时重置状态，允许之后再次向下滚动时重新果冻上浮
          if (entry.rootBounds && entry.boundingClientRect.top >= entry.rootBounds.bottom - 4) {
            revealed.delete(target);
          }
          continue;
        }

        if (isInitialBurst) {
          revealed.add(target);
          continue;
        }

        if (revealed.has(target)) continue;
        revealed.add(target);

        if (!flinging && motion.scrollingDown && isEnteringFromBottom(entry.boundingClientRect, entry.rootBounds)) {
          enteringFromBottom.push(target);
        }
      }

      if (flinging || enteringFromBottom.length === 0 || enteringFromBottom.length > SCROLL_JELLY_MAX_BATCH) return;

      let triggered = 0;
      for (const el of enteringFromBottom) {
        if (budget.size >= SCROLL_JELLY_MAX_CONCURRENT) break;
        const delayMs = Math.min(triggered * SCROLL_JELLY_STAGGER_MS, SCROLL_JELLY_MAX_STAGGER_MS);
        if (budget.trigger(el, delayMs)) {
          triggered += 1;
        }
      }
    },
    {
      root: scrollEl,
      threshold: 0.02,
      rootMargin: '0px 0px -2px 0px',
    },
  );

  const scanAndObserve = () => {
    if (destroyed) return;
    const items = collectObservableItems(scrollEl, options.itemSelector);
    for (const item of items) {
      if (observed.has(item)) continue;
      observed.add(item);
      io.observe(item);
    }
  };

  scanAndObserve();

  // 仅监听滚动容器及其直接包装层（浅层 childList），不启用全子树监听以防大 DOM 树开销
  const observedContainers = new Set<Element>();
  const mo = typeof MutationObserver !== 'undefined'
    ? new MutationObserver(() => {
        if (refreshRaf) return;
        refreshRaf = window.requestAnimationFrame(() => {
          refreshRaf = 0;
          attachMutationTargets();
          scanAndObserve();
        });
      })
    : null;

  const attachMutationTargets = () => {
    if (!mo || destroyed) return;
    if (!observedContainers.has(scrollEl)) {
      observedContainers.add(scrollEl);
      mo.observe(scrollEl, { childList: true });
    }
    for (const child of Array.from(scrollEl.children)) {
      if (!observedContainers.has(child)) {
        observedContainers.add(child);
        mo.observe(child, { childList: true });
      }
      // 仅对浅层布局包装节点（如设置页 section / 热榜歌单网格容器）多观察一层，避免大列表全子树监听
      if ((child.tagName === 'DIV' || child.tagName === 'SECTION') && child.children.length <= 16) {
        for (const grand of Array.from(child.children)) {
          if ((grand.tagName === 'DIV' || grand.tagName === 'SECTION') && !observedContainers.has(grand)) {
            observedContainers.add(grand);
            mo.observe(grand, { childList: true });
          }
        }
      }
    }
  };
  attachMutationTargets();

  return {
    refresh: () => {
      initializedAt = performance.now();
      motion = createScrollMotionState(scrollEl.scrollTop, initializedAt);
      attachMutationTargets();
      scanAndObserve();
    },
    destroy: () => {
      destroyed = true;
      scrollEl.removeEventListener('scroll', onScroll);
      if (refreshRaf) {
        window.cancelAnimationFrame(refreshRaf);
        refreshRaf = 0;
      }
      mo?.disconnect();
      io.disconnect();
      budget.clearAll();
    },
  };
}

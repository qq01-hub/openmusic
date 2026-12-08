import {
  memo,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MutableRefObject,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { isHostPageHidden, subscribeHostVisibility } from '../../hooks/useVisualRenderPolicy';
import { isMobileDevice } from '../../lib/audioUnlock';
import {
  AGY_DARK_FROST_PALETTE,
  AGY_DARK_SNOW_PALETTE,
  clamp,
  createAgySnowSimulation,
  renderAgyFrostOverlay,
  type AgySnowSimulation,
  type AgySnowVariant,
} from '../../lib/homeSnowEngine';
import { isWeakPlaybackDevice } from '../../lib/weakPlaybackDevice';

export interface HomeSnowStageProps {
  paused?: boolean;
  subscribeScrollPause?: (listener: (paused: boolean) => void) => () => void;
  headerRef: RefObject<HTMLDivElement | null>;
  consoleDriftHostRef: RefObject<HTMLDivElement | null>;
  consoleFrostHostRef: RefObject<HTMLDivElement | null>;
  consolePuffHandlerRef?: MutableRefObject<((cleared?: boolean) => void) | null>;
}

interface TargetRuntime {
  variant: AgySnowVariant;
  driftHost: HTMLDivElement;
  frostHost: HTMLDivElement;
  snowCanvas: HTMLCanvasElement | null;
  frostCanvas: HTMLCanvasElement | null;
  snowCtx: CanvasRenderingContext2D | null;
  frostCtx: CanvasRenderingContext2D | null;
  sim: AgySnowSimulation;
  frostW: number;
  frostH: number;
  frostTopRightR: number;
  frostBottomLeftR: number;
  frostGrow: number;
  lastHostW: number;
  lastFallH: number;
  lastRadius: number;
  lastDpr: number;
  lastRidgePuffAt: number;
  inView: boolean;
  cachedRect: DOMRect | null;
}

const FROST_WRAPPER_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  overflow: 'hidden',
  borderRadius: 'inherit',
  pointerEvents: 'none',
};

const SNOW_WRAPPER_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  contain: 'layout',
};

function readCornerRadius(
  style: CSSStyleDeclaration,
  prop: 'borderTopLeftRadius' | 'borderTopRightRadius' | 'borderBottomLeftRadius',
  width: number,
  height: number,
): number {
  const parsed = Number.parseFloat(style[prop]);
  if (!Number.isFinite(parsed) || parsed <= 0) return 20;
  return Math.min(parsed, width * 0.5, height * 0.5);
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function resolveFlakeCount(variant: AgySnowVariant, hostWidth: number, reducedMotion: boolean): number {
  const weak = isWeakPlaybackDevice();
  const mobile = isMobileDevice() || hostWidth < 520;
  let base = variant === 'console'
    ? (weak ? 20 : mobile ? 24 : 34)
    : (weak ? 24 : mobile ? 22 : clamp(Math.round(hostWidth / 24), 24, 52));
  if (reducedMotion) base = Math.max(16, Math.round(base * 0.8));
  return base;
}

function setupCanvasBacking(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  dpr: number,
): CanvasRenderingContext2D | null {
  const w = Math.max(0, Math.round(cssWidth));
  const h = Math.max(0, Math.round(cssHeight));
  const targetW = Math.max(1, Math.round(w * dpr));
  const targetH = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/**
 * 1:1 复刻 Google Antigravity（holiday-snow-overlay + holiday-frost-overlay）：
 * - 居中控制台（输入框）正上方飘雪 + 1px 波浪积雪线 + 输入轻吹雪粒子 + 内壁右上/左下冰霜晶蕨
 * - 顶部悬浮顶栏正上方飘雪 + 顶沿波浪积雪线 + 内壁右上/左下冰霜晶蕨
 * - 严格保留站点原有配色，不扩散至页面边缘大空白区或底部大厅
 */
const HomeSnowStage = memo(function HomeSnowStage({
  paused = false,
  subscribeScrollPause,
  headerRef,
  consoleDriftHostRef,
  consoleFrostHostRef,
  consolePuffHandlerRef,
}: HomeSnowStageProps) {
  const headerSnowCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const headerFrostCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const consoleSnowCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const consoleFrostCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const scrollPausedRef = useRef(false);
  const syncLoopStateRef = useRef<(() => void) | null>(null);
  const invalidateRectsRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    syncLoopStateRef.current?.();
  }, [paused]);

  useEffect(() => {
    if (!subscribeScrollPause) {
      scrollPausedRef.current = false;
      syncLoopStateRef.current?.();
      return;
    }
    return subscribeScrollPause((nextPaused) => {
      invalidateRectsRef.current?.();
      if (scrollPausedRef.current === nextPaused) return;
      scrollPausedRef.current = nextPaused;
      syncLoopStateRef.current?.();
    });
  }, [subscribeScrollPause]);

  const [targets, setTargets] = useState<{
    header: HTMLDivElement | null;
    consoleDrift: HTMLDivElement | null;
    consoleFrost: HTMLDivElement | null;
  }>({ header: null, consoleDrift: null, consoleFrost: null });

  useEffect(() => {
    let rafId = 0;
    const capture = () => {
      const next = {
        header: headerRef.current,
        consoleDrift: consoleDriftHostRef.current,
        consoleFrost: consoleFrostHostRef.current,
      };
      setTargets((prev) => (
        prev.header === next.header
        && prev.consoleDrift === next.consoleDrift
        && prev.consoleFrost === next.consoleFrost
          ? prev
          : next
      ));
      if (!next.header || !next.consoleDrift || !next.consoleFrost) {
        rafId = window.requestAnimationFrame(capture);
      }
    };
    capture();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [headerRef, consoleDriftHostRef, consoleFrostHostRef]);

  useEffect(() => {
    if (!targets.header && (!targets.consoleDrift || !targets.consoleFrost)) return;

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = prefersReducedMotion();
    let dpr = Math.min(1.5, window.devicePixelRatio || 1);

    const runtimes: TargetRuntime[] = [];
    if (targets.header) {
      runtimes.push({
        variant: 'header',
        driftHost: targets.header,
        frostHost: targets.header,
        snowCanvas: headerSnowCanvasRef.current,
        frostCanvas: headerFrostCanvasRef.current,
        snowCtx: null,
        frostCtx: null,
        sim: createAgySnowSimulation('header', 19),
        frostW: 0,
        frostH: 0,
        frostTopRightR: 20,
        frostBottomLeftR: 20,
        frostGrow: reducedMotion ? 1 : 0,
        lastHostW: 0,
        lastFallH: 0,
        lastRadius: -1,
        lastDpr: 0,
        lastRidgePuffAt: 0,
        inView: true,
        cachedRect: null,
      });
    }
    if (targets.consoleDrift && targets.consoleFrost) {
      runtimes.push({
        variant: 'console',
        driftHost: targets.consoleDrift,
        frostHost: targets.consoleFrost,
        snowCanvas: consoleSnowCanvasRef.current,
        frostCanvas: consoleFrostCanvasRef.current,
        snowCtx: null,
        frostCtx: null,
        sim: createAgySnowSimulation('console', 5),
        frostW: 0,
        frostH: 0,
        frostTopRightR: 20,
        frostBottomLeftR: 20,
        frostGrow: reducedMotion ? 1 : 0,
        lastHostW: 0,
        lastFallH: 0,
        lastRadius: -1,
        lastDpr: 0,
        lastRidgePuffAt: 0,
        inView: true,
        cachedRect: null,
      });
    }

    const consoleRuntime = runtimes.find((item) => item.variant === 'console') ?? null;

    const paintFrost = (item: TargetRuntime) => {
      if (!item.frostCtx || item.frostW <= 0 || item.frostH <= 0) return;
      item.frostCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderAgyFrostOverlay({
        ctx: item.frostCtx,
        width: item.frostW,
        height: item.frostH,
        grow: reducedMotion ? 1 : item.frostGrow,
        topRightRadius: item.frostTopRightR,
        bottomLeftRadius: item.frostBottomLeftR,
        variant: item.variant,
        palette: AGY_DARK_FROST_PALETTE,
      });
    };

    const syncTarget = (item: TargetRuntime, forceFrost = false) => {
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
      item.cachedRect = null;
      item.snowCanvas = item.variant === 'header' ? headerSnowCanvasRef.current : consoleSnowCanvasRef.current;
      item.frostCanvas = item.variant === 'header' ? headerFrostCanvasRef.current : consoleFrostCanvasRef.current;

      const hostW = Math.min(Math.round(item.driftHost.clientWidth), window.innerWidth);
      const hostH = Math.round(item.driftHost.clientHeight);
      if (hostW < 40 || hostH < 20) return;

      const driftStyle = window.getComputedStyle(item.driftHost);
      const topRadius = Math.round(readCornerRadius(driftStyle, 'borderTopLeftRadius', hostW, hostH));
      // 顶栏用 offsetTop 读取真实顶部留白（约 24px），不受入场 transform 偏移干扰；控制台固定 AGY 同款 96px
      const fallHeight = item.variant === 'header'
        ? clamp(Math.round(item.driftHost.offsetTop || 24), 24, 48)
        : 96;

      const snowNeedsResize =
        hostW !== item.lastHostW
        || fallHeight !== item.lastFallH
        || topRadius !== item.lastRadius
        || dpr !== item.lastDpr
        || !item.snowCtx;

      if (snowNeedsResize && item.snowCanvas) {
        item.sim.resize(hostW, topRadius, {
          fallHeight,
          flakeCount: resolveFlakeCount(item.variant, hostW, reducedMotion),
        });
        const { offsetLeft, offsetTop, canvasWidth, canvasHeight } = item.sim.layout;
        item.snowCanvas.style.left = `${offsetLeft}px`;
        item.snowCanvas.style.top = `${offsetTop}px`;
        item.snowCtx = setupCanvasBacking(item.snowCanvas, canvasWidth, canvasHeight, dpr);
        if (item.snowCtx) {
          item.sim.stepAndDraw(item.snowCtx, 0, 0, AGY_DARK_SNOW_PALETTE, 1);
        }
      }

      const frostW = Math.min(Math.round(item.frostHost.clientWidth || hostW), window.innerWidth);
      const frostH = Math.round(item.frostHost.clientHeight || hostH);
      const frostStyle = item.frostHost === item.driftHost
        ? driftStyle
        : window.getComputedStyle(item.frostHost);
      const trR = readCornerRadius(frostStyle, 'borderTopRightRadius', frostW, frostH);
      const blR = readCornerRadius(frostStyle, 'borderBottomLeftRadius', frostW, frostH);

      const frostNeedsResize =
        forceFrost
        || frostW !== item.frostW
        || frostH !== item.frostH
        || Math.abs(trR - item.frostTopRightR) >= 1
        || Math.abs(blR - item.frostBottomLeftR) >= 1
        || dpr !== item.lastDpr
        || !item.frostCtx;

      if (frostNeedsResize && item.frostCanvas && frostW > 0 && frostH > 0) {
        item.frostW = frostW;
        item.frostH = frostH;
        item.frostTopRightR = trR;
        item.frostBottomLeftR = blR;
        item.frostCtx = setupCanvasBacking(item.frostCanvas, frostW, frostH, dpr);
        paintFrost(item);
      }

      item.lastHostW = hostW;
      item.lastFallH = fallHeight;
      item.lastRadius = topRadius;
      item.lastDpr = dpr;
    };

    const syncAll = (forceFrost = false) => {
      for (const item of runtimes) {
        syncTarget(item, forceFrost);
      }
    };

    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => syncAll(true))
      : null;
    const intersectionObserver = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => {
          for (const entry of entries) {
            for (const item of runtimes) {
              if (item.driftHost === entry.target) {
                item.inView = entry.isIntersecting;
              }
            }
          }
          syncLoopState();
        }, { rootMargin: '120px' })
      : null;

    for (const item of runtimes) {
      resizeObserver?.observe(item.driftHost);
      if (item.frostHost !== item.driftHost) resizeObserver?.observe(item.frostHost);
      intersectionObserver?.observe(item.driftHost);
    }

    const invalidateRects = () => {
      for (const item of runtimes) {
        item.cachedRect = null;
      }
    };
    invalidateRectsRef.current = invalidateRects;

    const handleResize = () => syncAll(true);
    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('scroll', invalidateRects, { passive: true, capture: true });

    let lastPuffAt = 0;
    if (consolePuffHandlerRef) {
      consolePuffHandlerRef.current = (cleared = false) => {
        if (pausedRef.current || isHostPageHidden() || !consoleRuntime || !consoleRuntime.inView) return;
        const now = performance.now();
        if (cleared) {
          lastPuffAt = now;
          consoleRuntime.sim.puff(reducedMotion ? 8 : 14, 0.55);
        } else if (now - lastPuffAt > 90) {
          lastPuffAt = now;
          consoleRuntime.sim.puff(reducedMotion ? 3 : 5, 0.84);
        }
      };
    }

    // 鼠标拂过/轻点飘雪区与顶沿积雪线时触发 AGY 风格雪尘飘起反馈（rAF 合批，缓存 rect 避免布局抖动）
    let pointerRafId = 0;
    let prevPointerX: number | null = null;
    let prevPointerY: number | null = null;
    let latestPointerX = 0;
    let latestPointerY = 0;

    const resetPointerTracking = () => {
      if (pointerRafId) {
        window.cancelAnimationFrame(pointerRafId);
        pointerRafId = 0;
      }
      prevPointerX = null;
      prevPointerY = null;
    };

    const applyPointerDisturb = (clientX: number, clientY: number, dx: number, dy: number, forceRidgePuff = false) => {
      if (pausedRef.current || scrollPausedRef.current || isHostPageHidden()) return;
      const now = performance.now();
      const moveDist = Math.hypot(dx, dy);
      const intensity = reducedMotion ? 0.65 : 1;

      for (const item of runtimes) {
        if (!item.inView) continue;
        const rect = item.cachedRect ?? item.driftHost.getBoundingClientRect();
        item.cachedRect = rect;
        if (rect.width <= 0 || rect.height <= 0) continue;
        const { overhangX, fallHeight, belowHeight } = item.sim.layout;
        if (
          clientX < rect.left - overhangX
          || clientX > rect.right + overhangX
          || clientY < rect.top - fallHeight
          || clientY > rect.top + Math.min(20, belowHeight)
        ) {
          continue;
        }
        const canvasX = clientX - rect.left + overhangX;
        const canvasY = clientY - rect.top + fallHeight;
        const allowRidgePuff = forceRidgePuff || (moveDist >= 2.5 && now - item.lastRidgePuffAt >= 42);
        const puffed = item.sim.disturbAt(canvasX, canvasY, dx, dy, {
          allowRidgePuff,
          intensity: forceRidgePuff ? intensity * 1.15 : intensity,
        });
        if (puffed && allowRidgePuff) {
          item.lastRidgePuffAt = now;
        }
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || pausedRef.current || scrollPausedRef.current || isHostPageHidden()) return;
      latestPointerX = event.clientX;
      latestPointerY = event.clientY;
      if (pointerRafId) return;
      pointerRafId = window.requestAnimationFrame(() => {
        pointerRafId = 0;
        const dx = prevPointerX === null ? 0 : clamp(latestPointerX - prevPointerX, -40, 40);
        const dy = prevPointerY === null ? 0 : clamp(latestPointerY - prevPointerY, -40, 40);
        prevPointerX = latestPointerX;
        prevPointerY = latestPointerY;
        applyPointerDisturb(latestPointerX, latestPointerY, dx, dy, false);
      });
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || pausedRef.current || isHostPageHidden()) return;
      prevPointerX = event.clientX;
      prevPointerY = event.clientY;
      applyPointerDisturb(event.clientX, event.clientY, 0, -14, true);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('blur', resetPointerTracking);
    document.documentElement.addEventListener('pointerleave', resetPointerTracking);

    syncAll(true);

    let rafId = 0;
    let timerId: number | null = null;
    let running = false;
    let lastDrawTs = 0;
    let lastStepTs = 0;
    let elapsedSec = 0;

    const hasVisibleTarget = () => runtimes.some((item) => item.inView);
    const shouldAnimate = () => !pausedRef.current && !scrollPausedRef.current && !isHostPageHidden() && hasVisibleTarget();

    const clearScheduledFrame = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const scheduleNext = (highFreq: boolean) => {
      if (!running || !shouldAnimate()) return;
      if (highFreq) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        // 30fps 节能节奏下休眠等待下一帧，避免高刷屏空转 120Hz rAF 唤醒主线程 Style Recalc
        timerId = window.setTimeout(() => {
          timerId = null;
          if (!running || !shouldAnimate()) return;
          rafId = window.requestAnimationFrame(tick);
        }, 32);
      }
    };

    const tick = (ts: number) => {
      rafId = 0;
      if (!running || !shouldAnimate()) {
        running = false;
        lastDrawTs = 0;
        lastStepTs = 0;
        return;
      }

      const anyActivePuffOrGrow = runtimes.some(
        (item) => item.sim.hasActiveMotion() || (!reducedMotion && item.frostGrow < 0.997),
      );
      if (!anyActivePuffOrGrow && lastDrawTs > 0 && ts - lastDrawTs < 30) {
        scheduleNext(false);
        return;
      }

      const rawDt = lastStepTs > 0 ? Math.min(0.05, (ts - lastStepTs) / 1000) : 0.016;
      lastDrawTs = ts;
      lastStepTs = ts;
      const speedScale = reducedMotion ? 0.65 : 1;
      elapsedSec += rawDt * speedScale;

      for (const item of runtimes) {
        if (!item.inView) continue;

        if (item.snowCtx) {
          item.snowCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          item.sim.stepAndDraw(item.snowCtx, elapsedSec, rawDt, AGY_DARK_SNOW_PALETTE, speedScale);
        }

        if (!reducedMotion && item.frostGrow < 1 && item.frostCtx) {
          const diff = 1 - item.frostGrow;
          if (diff > 0.003) {
            item.frostGrow += diff * Math.min(1, rawDt * 1.35);
          } else {
            item.frostGrow = 1;
          }
          paintFrost(item);
        }
      }

      scheduleNext(anyActivePuffOrGrow);
    };

    function syncLoopState() {
      if (shouldAnimate()) {
        if (!running) {
          running = true;
          lastDrawTs = 0;
          lastStepTs = 0;
          syncAll(false);
          rafId = window.requestAnimationFrame(tick);
        }
      } else {
        running = false;
        clearScheduledFrame();
        lastDrawTs = 0;
        lastStepTs = 0;
      }
    }

    const onReducedMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      for (const item of runtimes) {
        if (reducedMotion) item.frostGrow = 1;
        item.lastHostW = 0;
      }
      syncAll(true);
    };
    reducedMotionQuery.addEventListener?.('change', onReducedMotionChange);
    const unsubscribeVisibility = subscribeHostVisibility(() => {
      syncLoopState();
    });

    syncLoopStateRef.current = syncLoopState;
    syncLoopState();

    return () => {
      syncLoopStateRef.current = null;
      invalidateRectsRef.current = null;
      running = false;
      clearScheduledFrame();
      if (consolePuffHandlerRef) consolePuffHandlerRef.current = null;
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', invalidateRects, true);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('blur', resetPointerTracking);
      document.documentElement.removeEventListener('pointerleave', resetPointerTracking);
      resetPointerTracking();
      reducedMotionQuery.removeEventListener?.('change', onReducedMotionChange);
      unsubscribeVisibility();
    };
  }, [targets, consolePuffHandlerRef]);

  return (
    <>
      {targets.header && createPortal(
        <>
          <div aria-hidden="true" style={FROST_WRAPPER_STYLE} className="z-0">
            <canvas
              ref={headerFrostCanvasRef}
              className="pointer-events-none absolute left-0 top-0 block"
            />
          </div>
          <div aria-hidden="true" style={SNOW_WRAPPER_STYLE} className="z-[20]">
            <canvas
              ref={headerSnowCanvasRef}
              className="pointer-events-none absolute block"
            />
          </div>
        </>,
        targets.header,
      )}
      {targets.consoleFrost && createPortal(
        <div aria-hidden="true" style={FROST_WRAPPER_STYLE} className="z-[1]">
          <canvas
            ref={consoleFrostCanvasRef}
            className="pointer-events-none absolute left-0 top-0 block"
          />
        </div>,
        targets.consoleFrost,
      )}
      {targets.consoleDrift && createPortal(
        <div aria-hidden="true" style={SNOW_WRAPPER_STYLE} className="z-[20]">
          <canvas
            ref={consoleSnowCanvasRef}
            className="pointer-events-none absolute block"
          />
        </div>,
        targets.consoleDrift,
      )}
    </>
  );
});

export default HomeSnowStage;

import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { isWeakPlaybackDevice } from '../../lib/weakPlaybackDevice';
import { isMobileDevice } from '../../lib/audioUnlock';

const Aurora = lazy(() => import('./Aurora'));

const BRAND_STOPS = ['#ff4d55', '#f472b6', '#c084fc'];

const BACKDROP_LAYER_STYLE: CSSProperties = {
  contain: 'strict',
  isolation: 'isolate',
  transform: 'translate3d(0, 0, 0)',
};

const AURORA_LAYER_BASE_STYLE: CSSProperties = {
  transform: 'translate3d(0, 0, 0)',
};

let cachedWebgl2Support: boolean | null = null;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function hasWebgl2Support(): boolean {
  if (cachedWebgl2Support !== null) return cachedWebgl2Support;
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    cachedWebgl2Support = Boolean(context);
  } catch {
    cachedWebgl2Support = false;
  }
  return cachedWebgl2Support;
}

function canUseAurora(): boolean {
  if (typeof window === 'undefined') return false;
  if (prefersReducedMotion()) return false;
  if (isWeakPlaybackDevice()) return false;
  if (isMobileDevice()) return false;
  return hasWebgl2Support();
}

function StaticGlow() {
  return (
    <div
      className="absolute inset-0"
      style={{
        backgroundImage:
          'radial-gradient(ellipse 78% 60% at 14% -4%, rgba(255,77,85,0.26), transparent 72%), radial-gradient(ellipse 72% 58% at 86% -4%, rgba(192,132,252,0.22), transparent 74%), radial-gradient(ellipse 58% 48% at 50% -2%, rgba(244,114,182,0.14), transparent 78%)',
      }}
    />
  );
}

/** 首页背景保留原版静态渐变，动态极光完成首帧绘制后柔和淡入，挂起时仅停帧不卸载 WebGL 上下文 */
export default function HomeAuroraBackdrop({
  paused = false,
  deferMount = false,
  subscribeSoftPause,
}: {
  paused?: boolean;
  /** 开屏阶段延迟初始化 WebGL，避免抢占首屏；一旦挂载完成不再随弹层反复销毁重建 */
  deferMount?: boolean;
  roomCount?: number;
  subscribeSoftPause?: (listener: (paused: boolean) => void) => () => void;
}) {
  const [mounted, setMounted] = useState(() => !deferMount && canUseAurora());
  const [unavailable, setUnavailable] = useState(false);
  const [auroraReady, setAuroraReady] = useState(false);
  const readyRafRef = useRef(0);
  const cancelReadyRaf = useCallback(() => {
    if (readyRafRef.current) {
      window.cancelAnimationFrame(readyRafRef.current);
      readyRafRef.current = 0;
    }
  }, []);
  const handleUnavailable = useCallback(() => {
    cancelReadyRaf();
    setUnavailable(true);
    setMounted(false);
    setAuroraReady(false);
  }, [cancelReadyRaf]);
  const handleReady = useCallback(() => {
    cancelReadyRaf();
    // 让浏览器先以 opacity: 0 合成首帧已绘制好的 WebGL 画布，再在下一帧平滑淡入
    readyRafRef.current = window.requestAnimationFrame(() => {
      readyRafRef.current = 0;
      setAuroraReady(true);
    });
  }, [cancelReadyRaf]);

  useEffect(() => {
    if (!deferMount && !unavailable && !mounted && canUseAurora()) {
      setMounted(true);
    }
  }, [deferMount, mounted, unavailable]);

  useEffect(() => cancelReadyRaf, [cancelReadyRaf]);

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={BACKDROP_LAYER_STYLE}
      aria-hidden
    >
      <StaticGlow />
      {mounted && !unavailable && (
        <Suspense fallback={null}>
          <div
            className="absolute inset-0 transition-opacity duration-700 ease-out"
            style={{
              ...AURORA_LAYER_BASE_STYLE,
              willChange: auroraReady ? undefined : 'opacity',
              opacity: auroraReady ? 0.64 : 0,
            }}
          >
            <Aurora
              colorStops={BRAND_STOPS}
              amplitude={1.05}
              blend={0.62}
              speed={0.55}
              verticalFade
              paused={paused}
              subscribeSoftPause={subscribeSoftPause}
              onReady={handleReady}
              onUnavailable={handleUnavailable}
            />
          </div>
        </Suspense>
      )}
    </div>
  );
}

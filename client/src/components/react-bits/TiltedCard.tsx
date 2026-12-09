import {
  useCallback,
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type MouseEventHandler,
  type ReactNode,
} from 'react';

export interface TiltedCardProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** 最大倾斜角度，默认 12 */
  rotateAmplitude?: number;
  /** hover 放大，默认 1.02 */
  scaleOnHover?: number;
  /** 跟手红色聚光（与卡片同层变换，避免外层描边错位） */
  spotlightColor?: string;
  disabled?: boolean;
  /** 滚动期间跳过合成 mouseenter/mousemove 触发的 3D 倾斜与布局测量，避免滚屏卡顿 */
  isScrolling?: () => boolean;
  onClick?: () => void;
  'data-guide'?: string;
}

/**
 * React Bits TiltedCard — 3D 倾斜 + 高光跟随（button 形态，用于房间卡片）。
 */
export default function TiltedCard({
  children,
  className = '',
  style: externalStyle,
  rotateAmplitude = 12,
  scaleOnHover = 1.02,
  spotlightColor,
  disabled = false,
  isScrolling,
  onClick,
  'data-guide': dataGuide,
}: TiltedCardProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const rafRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const reduceRef = useRef(false);
  const rectRef = useRef<DOMRect | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const invalidateCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    reduceRef.current =
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
      || window.matchMedia('(pointer: coarse)').matches;
  }, []);

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const clearRectCache = useCallback(() => {
    rectRef.current = null;
    invalidateCleanupRef.current?.();
    invalidateCleanupRef.current = null;
  }, []);

  const ensureRectInvalidation = useCallback(() => {
    if (invalidateCleanupRef.current) return;
    const invalidate = () => {
      rectRef.current = null;
    };
    window.addEventListener('scroll', invalidate, { passive: true, capture: true });
    window.addEventListener('resize', invalidate, { passive: true });
    invalidateCleanupRef.current = () => {
      window.removeEventListener('scroll', invalidate, true);
      window.removeEventListener('resize', invalidate);
    };
  }, []);

  const onEnter: MouseEventHandler<HTMLButtonElement> = (e) => {
    if (disabled || reduceRef.current) return;
    // 滚动过程中卡片从静止指针下滑过时会触发合成 mouseenter；仅记录入口坐标，等真实鼠标移动再开启 3D 倾斜
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    clearSettleTimer();
  };

  const reset = useCallback(() => {
    clearRectCache();
    clearSettleTimer();
    lastPointerRef.current = null;
    const el = ref.current;
    if (!el) return;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (el.dataset.tilting === 'true') {
      el.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg) scale(1)';
      el.style.setProperty('--tc-mx', '50%');
      el.style.setProperty('--tc-my', '50%');
      // 等回弹动画结束后卸载 3D 合成层，避免所有闲置卡片常驻 preserve-3d 渲染面
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        el.style.transform = '';
        el.style.willChange = '';
        delete el.dataset.tilting;
      }, 220);
    } else {
      el.style.transform = '';
      el.style.willChange = '';
    }
  }, [clearRectCache, clearSettleTimer]);

  const onMove: MouseEventHandler<HTMLButtonElement> = (e) => {
    if (disabled || reduceRef.current || isScrolling?.()) return;
    const prevPointer = lastPointerRef.current;
    if (prevPointer && prevPointer.x === e.clientX && prevPointer.y === e.clientY) return;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    const el = ref.current;
    if (!el) return;
    ensureRectInvalidation();
    const rect = rectRef.current ?? el.getBoundingClientRect();
    rectRef.current = rect;
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      if (isScrolling?.()) return;
      clearSettleTimer();
      el.dataset.tilting = 'true';
      el.style.willChange = 'transform';
      const rx = ((0.5 - py) * rotateAmplitude).toFixed(2);
      const ry = ((px - 0.5) * rotateAmplitude * 1.15).toFixed(2);
      el.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg) scale(${scaleOnHover})`;
      el.style.setProperty('--tc-mx', `${px * 100}%`);
      el.style.setProperty('--tc-my', `${py * 100}%`);
    });
  };

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    clearSettleTimer();
    clearRectCache();
  }, [clearRectCache, clearSettleTimer]);

  const style: CSSProperties | undefined = disabled
    ? externalStyle
    : {
        ...externalStyle,
        transition: 'transform 0.18s ease-out, border-color 0.24s ease',
      };

  const buttonProps: ButtonHTMLAttributes<HTMLButtonElement> = {
    type: 'button',
    onClick,
    onMouseEnter: onEnter,
    onMouseMove: onMove,
    onMouseLeave: reset,
    className: `rb-tilted-card relative ${className}`.trim(),
    style,
  };

  return (
    <button ref={ref} data-guide={dataGuide} {...buttonProps}>
      {!disabled && spotlightColor && (
        <div
          aria-hidden
          className="rb-tilted-card__spotlight pointer-events-none absolute inset-0 z-[1] opacity-0 transition-opacity duration-300"
          style={{
            background: `radial-gradient(520px circle at var(--tc-mx, 50%) var(--tc-my, 50%), ${spotlightColor}, transparent 55%)`,
          }}
        />
      )}
      {!disabled && (
        <div
          aria-hidden
          className="rb-tilted-card__glare pointer-events-none absolute inset-0 z-10 opacity-0 transition-opacity duration-300"
        />
      )}
      <div className="rb-tilted-card__content relative z-[2]">
        {children}
      </div>
    </button>
  );
}

import {
  useCallback,
  useEffect,
  useRef,
  type CSSProperties,
  type MouseEventHandler,
  type ReactNode,
} from 'react';

export interface MagnetProps {
  children: ReactNode;
  className?: string;
  /** 磁吸强度，0–1，默认 0.35 */
  strength?: number;
  /** 最大位移 px */
  maxOffset?: number;
  disabled?: boolean;
}

/** React Bits Magnet — 指针靠近时按钮被轻柔吸过去。 */
export default function Magnet({
  children,
  className = '',
  strength = 0.32,
  maxOffset = 10,
  disabled = false,
}: MagnetProps) {
  const ref = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const reduceRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    reduceRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const onEnter: MouseEventHandler<HTMLDivElement> = () => {
    if (disabled || reduceRef.current) return;
    const el = ref.current;
    if (!el) return;
    clearSettleTimer();
    rectRef.current = el.getBoundingClientRect();
  };

  const reset = useCallback(() => {
    rectRef.current = null;
    clearSettleTimer();
    const el = ref.current;
    if (!el) return;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    el.style.transform = 'translate3d(0px, 0px, 0)';
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = null;
      el.style.transform = '';
      el.style.willChange = '';
    }, 240);
  }, [clearSettleTimer]);

  const onMove: MouseEventHandler<HTMLDivElement> = (e) => {
    if (disabled || reduceRef.current) return;
    const el = ref.current;
    if (!el) return;
    const rect = rectRef.current ?? el.getBoundingClientRect();
    rectRef.current = rect;
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    const tx = Math.max(-maxOffset, Math.min(maxOffset, dx * strength));
    const ty = Math.max(-maxOffset, Math.min(maxOffset, dy * strength));
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      clearSettleTimer();
      el.style.willChange = 'transform';
      el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
    });
  };

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    clearSettleTimer();
  }, [clearSettleTimer]);

  const style: CSSProperties | undefined = disabled
    ? undefined
    : {
        transition: 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
      };

  return (
    <div
      ref={ref}
      className={className}
      style={style}
      onMouseEnter={onEnter}
      onMouseMove={onMove}
      onMouseLeave={reset}
    >
      {children}
    </div>
  );
}

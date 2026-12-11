import { forwardRef, memo, useRef, useCallback, useState, useEffect, useImperativeHandle } from 'react';
import { formatDuration } from '../api/music';

export interface ProgressBarHandle {
  /** 零 React 重渲染直接更新进度条填充与滑块（拖拽释放期内自动让位于用户拖拽位置） */
  setLiveProgress: (pct: number) => void;
}

interface Props {
  progress: number;
  duration: number;
  onSeek: (time: number) => void;
  disabled?: boolean;
  className?: string;
  trackClassName?: string;
  fillClassName?: string;
  thumbClassName?: string;
  showThumb?: boolean;
  variant?: 'default' | 'mineradio';
}

const ProgressBar = forwardRef<ProgressBarHandle, Props>(function ProgressBar({
  progress,
  duration,
  onSeek,
  disabled = false,
  className = 'h-1',
  trackClassName = 'bg-white/20',
  fillClassName = 'bg-white',
  thumbClassName = 'w-3 h-3',
  showThumb = false,
  variant = 'default',
}: Props, ref) {
  const barRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const thumbWrapRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewTextRef = useRef<HTMLSpanElement>(null);
  const hoverPctRef = useRef<number | null>(null);
  const liveProgressRef = useRef(progress);
  const durationRef = useRef(duration);
  const lastAriaNowRef = useRef(-1);
  durationRef.current = duration;
  const dragging = useRef(false);
  const dragProgressRef = useRef<number | null>(null);
  const releaseTimer = useRef<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragProgress, setDragProgress] = useState<number | null>(null);
  const [hoverVisible, setHoverVisible] = useState(false);
  dragProgressRef.current = dragProgress;

  const applyVisualProgressDom = useCallback((pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct));
    const scale = clamped / 100;
    if (fillRef.current) {
      fillRef.current.style.transform = `scaleX(${scale.toFixed(4)})`;
    }
    if (thumbWrapRef.current) {
      thumbWrapRef.current.style.transform = `translate3d(${clamped.toFixed(3)}%, 0, 0)`;
    }
    if (variant === 'mineradio' && barRef.current) {
      const safeDur = Math.max(0, Math.round(durationRef.current));
      const nextSec = Math.round((clamped / 100) * safeDur);
      if (nextSec !== lastAriaNowRef.current) {
        lastAriaNowRef.current = nextSec;
        barRef.current.setAttribute('aria-valuenow', String(nextSec));
      }
    }
  }, [variant]);

  useImperativeHandle(ref, () => ({
    setLiveProgress(pct: number) {
      const clamped = Math.max(0, Math.min(100, pct));
      liveProgressRef.current = clamped;
      if (dragging.current) return;
      if (dragProgressRef.current !== null) {
        if (Math.abs(clamped - dragProgressRef.current) <= 0.75) {
          if (releaseTimer.current != null) {
            window.clearTimeout(releaseTimer.current);
            releaseTimer.current = null;
          }
          dragProgressRef.current = null;
          setDragProgress(null);
          applyVisualProgressDom(clamped);
        }
        return;
      }
      applyVisualProgressDom(clamped);
    },
  }), [applyVisualProgressDom]);

  const calcRatio = useCallback((clientX: number) => {
    const bar = barRef.current;
    if (!bar) return 0;
    const rect = bar.getBoundingClientRect();
    if (!(rect.width > 0)) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }, []);

  const syncPreviewDom = useCallback((pct: number, totalDuration: number) => {
    const pill = previewRef.current;
    const text = previewTextRef.current;
    if (!pill || !text) return;
    pill.style.left = `clamp(24px, ${pct.toFixed(2)}%, calc(100% - 24px))`;
    const nextLabel = formatDuration((pct / 100) * totalDuration);
    if (text.textContent !== nextLabel) text.textContent = nextLabel;
  }, []);

  const clearReleaseTimer = useCallback(() => {
    if (releaseTimer.current == null) return;
    window.clearTimeout(releaseTimer.current);
    releaseTimer.current = null;
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || duration <= 0) return;
    dragging.current = true;
    setIsDragging(true);
    clearReleaseTimer();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pct = calcRatio(e.clientX) * 100;
    setDragProgress(pct);
    syncPreviewDom(pct, duration);
  };

  // 悬停预览通过 DOM ref 零重渲染更新，避免高频 pointermove 触发 React 重绘
  const handlePointerMoveHover = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || duration <= 0 || !showThumb) return;
    if (e.pointerType === 'touch') return;
    const pct = calcRatio(e.clientX) * 100;
    hoverPctRef.current = pct;
    if (!hoverVisible) setHoverVisible(true);
    syncPreviewDom(pct, duration);
  };

  const handlePointerLeaveHover = () => {
    hoverPctRef.current = null;
    if (hoverVisible) setHoverVisible(false);
  };

  useEffect(() => {
    if (disabled) {
      dragging.current = false;
      setIsDragging(false);
      hoverPctRef.current = null;
      setHoverVisible(false);
      clearReleaseTimer();
      setDragProgress(null);
      return;
    }
    const onMove = (e: PointerEvent) => {
      if (!dragging.current) return;
      const pct = calcRatio(e.clientX) * 100;
      setDragProgress(pct);
      syncPreviewDom(pct, duration);
    };
    const onUp = (e: PointerEvent) => {
      if (!dragging.current) return;
      dragging.current = false;
      setIsDragging(false);
      const ratio = calcRatio(e.clientX);
      const nextProgress = ratio * 100;
      setDragProgress(nextProgress);
      clearReleaseTimer();
      releaseTimer.current = window.setTimeout(() => {
        releaseTimer.current = null;
        setDragProgress(null);
      }, 1200);
      if (duration > 0) onSeek(ratio * duration);
    };
    const onCancel = () => {
      if (!dragging.current) return;
      dragging.current = false;
      setIsDragging(false);
      clearReleaseTimer();
      setDragProgress(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, [calcRatio, clearReleaseTimer, disabled, duration, onSeek, syncPreviewDom]);

  useEffect(() => {
    if (dragging.current || dragProgress == null) return;
    if (Math.abs(progress - dragProgress) > 0.75) return;
    clearReleaseTimer();
    setDragProgress(null);
  }, [clearReleaseTimer, dragProgress, progress]);

  useEffect(() => () => clearReleaseTimer(), [clearReleaseTimer]);

  const effectiveProgress = dragProgress ?? (progress > 0 ? progress : liveProgressRef.current);
  const displayProgress = Math.max(0, Math.min(100, effectiveProgress));
  const draggingActive = dragProgress !== null;
  const scale = displayProgress / 100;
  const showPreview = !disabled && showThumb && duration > 0 && (isDragging || hoverVisible);
  const initialPreviewPct = isDragging && dragProgress !== null
    ? dragProgress
    : (hoverPctRef.current ?? displayProgress);

  if (variant === 'mineradio') {
    const safeDuration = Math.max(0, Math.round(duration));
    const currentSeconds = Math.round((displayProgress / 100) * safeDuration);
    return (
      <div
        ref={barRef}
        className={`mineradio-progress-bar ${draggingActive ? 'is-dragging' : ''} ${disabled ? 'cursor-default' : ''}`}
        onPointerDown={handlePointerDown}
        role="slider"
        aria-valuemin={0}
        aria-valuemax={safeDuration}
        aria-valuenow={currentSeconds}
      >
        <div className="h-full w-full overflow-hidden rounded-full">
          <div
            ref={fillRef}
            className="mineradio-progress-fill"
            style={{ width: '100%', transformOrigin: 'left center', transition: 'none', transform: `scaleX(${scale.toFixed(4)})` }}
          />
        </div>
        <div
          ref={thumbWrapRef}
          className="pointer-events-none absolute inset-0"
          style={{ transform: `translate3d(${displayProgress.toFixed(3)}%, 0, 0)` }}
          aria-hidden
        >
          <div className="mineradio-progress-thumb" style={{ left: 0 }} />
        </div>
      </div>
    );
  }

  return (
    <div
      ref={barRef}
      className={`relative rounded-full touch-none select-none before:absolute before:-inset-y-2 before:inset-x-0 before:content-[''] ${showThumb ? 'overflow-visible' : 'overflow-hidden'} ${disabled ? 'cursor-default' : 'cursor-pointer'} ${trackClassName} ${className}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMoveHover}
      onPointerLeave={handlePointerLeaveHover}
    >
      {showPreview && (
        <div
          ref={previewRef}
          aria-hidden="true"
          className="om-glass-popover pointer-events-none absolute bottom-full z-40 mb-2.5 -translate-x-1/2 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium tabular-nums text-white/95 shadow-lg"
          style={{ left: `clamp(24px, ${initialPreviewPct.toFixed(2)}%, calc(100% - 24px))`, animation: 'none' }}
        >
          <span ref={previewTextRef}>{formatDuration((initialPreviewPct / 100) * duration)}</span>
        </div>
      )}
      <div className="h-full w-full overflow-hidden rounded-full [contain:strict]">
        <div
          ref={fillRef}
          className={`h-full w-full origin-left rounded-full relative will-change-transform ${fillClassName}`}
          style={{ transform: `scaleX(${scale.toFixed(4)})` }}
        />
      </div>
      {showThumb && (
        <div
          ref={thumbWrapRef}
          className="pointer-events-none absolute inset-0 will-change-transform"
          style={{ transform: `translate3d(${displayProgress.toFixed(3)}%, 0, 0)` }}
        >
          <div
            className={`absolute left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow transition-transform duration-150 ${thumbClassName} ${
              isDragging ? 'opacity-100 scale-[1.35] ring-4 ring-netease-red/30' : draggingActive ? 'opacity-100' : ''
            }`}
          />
        </div>
      )}
    </div>
  );
});

export default memo(ProgressBar);

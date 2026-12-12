import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Music2, LocateFixed } from 'lucide-react';
import { filterDisplayLyrics, formatDuration, LYRIC_SYNC_LEAD_SEC } from '../api/music';
import { findActiveLyricIndex } from '../lib/lyricActiveIndex';
import { roomVisualFxLive, subscribeRoomVisualFx } from '../lib/roomVisualFxLive';
import { markListScrollActive } from '../lib/coverBorderTrim';
import KaraokeLyricText from './playback/KaraokeLyricText';
import type { LyricLine } from '../types';

interface Props {
  lines: LyricLine[];
  currentTime?: number;
  /** 由外部直接传入已二分算好的行号时跳过重复计算与 22Hz 重渲染 */
  activeIndexOverride?: number;
  trackDuration?: number;
  isPlaying?: boolean;
  /** 侧边布局：左对齐，当前句居中 */
  onSeek?: (time: number) => void;
  variant?: 'center' | 'side';
  size?: 'default' | 'large';
  /** 全屏歌词：展示全部行并允许手动滚动 */
  scrollable?: boolean;
  /** TV 等场景用 instant 滚动降低布局成本 */
  instantScroll?: boolean;
  mobileCentered?: boolean;
}

const SIDE_WINDOW = 5;
const SCROLL_IDLE_MS = 3200;
const AUTO_SCROLL_DURATION_MS = 540;
/** 黄金视觉焦点：略高于中线（42%），方便提前预览后续歌词 */
const FOCAL_RATIO = 0.42;

function easeOutQuint(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv * inv * inv;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function Lyrics({ lines, currentTime, activeIndexOverride, ...props }: Props) {
  const displayLines = useMemo(() => filterDisplayLyrics(lines), [lines]);
  const activeIndex = activeIndexOverride !== undefined
    ? activeIndexOverride
    : findActiveLyricIndex(displayLines, (currentTime ?? 0) + LYRIC_SYNC_LEAD_SEC);
  const controlledTime = activeIndexOverride === undefined ? currentTime : undefined;
  return (
    <MemoLyricsContent
      {...props}
      displayLines={displayLines}
      activeIndex={activeIndex}
      controlledTime={controlledTime}
    />
  );
}

type ContentProps = Omit<Props, 'lines' | 'currentTime' | 'activeIndexOverride'> & {
  displayLines: LyricLine[];
  activeIndex: number;
  controlledTime?: number;
};

interface LyricRowProps {
  line: LyricLine;
  nextLineTime?: number;
  trackDuration?: number;
  controlledTime?: number;
  isPlaying?: boolean;
  isActive: boolean;
  isPast: boolean;
  distance: number;
  showTranslation: boolean;
  isSide: boolean;
  isLarge: boolean;
  mobileCentered: boolean;
  canSeek: boolean;
  onSeek?: (time: number) => void;
  activeRef?: React.RefObject<HTMLDivElement>;
}

const LyricRow = memo(function LyricRow({
  line,
  nextLineTime,
  trackDuration,
  controlledTime,
  isPlaying,
  isActive,
  isPast,
  distance,
  showTranslation,
  isSide,
  isLarge,
  mobileCentered,
  canSeek,
  onSeek,
  activeRef,
}: LyricRowProps) {
  // 统一固定字号，仅通过 GPU transform + opacity 实现焦点放大与层次衰减，换句零回流零行宽抖动
  const baseTextCls = isSide
    ? isLarge
      ? 'text-[19px] sm:text-[21px] lg:text-[23px] xl:text-[26px] 2xl:text-[32px] 3xl:text-[40px] leading-[1.45] tracking-[-0.01em]'
      : 'text-[15px] lg:text-[17px] xl:text-[19px] 2xl:text-[22px] leading-[1.48]'
    : 'text-[17px] sm:text-[19px] 2xl:text-[24px] leading-[1.5]';

  const translationSizeCls = isSide
    ? isLarge
      ? 'text-[13px] sm:text-[14px] lg:text-[15px] xl:text-[16px] 2xl:text-[20px] 3xl:text-[24px]'
      : 'text-xs lg:text-sm 2xl:text-base'
    : 'text-xs sm:text-sm 2xl:text-base';

  // 基于与当前句距离的焦点纵深衰减（手动浏览时的整体提亮由外层 .om-lyrics-browsing 纯 CSS 接管，零 48 行 React 重渲染）
  const opacityClass = isActive
    ? 'om-lyric-row--active opacity-100'
    : distance === 1
      ? (isPast ? 'opacity-[0.4] hover:opacity-85' : 'opacity-[0.54] hover:opacity-90')
      : distance === 2
        ? (isPast ? 'opacity-[0.27] hover:opacity-80' : 'opacity-[0.36] hover:opacity-85')
        : (isPast ? 'opacity-[0.19] hover:opacity-75' : 'opacity-[0.24] hover:opacity-80');

  const originCls = isSide
    ? (mobileCentered ? 'origin-center lg:origin-left' : 'origin-left')
    : 'origin-center';

  const alignCls = isSide
    ? (mobileCentered ? 'text-center lg:text-left' : 'text-left')
    : 'text-center';

  return (
    <div
      ref={isActive ? activeRef : undefined}
      onClick={canSeek && onSeek ? () => onSeek(line.time) : undefined}
      className={`om-lyric-row group/lyric relative rounded-2xl [contain:layout_style_paint] transition-[transform,opacity] duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${originCls} ${alignCls} ${opacityClass} ${
        canSeek
          ? 'cursor-pointer px-3.5 py-2 -mx-3.5 hover:bg-white/[0.06] active:bg-white/[0.09]'
          : 'px-2 py-1.5 -mx-2'
      } ${isActive ? 'scale-[1.045] font-semibold text-white' : 'scale-100 font-medium text-white'}`}
    >
      {/* 桌面侧栏当前句微光定位竖条：零重排纯透明切换 */}
      {isSide && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-0 top-1/2 hidden h-6 w-[3px] -translate-y-1/2 rounded-full bg-gradient-to-b from-white via-white/90 to-netease-red/85 shadow-[0_0_12px_rgba(255,255,255,0.45)] transition-opacity duration-300 lg:block ${
            isActive ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
      <div className={canSeek && isSide ? 'flex items-center gap-3' : undefined}>
        <div className={canSeek && isSide ? 'min-w-0 flex-1' : undefined}>
          <p className={baseTextCls}>
            {isActive ? (
              <KaraokeLyricText
                line={line}
                nextLineTime={nextLineTime}
                trackDuration={trackDuration}
                currentTime={controlledTime}
                isPlaying={isPlaying}
                variant="player"
              />
            ) : (
              line.text
            )}
          </p>
          {showTranslation && line.translation && (
            <p
              className={`mt-1 leading-relaxed ${translationSizeCls} ${
                isActive ? 'font-normal text-white/78' : 'font-normal text-white/65'
              }`}
            >
              {line.translation}
            </p>
          )}
        </div>
        {canSeek && isSide && line.time >= 0 && (
          <span
            aria-hidden="true"
            className="pointer-events-none hidden flex-shrink-0 items-center gap-1 rounded-full border border-white/15 bg-black/50 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-white/90 opacity-0 group-hover/lyric:opacity-100 sm:inline-flex"
          >
            <span>{formatDuration(line.time)}</span>
            <span className="text-[8px] text-netease-red">▶</span>
          </span>
        )}
      </div>
    </div>
  );
});

function LyricsContent({
  displayLines,
  activeIndex,
  controlledTime,
  trackDuration,
  isPlaying,
  onSeek,
  variant = 'center',
  size = 'default',
  scrollable = false,
  instantScroll = false,
  mobileCentered = false,
}: ContentProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);
  const [manualScroll, setManualScroll] = useState(false);
  const manualScrollRef = useRef(false);
  const scrollTimer = useRef<ReturnType<typeof setTimeout>>();
  const lastActiveIndexRef = useRef(-1);
  const programmaticScrollRef = useRef(false);
  const scrollAnimRafRef = useRef<number | null>(null);
  const programmaticClearRafRef = useRef<number | null>(null);
  const needsInstantSnapRef = useRef(true);
  const [showTranslation, setShowTranslation] = useState(
    () => roomVisualFxLive.current.lyricShowTranslation !== false,
  );

  useEffect(() => subscribeRoomVisualFx(() => {
    setShowTranslation(roomVisualFxLive.current.lyricShowTranslation !== false);
  }), []);

  const isSide = variant === 'side';
  const isLarge = size === 'large';
  const fullScroll = scrollable && isSide;
  const shouldAutoScroll = fullScroll || !isSide;

  const windowStart = fullScroll
    ? 0
    : isSide
      ? Math.max(0, Math.min(
          activeIndex >= 0 ? activeIndex - 1 : 0,
          Math.max(0, displayLines.length - SIDE_WINDOW),
        ))
      : 0;
  const windowEnd = fullScroll
    ? displayLines.length
    : isSide
      ? Math.min(displayLines.length, windowStart + SIDE_WINDOW)
      : displayLines.length;
  const visibleLines = displayLines.slice(windowStart, windowEnd);

  const stopAutoScroll = useCallback(() => {
    if (scrollAnimRafRef.current !== null) {
      cancelAnimationFrame(scrollAnimRafRef.current);
      scrollAnimRafRef.current = null;
    }
    if (programmaticClearRafRef.current !== null) {
      cancelAnimationFrame(programmaticClearRafRef.current);
      programmaticClearRafRef.current = null;
    }
    programmaticScrollRef.current = false;
  }, []);

  const computeTargetScrollTop = useCallback((container: HTMLDivElement, active: HTMLDivElement): number => {
    // 优先用 offsetTop（避免触发 getBoundingClientRect 整树强制回流）
    let offsetTop = active.offsetTop;
    let parent = active.offsetParent as HTMLElement | null;
    while (parent && parent !== container && container.contains(parent)) {
      offsetTop += parent.offsetTop;
      parent = parent.offsetParent as HTMLElement | null;
    }
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const ideal = offsetTop - container.clientHeight * FOCAL_RATIO + active.offsetHeight * 0.5;
    return Math.max(0, Math.min(maxScroll, ideal));
  }, []);

  const scrollActiveToFocal = useCallback((immediate = false) => {
    const container = containerRef.current;
    const active = activeRef.current;
    if (!container || !active) return;

    const targetTop = computeTargetScrollTop(container, active);
    const startTop = container.scrollTop;
    const delta = targetTop - startTop;
    if (Math.abs(delta) < 1) return;

    stopAutoScroll();
    programmaticScrollRef.current = true;

    if (immediate || instantScroll || prefersReducedMotion()) {
      container.scrollTop = targetTop;
      programmaticClearRafRef.current = requestAnimationFrame(() => {
        programmaticClearRafRef.current = null;
        programmaticScrollRef.current = false;
      });
      return;
    }

    const startTime = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / AUTO_SCROLL_DURATION_MS);
      const eased = easeOutQuint(progress);
      container.scrollTop = startTop + delta * eased;
      if (progress < 1) {
        scrollAnimRafRef.current = requestAnimationFrame(step);
      } else {
        scrollAnimRafRef.current = null;
        programmaticClearRafRef.current = requestAnimationFrame(() => {
          programmaticClearRafRef.current = null;
          programmaticScrollRef.current = false;
        });
      }
    };
    scrollAnimRafRef.current = requestAnimationFrame(step);
  }, [computeTargetScrollTop, instantScroll, stopAutoScroll]);

  useEffect(() => {
    manualScrollRef.current = false;
    setManualScroll(false);
    lastActiveIndexRef.current = -1;
    needsInstantSnapRef.current = true;
    stopAutoScroll();
  }, [displayLines, stopAutoScroll]);

  // 首次进入 / 换歌：布局后立刻对齐到视觉焦点，避免看到初始长距飞滚
  useLayoutEffect(() => {
    if (!shouldAutoScroll || activeIndex < 0) return;
    if (!needsInstantSnapRef.current) return;
    needsInstantSnapRef.current = false;
    lastActiveIndexRef.current = activeIndex;
    scrollActiveToFocal(true);
  }, [activeIndex, displayLines, scrollActiveToFocal, shouldAutoScroll]);

  useEffect(() => {
    if (!shouldAutoScroll || manualScroll || activeIndex < 0) return;
    if (activeIndex === lastActiveIndexRef.current) return;
    lastActiveIndexRef.current = activeIndex;
    scrollActiveToFocal(instantScroll || needsInstantSnapRef.current);
  }, [activeIndex, instantScroll, manualScroll, shouldAutoScroll, scrollActiveToFocal]);

  const enterManualScroll = useCallback(() => {
    if (!shouldAutoScroll) return;
    stopAutoScroll();
    markListScrollActive(240);
    if (!manualScrollRef.current) {
      manualScrollRef.current = true;
      setManualScroll(true);
    }
    clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => {
      manualScrollRef.current = false;
      setManualScroll(false);
    }, SCROLL_IDLE_MS);
  }, [shouldAutoScroll, stopAutoScroll]);

  const handleScroll = useCallback(() => {
    if (!shouldAutoScroll || programmaticScrollRef.current) return;
    markListScrollActive(240);
    if (!manualScrollRef.current) {
      manualScrollRef.current = true;
      setManualScroll(true);
    }
    clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => {
      manualScrollRef.current = false;
      setManualScroll(false);
    }, SCROLL_IDLE_MS);
  }, [shouldAutoScroll]);

  const handleReturnToActive = useCallback(() => {
    clearTimeout(scrollTimer.current);
    manualScrollRef.current = false;
    setManualScroll(false);
    lastActiveIndexRef.current = activeIndex;
    scrollActiveToFocal(false);
  }, [activeIndex, scrollActiveToFocal]);

  useEffect(() => () => {
    clearTimeout(scrollTimer.current);
    stopAutoScroll();
  }, [stopAutoScroll]);

  if (displayLines.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-white/40">
        <span className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04]">
          <Music2 className="h-5 w-5 text-white/45" aria-hidden="true" />
        </span>
        <p className="text-sm tracking-wide 2xl:text-xl">暂无歌词 · 静享旋律</p>
      </div>
    );
  }

  const maskStyle = isSide && !fullScroll
    ? { maskImage: 'linear-gradient(transparent 0%, black 10%, black 90%, transparent 100%)' }
    : { maskImage: 'linear-gradient(transparent 0%, black 12%, black 86%, transparent 100%)' };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* 将边缘渐隐 mask 放在非滚动外层，避免 Chromium 撤销内层滚动容器的 GPU 合成加速 */}
      <div className="relative flex min-h-0 flex-1 flex-col" style={maskStyle}>
        <div
          ref={containerRef}
          onScroll={handleScroll}
          onWheel={shouldAutoScroll ? enterManualScroll : undefined}
          onTouchStart={shouldAutoScroll ? enterManualScroll : undefined}
          className={`relative flex-1 ${
            fullScroll
              ? 'overflow-y-auto overflow-x-hidden overscroll-contain [overflow-anchor:none] [will-change:scroll-position] scrollbar-hide px-3 py-2 sm:py-4'
              : isSide
                ? 'flex flex-col justify-center overflow-hidden px-3'
                : 'overflow-y-auto overscroll-contain [overflow-anchor:none] [will-change:scroll-position] scrollbar-hide px-6 py-8'
          }`}
        >
          <div
            className={`${manualScroll ? 'om-lyrics-browsing ' : ''}${
              fullScroll
                ? (isLarge
                    ? 'space-y-3 sm:space-y-4 py-[min(14vh,88px)] sm:py-[min(20vh,150px)] lg:py-[min(26vh,210px)] 2xl:space-y-6 2xl:py-[min(28vh,270px)]'
                    : 'space-y-3 py-[min(16vh,110px)] lg:py-[min(26vh,210px)]')
                : isSide
                  ? (isLarge ? 'space-y-2.5 sm:space-y-3.5 py-2 2xl:space-y-6 2xl:py-4' : 'space-y-3 py-2')
                  : 'space-y-5 py-[32vh] 2xl:space-y-7'
            }`}
          >
            {visibleLines.map((line, i) => {
              const realIndex = windowStart + i;
              const isActive = realIndex === activeIndex;
              const isPast = activeIndex >= 0 && realIndex < activeIndex;
              const distance = activeIndex >= 0 ? Math.abs(realIndex - activeIndex) : 3;

              return (
                <LyricRow
                  key={`${line.time}-${realIndex}`}
                  line={line}
                  nextLineTime={isActive ? displayLines[realIndex + 1]?.time : undefined}
                  trackDuration={isActive ? trackDuration : undefined}
                  controlledTime={isActive ? controlledTime : undefined}
                  isPlaying={isActive ? isPlaying : undefined}
                  isActive={isActive}
                  isPast={isPast}
                  distance={distance}
                  showTranslation={showTranslation}
                  isSide={isSide}
                  isLarge={isLarge}
                  mobileCentered={mobileCentered}
                  canSeek={Boolean(onSeek)}
                  onSeek={onSeek}
                  activeRef={activeRef}
                />
              );
            })}
          </div>
        </div>
      </div>

      {fullScroll && manualScroll && activeIndex >= 0 && (
        <button
          type="button"
          onClick={handleReturnToActive}
          className="om-press om-saved-badge-in absolute bottom-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/60 px-3 py-1.5 text-xs font-medium text-white/90 shadow-lg backdrop-blur-md transition-colors hover:bg-black/75 hover:text-white"
        >
          <LocateFixed className="h-3.5 w-3.5 text-netease-red" aria-hidden="true" />
          <span>回到当前</span>
        </button>
      )}
    </div>
  );
}

const MemoLyricsContent = memo(LyricsContent);

export default memo(Lyrics);

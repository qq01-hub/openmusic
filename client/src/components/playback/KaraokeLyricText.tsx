import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { LYRIC_SYNC_LEAD_SEC } from '../../api/music';
import { readLocalPlaybackTime, useSmoothPlaybackTimeEffect } from '../../hooks/useSmoothPlaybackTime';
import { isHostPageHidden, subscribeHostVisibility } from '../../hooks/useVisualRenderPolicy';
import { isPerfLiteActive } from '../../lib/perfGuard';
import { computeWordSweepStates, resolveLineWords } from '../../lib/wordLyrics';
import { useAudioStore } from '../../stores/audioStore';
import { useRoomStore } from '../../stores/roomStore';
import type { LyricLine } from '../../types';

export interface KaraokeLyricTextProps {
  line: LyricLine;
  nextLineTime?: number;
  trackDuration?: number;
  /** 外部显式传入时间（用于测试或非房间时钟场景）；省略时直读本机同步播放时间 */
  currentTime?: number;
  isPlaying?: boolean;
  variant: 'player' | 'mini';
  className?: string;
}

type WordVisualState = 'unsung' | 'active' | 'sung';

interface CachedWordDom {
  status: WordVisualState;
  pct: number;
}

const LITE_FRAME_MIN_MS = 33;
/** 允许在 audio.currentTime 采样间隙内做最多 80ms 的单调线性平滑插值，避免帧间顿挫又不抢跑缓冲 */
const MAX_CLOCK_EXTRAPOLATION_SEC = 0.08;
const CLOCK_BACKWARD_SEEK_THRESHOLD_SEC = 0.05;
const CLOCK_FORWARD_JUMP_THRESHOLD_SEC = 0.16;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function KaraokeLyricText({
  line,
  nextLineTime,
  trackDuration,
  currentTime,
  isPlaying = false,
  variant,
  className,
}: KaraokeLyricTextProps) {
  const playbackVersion = useAudioStore((s) => s.playbackVersion);
  const words = useMemo(
    () => resolveLineWords(line, nextLineTime, trackDuration),
    [line, nextLineTime, trackDuration],
  );

  const rootRef = useRef<HTMLSpanElement>(null);
  const spanRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const prevDomRef = useRef<CachedWordDom[]>([]);
  const inViewportRef = useRef(true);
  const wordsRef = useRef(words);
  wordsRef.current = words;
  const clockAnchorRef = useRef<{
    rawTime: number;
    anchorAt: number;
    lastRendered: number;
  } | null>(null);

  spanRefs.current.length = words.length;

  const paintAt = useCallback((syncTimeSec: number) => {
    const activeWords = wordsRef.current;
    if (activeWords.length === 0) return;

    const states = computeWordSweepStates(activeWords, syncTimeSec);
    const reduced = prefersReducedMotion();
    const prevList = prevDomRef.current;
    if (prevList.length !== activeWords.length) {
      prevList.length = activeWords.length;
    }

    for (let i = 0; i < activeWords.length; i += 1) {
      const el = spanRefs.current[i];
      if (!el) continue;

      const raw = states[i];
      let status: WordVisualState = raw.status;
      let pct = -1;

      if (status === 'active') {
        if (reduced) {
          status = raw.progress >= 0.5 ? 'sung' : 'unsung';
        } else {
          // 0.1% 步进量化：长音慢扫丝滑无阶梯跳动，同时避免无意义小数噪声重绘
          pct = Math.max(0, Math.min(100, Math.round(raw.progress * 1000) / 10));
        }
      }

      const prev = prevList[i];
      if (!prev || prev.status !== status) {
        el.setAttribute('data-kw', status);
        if (status !== 'active') {
          el.style.removeProperty('--kw-p');
        }
      }

      if (status === 'active' && (!prev || prev.status !== 'active' || prev.pct !== pct)) {
        el.style.setProperty('--kw-p', `${pct}%`);
      }

      if (prev) {
        prev.status = status;
        prev.pct = pct;
      } else {
        prevList[i] = { status, pct };
      }
    }
  }, []);

  const readSyncTime = useCallback((interpolate = false, nowMs?: number): number => {
    if (currentTime !== undefined) return currentTime + LYRIC_SYNC_LEAD_SEC;
    const raw = readLocalPlaybackTime(useRoomStore.getState().room?.current ?? null);
    if (!interpolate) {
      clockAnchorRef.current = {
        rawTime: raw,
        anchorAt: nowMs ?? performance.now(),
        lastRendered: raw,
      };
      return raw + LYRIC_SYNC_LEAD_SEC;
    }

    const now = nowMs ?? performance.now();
    const prev = clockAnchorRef.current;
    if (
      !prev
      || raw < prev.rawTime - CLOCK_BACKWARD_SEEK_THRESHOLD_SEC
      || raw > prev.rawTime + CLOCK_FORWARD_JUMP_THRESHOLD_SEC
    ) {
      clockAnchorRef.current = { rawTime: raw, anchorAt: now, lastRendered: raw };
      return raw + LYRIC_SYNC_LEAD_SEC;
    }

    if (raw > prev.rawTime + 0.0005) {
      prev.rawTime = raw;
      prev.anchorAt = now;
    }

    const extrapolated = prev.rawTime + Math.min(MAX_CLOCK_EXTRAPOLATION_SEC, Math.max(0, (now - prev.anchorAt) / 1000));
    const smooth = Math.max(prev.lastRendered, extrapolated);
    prev.lastRendered = smooth;
    return smooth + LYRIC_SYNC_LEAD_SEC;
  }, [currentTime]);

  // 歌词切换、seek、受控时间更新时在首帧绘制前同步落盘，杜绝首帧整句闪白或全暗跳变
  useLayoutEffect(() => {
    prevDomRef.current = [];
    clockAnchorRef.current = null;
    paintAt(readSyncTime(false));
  }, [words, playbackVersion, readSyncTime, paintAt]);

  // 订阅播放时钟直连事件：暂停态拖进度条、点击跳句、切歌时 0ms 瞬时刷新亮度
  useSmoothPlaybackTimeEffect(
    (rawTime) => {
      if (!isPlaying) {
        clockAnchorRef.current = { rawTime, anchorAt: performance.now(), lastRendered: rawTime };
        paintAt(rawTime + LYRIC_SYNC_LEAD_SEC);
      } else {
        const prev = clockAnchorRef.current;
        if (
          !prev
          || rawTime < prev.rawTime - CLOCK_BACKWARD_SEEK_THRESHOLD_SEC
          || rawTime > prev.rawTime + CLOCK_FORWARD_JUMP_THRESHOLD_SEC
        ) {
          clockAnchorRef.current = { rawTime, anchorAt: performance.now(), lastRendered: rawTime };
          paintAt(rawTime + LYRIC_SYNC_LEAD_SEC);
        }
      }
    },
    currentTime === undefined && words.length > 0,
  );

  // 仅在播放中、页面可见且元素位于视口内时开启轻量 60fps rAF（零 React 重渲染）
  useEffect(() => {
    if (currentTime !== undefined || !isPlaying || words.length === 0) return;

    let rafId = 0;
    let lastPaintedAt = 0;

    const stop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const canAnimate = () => !isHostPageHidden() && inViewportRef.current;

    const frame = (now: number) => {
      rafId = 0;
      if (!canAnimate()) return;

      const minInterval = isPerfLiteActive() ? LITE_FRAME_MIN_MS : 0;
      if (minInterval === 0 || now - lastPaintedAt >= minInterval) {
        lastPaintedAt = now;
        paintAt(readSyncTime(true, now));
      }
      rafId = requestAnimationFrame(frame);
    };

    const startIfVisible = () => {
      if (!canAnimate()) {
        stop();
        return;
      }
      clockAnchorRef.current = null;
      paintAt(readSyncTime(false));
      if (!rafId) {
        rafId = requestAnimationFrame(frame);
      }
    };

    let io: IntersectionObserver | null = null;
    const observeTarget = rootRef.current?.parentElement ?? rootRef.current;
    if (observeTarget && typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          if (!entry) return;
          inViewportRef.current = entry.isIntersecting;
          startIfVisible();
        },
        { threshold: 0 },
      );
      io.observe(observeTarget);
    } else {
      inViewportRef.current = true;
    }

    const unsubVis = subscribeHostVisibility(() => {
      startIfVisible();
    });

    startIfVisible();

    return () => {
      stop();
      io?.disconnect();
      unsubVis();
    };
  }, [currentTime, isPlaying, words, playbackVersion, readSyncTime, paintAt]);

  if (words.length === 0) {
    return <>{line.text || '\u00A0'}</>;
  }

  return (
    <span
      ref={rootRef}
      className={`om-karaoke-line om-karaoke-line--${variant}${className ? ` ${className}` : ''}`}
    >
      {words.map((word, index) => (
        <span
          key={index}
          ref={(el) => {
            spanRefs.current[index] = el;
          }}
          className="om-karaoke-word"
          data-kw="unsung"
        >
          <span className="om-karaoke-word-base">{word.text}</span>
          <span className="om-karaoke-word-fill" aria-hidden="true">
            {word.text}
          </span>
        </span>
      ))}
    </span>
  );
}

export default memo(KaraokeLyricText);

import { useId, useLayoutEffect, useRef } from 'react';
import { useLoadingQuote } from '../lib/loadingQuote';
import './MusicLoading.css';

interface Props {
  label?: string;
  compact?: boolean;
  inline?: boolean;
  className?: string;
}

const WAVE_BARS: ReadonlyArray<{ height: number; duration: number; delay: number; tier: 'edge' | 'mid' | 'peak' }> = [
  { height: 7, duration: 1.42, delay: -0.18, tier: 'edge' },
  { height: 11, duration: 1.28, delay: -0.74, tier: 'edge' },
  { height: 16, duration: 1.36, delay: -0.42, tier: 'mid' },
  { height: 13, duration: 1.20, delay: -1.06, tier: 'mid' },
  { height: 22, duration: 1.34, delay: -0.28, tier: 'mid' },
  { height: 28, duration: 1.18, delay: -0.88, tier: 'peak' },
  { height: 21, duration: 1.40, delay: -0.52, tier: 'mid' },
  { height: 32, duration: 1.26, delay: -0.96, tier: 'peak' },
  { height: 22, duration: 1.38, delay: -0.34, tier: 'mid' },
  { height: 27, duration: 1.22, delay: -0.82, tier: 'peak' },
  { height: 20, duration: 1.32, delay: -0.60, tier: 'mid' },
  { height: 14, duration: 1.16, delay: -1.12, tier: 'mid' },
  { height: 16, duration: 1.36, delay: -0.46, tier: 'mid' },
  { height: 10, duration: 1.24, delay: -0.90, tier: 'edge' },
  { height: 7, duration: 1.44, delay: -0.22, tier: 'edge' },
];

const COMPACT_WAVE_BARS = WAVE_BARS.slice(3, 12);

const ORBIT_DURATION_SEC = 10.5;
const RIPPLE_DURATION_SEC = 3.8;
const RIPPLE_B_OFFSET_SEC = 1.9;
const DOT_DURATION_SEC = 1.8;
const FULLSCREEN_HANDOFF_GRACE_MS = 450;

let activeFullscreenCount = 0;
let fullscreenEpochMs = 0;
let lastFullscreenUnmountMs = 0;

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** Shared by route loading and room connection; no simulated progress or audio. */
export default function MusicLoading({ label = '正在连接音乐空间', compact = false, inline = false, className = '' }: Props) {
  const quote = useLoadingQuote();
  const uid = useId().replace(/:/g, '');
  const labelGradId = `om-vinyl-label-${uid}`;
  const labelGlossId = `om-vinyl-gloss-${uid}`;
  const fullscreen = !compact && !inline;

  // 连续全屏加载接力（如冷启动 RouteFallback → Room 连接）共享同一动画时钟，
  // 防止反光斜光、同心涟漪与律动条从 0 重置导致白光瞬闪。
  const sessionRef = useRef<{ isContinuation: boolean; elapsedSec: number } | null>(null);
  if (sessionRef.current === null) {
    if (!fullscreen) {
      sessionRef.current = { isContinuation: false, elapsedSec: 0 };
    } else {
      const now = nowMs();
      const continuing = activeFullscreenCount > 0
        || (lastFullscreenUnmountMs > 0 && now - lastFullscreenUnmountMs <= FULLSCREEN_HANDOFF_GRACE_MS);
      if (continuing && fullscreenEpochMs > 0) {
        sessionRef.current = {
          isContinuation: true,
          elapsedSec: Math.max(0, (now - fullscreenEpochMs) / 1000),
        };
      } else {
        fullscreenEpochMs = now;
        sessionRef.current = { isContinuation: false, elapsedSec: 0 };
      }
    }
  }

  useLayoutEffect(() => {
    if (!fullscreen) return undefined;
    activeFullscreenCount += 1;
    return () => {
      activeFullscreenCount = Math.max(0, activeFullscreenCount - 1);
      if (activeFullscreenCount === 0) {
        lastFullscreenUnmountMs = nowMs();
      }
    };
  }, [fullscreen]);

  const { isContinuation, elapsedSec } = sessionRef.current;
  const skipEntranceAnimation = fullscreen && isContinuation;
  const bars = compact ? COMPACT_WAVE_BARS : WAVE_BARS;

  return (
    <div
      className={`om-music-loading${compact ? ' om-music-loading--compact' : fullscreen ? ' om-music-loading--fullscreen' : ''}${className ? ` ${className}` : ''}`}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      {!compact && (
        <div className="om-music-loading__backdrop" aria-hidden="true">
          <span className="om-music-loading__halo om-music-loading__halo--warm" />
          <span className="om-music-loading__halo om-music-loading__halo--cool" />
          <span className="om-music-loading__orbit-ring om-music-loading__orbit-ring--inner" />
          <span className="om-music-loading__orbit-ring om-music-loading__orbit-ring--outer" />
        </div>
      )}

      <div className={`om-music-loading__content${skipEntranceAnimation ? ' om-music-loading__content--instant' : ''}`}>
        <div className="om-music-loading__stage" aria-hidden="true">
          {!compact && (
            <>
              <span
                className="om-music-loading__ripple om-music-loading__ripple--a"
                style={elapsedSec > 0 ? { animationDelay: `${-(elapsedSec % RIPPLE_DURATION_SEC)}s` } : undefined}
              />
              <span
                className="om-music-loading__ripple om-music-loading__ripple--b"
                style={elapsedSec > 0 ? { animationDelay: `${-((elapsedSec + RIPPLE_B_OFFSET_SEC) % RIPPLE_DURATION_SEC)}s` } : undefined}
              />
            </>
          )}
          {/* 烟熏玻璃唱盘托圈 */}
          <div className="om-music-loading__plinth">
            <div className="om-music-loading__disc">
              <span className="om-music-loading__grooves" />
              <span className="om-music-loading__bands" />
              <span
                className="om-music-loading__sheen"
                style={elapsedSec > 0 ? { animationDelay: `${-(elapsedSec % ORBIT_DURATION_SEC)}s` } : undefined}
              />
              <svg className="om-music-loading__center" viewBox="0 0 72 72" fill="none">
                <defs>
                  <linearGradient id={labelGradId} x1="12" y1="8" x2="60" y2="64" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#FF8678" />
                    <stop offset="0.46" stopColor="#F04455" />
                    <stop offset="1" stopColor="#B81D42" />
                  </linearGradient>
                  <linearGradient id={labelGlossId} x1="14" y1="10" x2="48" y2="48" gradientUnits="userSpaceOnUse">
                    <stop stopColor="white" stopOpacity="0.34" />
                    <stop offset="0.55" stopColor="white" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {/* 唱盘中心哑光留白暗槽 */}
                <circle cx="36" cy="36" r="34.5" fill="#100f15" stroke="white" strokeOpacity="0.1" strokeWidth="1" />
                <circle cx="36" cy="36" r="30.5" stroke="white" strokeOpacity="0.06" strokeWidth="0.8" />
                {/* 圆形珊瑚红唱片标 */}
                <circle cx="36" cy="36" r="27" fill={`url(#${labelGradId})`} />
                <circle cx="36" cy="36" r="27" fill={`url(#${labelGlossId})`} />
                <circle cx="36" cy="36" r="26.4" stroke="white" strokeOpacity="0.28" strokeWidth="0.9" />
                <circle cx="36" cy="36" r="22" stroke="white" strokeOpacity="0.18" strokeWidth="0.65" strokeDasharray="2.5 3.5" />
                {/* OpenMusic 品牌声波折线 */}
                <path
                  d="M17.5 36H23.8L28 27.6L33.2 44.2L38.9 23.2L44 40.4L47.7 34H54.5"
                  stroke="white"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* 拉丝金属唱片中心轴孔 */}
                <circle cx="36" cy="36" r="4.8" fill="#141319" stroke="white" strokeOpacity="0.38" strokeWidth="1" />
                <circle cx="36" cy="36" r="1.7" fill="white" fillOpacity="0.9" />
              </svg>
            </div>
          </div>
        </div>

        <div className="om-music-loading__wave" aria-hidden="true">
          {bars.map((bar, i) => (
            <i
              key={i}
              className={`om-music-loading__bar om-music-loading__bar--${bar.tier}`}
              style={{
                height: compact ? `${Math.max(5, Math.round(bar.height * 0.56))}px` : `${bar.height}px`,
                animationDuration: `${bar.duration}s`,
                animationDelay: `${-((Math.abs(bar.delay) + elapsedSec) % (bar.duration * 2))}s`,
              }}
            />
          ))}
        </div>

        <p className="om-music-loading__label">
          {!compact && (
            <span
              className="om-music-loading__dot"
              aria-hidden="true"
              style={elapsedSec > 0 ? { animationDelay: `${-(elapsedSec % DOT_DURATION_SEC)}s` } : undefined}
            />
          )}
          <span>{label}</span>
        </p>
        <p className="om-music-loading__quote">{quote}</p>
        <span className="om-music-loading__brand" aria-hidden="true">OPENMUSIC · 此刻同频</span>
      </div>
    </div>
  );
}

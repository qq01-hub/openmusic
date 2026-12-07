import { memo, useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useSignedApiUrl } from '../lib/signedApiUrl';
import { useQueuePulseStore } from '../stores/queuePulseStore';
import { usePureModeStore } from '../stores/pureModeStore';
import {
  buildCroppedCoverDataUrl,
  canUseAnonymousCorsForCover,
  getCachedCoverBorderTrim,
  inspectCoverBorderTrim,
  supportsObjectViewBox,
  type CoverBorderTrim,
} from '../lib/coverBorderTrim';

interface Props {
  coverUrl: string;
  isPlaying: boolean;
  className?: string;
  size?: 'default' | 'large';
  onDoubleClick?: () => void;
  heartBurstSeq?: number;
}

const SIZE_CLASS = {
  default: 'w-52 h-52 sm:w-60 sm:h-60 lg:w-72 lg:h-72 xl:w-80 xl:h-80 2xl:w-96 2xl:h-96',
  large: 'w-44 h-44 sm:w-52 sm:h-52 md:w-60 md:h-60 lg:w-72 lg:h-72 xl:w-80 xl:h-80 2xl:w-96 2xl:h-96',
};

/** SVG viewBox 140×100，铰链圆心 — 改圆心坐标时同步改这里 */
const HINGE_CX = 30;
const HINGE_CY = 35;
const ARM_PIVOT = `${(HINGE_CX / 140) * 100}% ${(HINGE_CY / 100) * 100}%`;

function VinylPlayer({ coverUrl, isPlaying, className = '', size = 'default', onDoubleClick, heartBurstSeq = 0 }: Props) {
  const gradId = useId().replace(/:/g, '');
  const heartGradId = `om-vinyl-heart-${gradId}`;
  const signedCover = useSignedApiUrl(coverUrl);
  const [corsFailedFor, setCorsFailedFor] = useState<string | null>(null);
  const [trimFor, setTrimFor] = useState<{ src: string; trim: CoverBorderTrim | null; croppedUrl: string | null } | null>(null);
  const pureMode = usePureModeStore((s) => s.enabled);
  const currentPulse = useQueuePulseStore((s) => s.latestCurrentPulse);
  const ringToneClass = 'border-netease-red/35';
  const prevCoverRef = useRef(signedCover);
  const [coverChangeSeq, setCoverChangeSeq] = useState(0);
  const [activeHeartSeq, setActiveHeartSeq] = useState(0);
  const allowCors = Boolean(signedCover && corsFailedFor !== signedCover && canUseAnonymousCorsForCover(signedCover));
  const cachedTrim = allowCors && signedCover ? getCachedCoverBorderTrim(signedCover) : null;
  const activeTrim = trimFor?.src === signedCover ? trimFor.trim : (cachedTrim ?? null);
  const activeCroppedUrl = trimFor?.src === signedCover ? trimFor.croppedUrl : null;
  const renderCoverSrc = activeCroppedUrl || signedCover || '';
  const vinylCoverStyle = !activeCroppedUrl && activeTrim && supportsObjectViewBox()
    ? ({ objectViewBox: activeTrim.objectViewBox } as CSSProperties)
    : undefined;

  useEffect(() => {
    if (prevCoverRef.current && signedCover && prevCoverRef.current !== signedCover) {
      setCoverChangeSeq((s) => s + 1);
    }
    prevCoverRef.current = signedCover;
  }, [signedCover]);

  useEffect(() => {
    if (!heartBurstSeq || pureMode) return;
    setActiveHeartSeq(heartBurstSeq);
    const timer = window.setTimeout(() => {
      setActiveHeartSeq((cur) => (cur === heartBurstSeq ? 0 : cur));
    }, 780);
    return () => window.clearTimeout(timer);
  }, [heartBurstSeq, pureMode]);

  return (
    <div className={`relative pt-[10%] sm:pt-[12%] lg:pt-[14%] ${className}`}>
      {/* 唱针臂 — 位于唱片上方，播放时落下，暂停时摆到外侧 */}
      <div
        className="absolute z-30 top-0 right-[-5%] w-[70%] transition-transform duration-1000 ease-in-out pointer-events-none"
        style={{
          transformOrigin: ARM_PIVOT,
          transform: isPlaying ? 'rotate(60deg)' : 'rotate(20deg)',
        }}
      >
        <svg viewBox="0 0 140 100" className="w-full h-auto drop-shadow-lg" fill="none">
          <circle cx={HINGE_CX} cy={HINGE_CY} r="10" fill="#e0e0e0" stroke="#aaa" strokeWidth="1.5" />
          <circle cx={HINGE_CX} cy={HINGE_CY} r="4.5" fill="#777" />
          <path
            d={`M${HINGE_CX + 8} ${HINGE_CY - 2} L118 22`}
            stroke={`url(#${gradId})`}
            strokeWidth="6.5"
            strokeLinecap="round"
          />
          <rect x="108" y="12" width="20" height="14" rx="2.5" fill="#b8b8b8" transform="rotate(-32 118 19)" />
          <path d="M118 18 L124 4" stroke="#888" strokeWidth="3" strokeLinecap="round" />
          <circle cx="124" cy="3" r="2" fill="#666" />
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#e8e8e8" />
              <stop offset="100%" stopColor="#a0a0a0" />
            </linearGradient>
          </defs>
        </svg>
      </div>

      {/* 黑胶唱片 */}
      <div
        className={`relative ${SIZE_CLASS[size]} ${onDoubleClick ? 'cursor-pointer select-none' : ''}`}
        onDoubleClick={onDoubleClick}
      >
        {!pureMode && (currentPulse || activeHeartSeq > 0) && (
          <div
            key={activeHeartSeq > 0 ? `heart-ring-${activeHeartSeq}` : currentPulse?.seq}
            className={`om-vinyl-pulse-ring pointer-events-none absolute -inset-1 rounded-full border ${ringToneClass}`}
            aria-hidden="true"
          />
        )}
        {!pureMode && activeHeartSeq > 0 && (
          <div
            key={`heart-${activeHeartSeq}`}
            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
            aria-hidden="true"
          >
            <svg viewBox="0 0 32 32" className="om-vinyl-heart-pop h-16 w-16 drop-shadow-[0_6px_22px_rgba(255,77,85,0.55)]" fill="none">
              <defs>
                <linearGradient id={heartGradId} x1="18%" y1="8%" x2="84%" y2="95%">
                  <stop offset="0%" stopColor="#ffe5e9" />
                  <stop offset="36%" stopColor="#ff5f6b" />
                  <stop offset="100%" stopColor="#d42034" />
                </linearGradient>
              </defs>
              <path
                d="M16 27.55C15.52 27.55 15.05 27.37 14.67 27.03C8.1 21.42 4 17.45 4 12.12C4 8.05 7.12 5.05 10.95 5.05C13.16 5.05 15 6.12 16 7.6C17 6.12 18.84 5.05 21.05 5.05C24.88 5.05 28 8.05 28 12.12C28 17.45 23.9 21.42 17.33 27.03C16.95 27.37 16.48 27.55 16 27.55Z"
                fill={`url(#${heartGradId})`}
                stroke="rgba(255,245,247,0.55)"
                strokeWidth="0.7"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}
        <div
          className={`vinyl-disc w-full h-full rounded-full relative shadow-[0_8px_40px_rgba(0,0,0,0.6)]${isPlaying ? ' vinyl-disc--playing' : ''}`}
          style={{
            background: `
              radial-gradient(circle at 50% 50%, #1a1a1a 0%, #0d0d0d 100%),
              repeating-radial-gradient(circle at 50% 50%, transparent 0px, transparent 2px, rgba(255,255,255,0.03) 2px, rgba(255,255,255,0.03) 3px)
            `,
          }}
        >
          <div className="absolute inset-[2%] rounded-full border border-white/[0.04]" />
          <div className="absolute inset-[5%] rounded-full border border-white/[0.03]" />
          <div className="absolute inset-[9%] rounded-full border border-white/[0.02]" />
          <div className="absolute inset-0 rounded-full bg-gradient-to-br from-white/[0.06] via-transparent to-transparent pointer-events-none" />

          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-[62%] h-[62%] rounded-full overflow-hidden ring-2 ring-black/50 shadow-inner">
              <img
                key={`${coverChangeSeq}:${allowCors ? 'cors' : 'plain'}`}
                src={renderCoverSrc}
                alt=""
                className={`w-full h-full object-cover${coverChangeSeq > 0 ? ' om-vinyl-cover-in' : ''}`}
                style={vinylCoverStyle}
                crossOrigin={allowCors && !activeCroppedUrl ? 'anonymous' : undefined}
                referrerPolicy="no-referrer"
                draggable={false}
                loading="eager"
                decoding="async"
                onLoad={(event) => {
                  if (!allowCors || !signedCover || activeCroppedUrl) return;
                  const img = event.currentTarget;
                  const existing = getCachedCoverBorderTrim(signedCover);
                  const detected = existing !== undefined ? existing : inspectCoverBorderTrim(img, signedCover);
                  if (!detected) return;
                  if (supportsObjectViewBox()) {
                    img.style.setProperty('object-view-box', detected.objectViewBox);
                    setTrimFor({ src: signedCover, trim: detected, croppedUrl: null });
                  } else {
                    const cropped = buildCroppedCoverDataUrl(img, signedCover, detected, 320);
                    if (cropped) setTrimFor({ src: signedCover, trim: detected, croppedUrl: cropped });
                  }
                }}
                onError={() => {
                  if (allowCors && signedCover) setCorsFailedFor(signedCover);
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default memo(VinylPlayer);

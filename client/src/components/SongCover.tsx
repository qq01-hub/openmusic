import { memo, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { getCoverUrl } from '../api/music';
import { getCoverPixelSize, getFallbackCoverUrl, type CoverSize } from '../lib/coverUrl';
import {
  buildCroppedCoverDataUrl,
  canUseAnonymousCorsForCover,
  cancelScheduledCoverBorderTrim,
  getCachedCoverBorderTrim,
  inspectCoverBorderTrim,
  isListScrollActive,
  scheduleCoverBorderTrim,
  supportsObjectViewBox,
  type CoverBorderTrim,
} from '../lib/coverBorderTrim';
import { useSignedApiUrl } from '../lib/signedApiUrl';
import type { Song } from '../types';

interface Props {
  song: Pick<Song, 'id' | 'source' | 'pic'> & Partial<Pick<Song, 'name'>>;
  size?: CoverSize;
  className?: string;
  eager?: boolean;
  /** 虚拟列表行内可关闭原生 lazy，避免快速滚动时 IntersectionObserver 滞后导致封面空白 */
  lazy?: boolean;
}

function coverIdentity(song: Pick<Song, 'id' | 'source' | 'pic'>): string {
  return `${song.source || 'netease'}:${song.id}:${song.pic || ''}`;
}

type LoadStage = 'primary' | 'primary-nocors' | 'proxy' | 'failed';

export default memo(function SongCover({
  song,
  size = 'thumb',
  className = '',
  eager = false,
  lazy = true,
}: Props) {
  const identity = coverIdentity(song);
  const [stageFor, setStageFor] = useState<{ id: string; stage: LoadStage } | null>(null);
  const [trimFor, setTrimFor] = useState<{
    src: string;
    trim: CoverBorderTrim | null;
    croppedUrl: string | null;
  } | null>(null);
  // stageFor 绑定 identity，切歌后 identity 变化会自动回到 primary，无需额外 effect 重置
  const stage: LoadStage = stageFor?.id === identity ? stageFor.stage : 'primary';

  const raw = getCoverUrl(song, size);
  const pixelSize = getCoverPixelSize(size);

  // 外链封面加载失败（如混合内容拦截、CDN 不支持 https）时改走同源代理兜底
  const proxyUrl = /^https?:\/\//i.test(raw)
    ? `/api/media-proxy?url=${encodeURIComponent(raw)}${pixelSize ? `&size=${pixelSize}` : ''}`
    : null;
  const target = stage === 'proxy' && proxyUrl ? proxyUrl : raw;
  const signed = useSignedApiUrl(target);
  const resolvedSrc = signed || (target && !target.startsWith('/api/media-proxy') ? target : null);
  const fallbackSeed = `${song.name || ''}:${song.source || 'netease'}:${song.id}`;
  const src = stage === 'failed' || !resolvedSrc ? getFallbackCoverUrl(fallbackSeed) : resolvedSrc;
  const allowCors = (stage === 'primary' || stage === 'proxy') && canUseAnonymousCorsForCover(src);
  const cachedTrim = allowCors ? getCachedCoverBorderTrim(src) : null;
  const activeTrim = trimFor?.src === src ? trimFor.trim : (cachedTrim ?? null);
  const activeCroppedUrl = trimFor?.src === src ? trimFor.croppedUrl : null;
  const renderSrc = activeCroppedUrl || src;
  const useViewBox = Boolean(!activeCroppedUrl && activeTrim && supportsObjectViewBox());
  const imgStyle = useViewBox && activeTrim
    ? ({ objectViewBox: activeTrim.objectViewBox } as CSSProperties)
    : undefined;
  const imgRef = useRef<HTMLImageElement>(null);
  const srcRef = useRef(src);
  srcRef.current = src;

  const applyTrimResult = (img: HTMLImageElement, sourceUrl: string, detected: CoverBorderTrim | null) => {
    if (!detected) return;
    if (supportsObjectViewBox()) {
      img.style.setProperty('object-view-box', detected.objectViewBox);
      setTrimFor((prev) => (prev?.src === sourceUrl && prev.trim?.objectViewBox === detected.objectViewBox
        ? prev
        : { src: sourceUrl, trim: detected, croppedUrl: null }));
      return;
    }
    const cropped = buildCroppedCoverDataUrl(img, sourceUrl, detected, pixelSize ?? 192);
    if (cropped) {
      setTrimFor((prev) => (prev?.src === sourceUrl && prev.croppedUrl === cropped
        ? prev
        : { src: sourceUrl, trim: detected, croppedUrl: cropped }));
    }
  };

  const applyDetectedTrim = (img: HTMLImageElement, sourceUrl: string) => {
    if (!allowCors) return;
    const existing = getCachedCoverBorderTrim(sourceUrl);
    if (existing !== undefined) {
      applyTrimResult(img, sourceUrl, existing);
      return;
    }
    // 列表高速滚屏期间跳过非首屏缩略图的像素边缘采样排队，避免滚动中调度大量 canvas 回调
    if (!eager && isListScrollActive()) return;
    if (eager && !isListScrollActive()) {
      applyTrimResult(img, sourceUrl, inspectCoverBorderTrim(img, sourceUrl));
      return;
    }
    scheduleCoverBorderTrim(img, sourceUrl, (detected) => {
      if (imgRef.current !== img || srcRef.current !== sourceUrl) return;
      applyTrimResult(img, sourceUrl, detected);
    });
  };

  // 仅首屏关键大图（eager）执行淡入动画；虚拟/常规列表缩略图跳过 opacity 翻转与 CSS 关键帧，杜绝高速滚动时批量 Style Recalc
  const useFadeIn = eager;
  const hadViewBoxRef = useRef(false);
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (!img || renderSrc.startsWith('data:')) return;
    if (!useFadeIn && !useViewBox && !hadViewBoxRef.current && isListScrollActive()) {
      return;
    }
    if (useFadeIn) {
      img.classList.remove('om-cover-fade-in');
    }
    if (!useViewBox && hadViewBoxRef.current) {
      img.style.removeProperty('object-view-box');
      hadViewBoxRef.current = false;
    } else if (useViewBox) {
      hadViewBoxRef.current = true;
    }
    if (img.complete && img.naturalWidth > 0) {
      if (!isListScrollActive() || eager) {
        applyDetectedTrim(img, src);
      }
      if (useFadeIn && img.style.opacity) img.style.opacity = '';
    } else if (useFadeIn) {
      img.style.opacity = '0';
    }
    return () => {
      cancelScheduledCoverBorderTrim(img);
    };
  }, [renderSrc, src, allowCors, useViewBox, useFadeIn, eager]);

  return (
    <img
      ref={imgRef}
      key={stage === 'primary-nocors' ? 'nocors' : 'cors'}
      src={renderSrc}
      alt=""
      className={className}
      style={imgStyle}
      width={pixelSize}
      height={pixelSize}
      crossOrigin={allowCors && !activeCroppedUrl ? 'anonymous' : undefined}
      loading={eager || !lazy ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      {...(eager ? { fetchpriority: 'high' } : {})}
      onLoad={(event) => {
        const img = event.currentTarget;
        if (!activeCroppedUrl) {
          applyDetectedTrim(img, src);
        }
        if (img.style.opacity === '0') {
          img.style.opacity = '';
          if (!isListScrollActive()) {
            img.classList.add('om-cover-fade-in');
          }
        }
      }}
      onAnimationEnd={(event) => {
        if (event.animationName === 'om-cover-fade-in') {
          event.currentTarget.classList.remove('om-cover-fade-in');
        }
      }}
      onError={(event) => {
        const img = event.currentTarget;
        img.style.opacity = '';
        img.classList.remove('om-cover-fade-in');
        if (stage === 'primary' && allowCors) {
          // 若某 CDN 节点意外不返回 CORS 头，先无缝回退普通直链再决定是否走代理
          setStageFor({ id: identity, stage: 'primary-nocors' });
          return;
        }
        setStageFor({
          id: identity,
          stage: (stage === 'primary' || stage === 'primary-nocors') && proxyUrl ? 'proxy' : 'failed',
        });
      }}
    />
  );
}, (prev, next) => (
  coverIdentity(prev.song) === coverIdentity(next.song)
  && prev.size === next.size
  && prev.className === next.className
  && prev.eager === next.eager
  && prev.lazy === next.lazy
))

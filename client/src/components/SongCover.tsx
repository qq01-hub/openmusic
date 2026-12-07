import { memo, useLayoutEffect, useRef, useState } from 'react';
import { getCoverUrl } from '../api/music';
import { getCoverPixelSize, getFallbackCoverUrl, type CoverSize } from '../lib/coverUrl';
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

type LoadStage = 'primary' | 'proxy' | 'failed';

export default memo(function SongCover({
  song,
  size = 'thumb',
  className = '',
  eager = false,
  lazy = true,
}: Props) {
  const identity = coverIdentity(song);
  const [stageFor, setStageFor] = useState<{ id: string; stage: LoadStage } | null>(null);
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
  const imgRef = useRef<HTMLImageElement>(null);

  // 未命中浏览器缓存的外链图首次加载通过独立关键帧柔滑淡入（不覆写父级 transition-transform）；已缓存图零延迟直出
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (!img || src.startsWith('data:')) return;
    img.classList.remove('om-cover-fade-in');
    if (img.complete && img.naturalWidth > 0) {
      img.style.opacity = '';
      return;
    }
    img.style.opacity = '0';
  }, [src]);

  return (
    <img
      ref={imgRef}
      key={identity}
      src={src}
      alt=""
      className={className}
      width={pixelSize}
      height={pixelSize}
      loading={eager || !lazy ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      {...(eager ? { fetchpriority: 'high' } : {})}
      onLoad={(event) => {
        const img = event.currentTarget;
        if (img.style.opacity === '0') {
          img.style.opacity = '';
          img.classList.add('om-cover-fade-in');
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
        setStageFor({
          id: identity,
          stage: stage === 'primary' && proxyUrl ? 'proxy' : 'failed',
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

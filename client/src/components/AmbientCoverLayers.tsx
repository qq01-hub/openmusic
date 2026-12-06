import { useEffect, useRef, useState } from 'react';
import {
  peekCoverBackdropTuning,
  sampleCoverBackdropTuning,
  type CoverBackdropTuning,
} from '../lib/coverBackdrop';
import { getCoverPixelSize } from '../lib/coverUrl';
import { cacheCoverImage } from '../lib/coverImageCache';
import { toProxiedMediaUrl } from '../lib/mediaProxyUrl';
import { useSignedApiUrl } from '../lib/signedApiUrl';
import { loadSharedCoverResource } from '../lib/sharedCoverResource';

interface Props {
  coverUrl: string;
  className?: string;
}

type LoadStage = 'primary' | 'proxy';

export default function AmbientCoverLayers({ coverUrl, className = 'absolute inset-0' }: Props) {
  const [stageFor, setStageFor] = useState<{ id: string; stage: LoadStage } | null>(null);
  const [activeResourceUrl, setActiveResourceUrl] = useState('');
  const [outgoingResourceUrl, setOutgoingResourceUrl] = useState('');
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [tuning, setTuning] = useState<CoverBackdropTuning>(() => peekCoverBackdropTuning(coverUrl));
  const committedUrlRef = useRef('');

  const stage: LoadStage = stageFor?.id === coverUrl ? stageFor.stage : 'primary';

  useEffect(() => {
    setStageFor(null);
    setTuning(peekCoverBackdropTuning(coverUrl));
    let cancelled = false;
    void sampleCoverBackdropTuning(coverUrl).then((nextTuning) => {
      if (!cancelled) setTuning(nextTuning);
    });
    return () => {
      cancelled = true;
    };
  }, [coverUrl]);

  const pixelSize = getCoverPixelSize('medium');
  // 与 SongCover 一致：先直链，失败再走 media-proxy（避免代理限流导致背景偶发空白）
  const proxyUrl = /^https?:\/\//i.test(coverUrl)
    ? `/api/media-proxy?url=${encodeURIComponent(coverUrl)}${pixelSize ? `&size=${pixelSize}` : ''}`
    : null;
  const target = stage === 'proxy' && proxyUrl ? proxyUrl : coverUrl;
  const signedCover = useSignedApiUrl(target);
  const displayUrl = signedCover || '';

  useEffect(() => {
    if (!displayUrl) {
      setActiveResourceUrl('');
      return undefined;
    }
    let cancelled = false;
    void loadSharedCoverResource(displayUrl)
      .then((sharedUrl) => {
        if (cancelled) return;
        if (committedUrlRef.current && committedUrlRef.current !== sharedUrl) {
          setOutgoingResourceUrl(committedUrlRef.current);
        }
        setActiveResourceUrl(sharedUrl);
      })
      .catch(() => {
        if (!cancelled) setActiveResourceUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [displayUrl]);

  const activeLoaded = Boolean(activeResourceUrl) && loadedUrl === activeResourceUrl;

  useEffect(() => {
    if (!activeLoaded || !outgoingResourceUrl) return undefined;
    const timer = window.setTimeout(() => {
      setOutgoingResourceUrl('');
    }, 560);
    return () => window.clearTimeout(timer);
  }, [activeLoaded, outgoingResourceUrl]);

  return (
    <div className={`${className} overflow-hidden`} aria-hidden>
      <div className="absolute inset-0 bg-[#09090b]" />

      {/* 预烘焙双栈交叉淡入：仅对 opacity 做过渡，禁止对 blur(44px) 做每帧动画重算 */}
      {outgoingResourceUrl && outgoingResourceUrl !== activeResourceUrl ? (
        <img
          key={`out-${outgoingResourceUrl}`}
          src={outgoingResourceUrl}
          alt=""
          referrerPolicy="no-referrer"
          decoding="async"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-500"
          style={{
            opacity: activeLoaded ? 0 : tuning.coverOpacity * 0.85,
            filter: `blur(44px) brightness(${tuning.imgBrightness}) saturate(1.38)`,
            transform: 'scale(1.14) translateZ(0)',
          }}
        />
      ) : null}

      {activeResourceUrl ? (
        <img
          key={`in-${activeResourceUrl}`}
          src={activeResourceUrl}
          alt=""
          referrerPolicy="no-referrer"
          decoding="async"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-500"
          style={{
            opacity: activeLoaded ? tuning.coverOpacity : 0,
            filter: `blur(44px) brightness(${tuning.imgBrightness}) saturate(1.42)`,
            transform: 'scale(1.14) translateZ(0)',
          }}
          ref={(img) => {
            if (img?.complete && img.naturalWidth > 0 && loadedUrl !== activeResourceUrl) {
              queueMicrotask(() => {
                committedUrlRef.current = activeResourceUrl;
                setLoadedUrl(activeResourceUrl);
              });
            }
          }}
          onLoad={(event) => {
            const img = event.currentTarget;
            committedUrlRef.current = activeResourceUrl;
            setLoadedUrl(activeResourceUrl);
            if (coverUrl && (stage === 'proxy' || !/^https?:\/\//i.test(coverUrl))) {
              cacheCoverImage(coverUrl, img);
              cacheCoverImage(toProxiedMediaUrl(coverUrl), img);
            }
          }}
          onError={() => {
            if (stage === 'primary' && proxyUrl) {
              setStageFor({ id: coverUrl, stage: 'proxy' });
              return;
            }
            setLoadedUrl(null);
          }}
        />
      ) : null}

      {/* 层 1：双光团动态氛围光场（主聚光打亮中栏队列舞台，副光晕托起两翼呼吸感） */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-500"
        style={{
          background: [
            `radial-gradient(64% 56% at 50% 34%, rgb(${tuning.primaryGlowRgb} / 0.42), transparent 72%)`,
            `radial-gradient(54% 50% at 16% 74%, rgb(${tuning.secondaryGlowRgb} / 0.28), transparent 70%)`,
            `radial-gradient(48% 46% at 86% 24%, rgb(${tuning.primaryGlowRgb} / 0.22), transparent 68%)`,
          ].join(', '),
        }}
      />

      {/* 层 2：单层柔暗角可读性护栏（砍掉原 4 层厚黑幕，保留白字高对比度） */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `linear-gradient(180deg, rgba(8, 8, 10, ${tuning.vignetteTop}) 0%, rgba(8, 8, 10, ${tuning.vignetteMiddle}) 46%, rgba(8, 8, 10, ${tuning.vignetteBottom}) 100%)`,
        }}
      />
    </div>
  );
}

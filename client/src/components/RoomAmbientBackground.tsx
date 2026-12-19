import { Component, memo, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { getCoverUrl } from '../api/music';
import type { QueueItem } from '../types';
import { ROOM_VISUAL_MODE_META, type RoomVisualMode } from '../lib/roomVisualPreset';
import { roomVisualFxLive, subscribeRoomVisualFx } from '../lib/roomVisualFxLive';
import { effectiveBackgroundColor } from '../lib/roomVisualAppearance';
import { syncGalaxyHandGestureMode } from './galaxy/lib/galaxyHandGesture';
import AmbientCoverLayers from './AmbientCoverLayers';
import {
  applyRoomAmbientPaletteCssVars,
  peekCachedCoverBackdropTuning,
  sampleCoverBackdropTuning,
} from '../lib/coverBackdrop';
import { AMBIENT_COVER_EMPTY_GRACE_MS } from '../lib/ambientCoverTransition';
import { setDynamicCoverThemeColor } from '../lib/roomThemeColor';
import { lazyWithRetry } from '../lib/lazyWithRetry';
import { LOCAL_BACKGROUND_MEDIA_REF, readLocalBackgroundMedia } from '../lib/localBackgroundMedia';
import { isHostPageHidden, subscribeHostVisibility } from '../hooks/useVisualRenderPolicy';

const GalaxyBackground = lazyWithRetry(() => import('./galaxy/GalaxyBackground3D'), 'GalaxyBackground3D');
const FoliaBackground = lazyWithRetry(() => import('./immersive/FoliaBackground'), 'FoliaBackground');
const TopographyBackground = lazyWithRetry(() => import('./topography/TopographyBackground3D'), 'TopographyBackground3D');
const SonicWorkshopBackground = lazyWithRetry(() => import('./topography/SonicWorkshopBackground'), 'SonicWorkshopBackground');

class VisualStageErrorBoundary extends Component<
  { resetKey: string; fallback: ReactNode; onErrorFallback?: () => void; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  componentDidCatch(error: Error) {
    console.warn('动态背景渲染异常，已自动回退为封面柔光背景：', error);
    this.props.onErrorFallback?.();
  }

  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

interface Props {
  song: Pick<QueueItem, 'queueId' | 'id' | 'source' | 'name' | 'artist' | 'pic' | 'url' | 'duration'> | null | undefined;
  visualMode: RoomVisualMode;
  isPlaying: boolean;
  occluded?: boolean;
  immersivePanelFocus?: 'search' | 'queue' | 'chat' | null;
}

export default memo(function RoomAmbientBackground({
  song,
  visualMode,
  isPlaying,
  occluded = false,
  immersivePanelFocus = null,
}: Props) {
  const coverUrl = song ? getCoverUrl(song, 'medium') : null;
  const effectiveVisualMode = visualMode;
  const meta = ROOM_VISUAL_MODE_META[effectiveVisualMode];
  const shaderPreset = meta.shaderPreset;
  const showShaderBackground = shaderPreset !== undefined;
  const isTopography = effectiveVisualMode === 'topography';
  const isSonicWorkshop = effectiveVisualMode === 'topography-we';
  const showCoverUnderlay = effectiveVisualMode === 'cover-bg';

  useEffect(() => {
    if (!coverUrl) {
      // 切歌或漫游过渡期间短暂无封面时不立刻刷成灰黑；仅在真正空队列超过宽限期后再恢复默认主题
      const resetTimer = window.setTimeout(() => {
        applyRoomAmbientPaletteCssVars(null);
        setDynamicCoverThemeColor(null);
      }, AMBIENT_COVER_EMPTY_GRACE_MS);
      return () => {
        window.clearTimeout(resetTimer);
      };
    }
    const cached = peekCachedCoverBackdropTuning(coverUrl);
    if (cached) {
      applyRoomAmbientPaletteCssVars(cached);
      setDynamicCoverThemeColor(cached.accentHex);
    }
    let cancelled = false;
    void sampleCoverBackdropTuning(coverUrl).then((tuning) => {
      if (cancelled) return;
      applyRoomAmbientPaletteCssVars(tuning);
      setDynamicCoverThemeColor(tuning.accentHex);
    });
    return () => {
      cancelled = true;
    };
  }, [coverUrl]);

  useEffect(() => () => {
    applyRoomAmbientPaletteCssVars(null);
    setDynamicCoverThemeColor(null);
  }, []);

  const [bgStyle, setBgStyle] = useState(() => {
    const fx = roomVisualFxLive.current;
    return {
      color: effectiveBackgroundColor(fx),
      opacity: fx.backgroundOpacity,
      media: fx.backgroundMedia,
    };
  });
  const [localMedia, setLocalMedia] = useState<{ url: string; type: string } | null>(null);
  const [customMediaReady, setCustomMediaReady] = useState(false);
  const [webglFallback, setWebglFallback] = useState(false);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const objectUrlRef = useRef('');

  useEffect(() => {
    setWebglFallback(false);
  }, [effectiveVisualMode]);

  const revokeLocalMediaUrl = useCallback(() => {
    if (!objectUrlRef.current) return;
    URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = '';
  }, []);

  useEffect(() => {
    const sync = () => {
      const fx = roomVisualFxLive.current;
      setBgStyle({
        color: effectiveBackgroundColor(fx),
        opacity: fx.backgroundOpacity,
        media: fx.backgroundMedia,
      });
    };
    sync();
    return subscribeRoomVisualFx(sync);
  }, []);

  useEffect(() => {
    let disposed = false;
    const load = async () => {
      if (bgStyle.media !== LOCAL_BACKGROUND_MEDIA_REF) {
        revokeLocalMediaUrl();
        setLocalMedia(null);
        return;
      }
      try {
        const record = await readLocalBackgroundMedia();
        if (disposed) return;
        if (!record) {
          revokeLocalMediaUrl();
          setLocalMedia(null);
          return;
        }
        const nextUrl = URL.createObjectURL(record.blob);
        // 先挂新的再回收旧的，避免 DOM 上短暂指向一个已经失效的 blob
        revokeLocalMediaUrl();
        objectUrlRef.current = nextUrl;
        setLocalMedia({ url: nextUrl, type: record.type || record.blob.type });
      } catch (error) {
        console.warn('Unable to load local background media:', error);
        if (!disposed) {
          revokeLocalMediaUrl();
          setLocalMedia(null);
        }
      }
    };
    void load();
    const refresh = () => void load();
    window.addEventListener('openmusic:local-background-updated', refresh);
    return () => {
      disposed = true;
      window.removeEventListener('openmusic:local-background-updated', refresh);
    };
  }, [bgStyle.media, revokeLocalMediaUrl]);

  // 只在真正卸载时回收；effect 重跑时回收会让还挂在 DOM 上的 blob 变死链
  useEffect(() => revokeLocalMediaUrl, [revokeLocalMediaUrl]);

  useEffect(() => {
    if (!localMedia?.type.startsWith('video/')) return;
    const syncVideoVisibility = () => {
      const video = localVideoRef.current;
      if (!video) return;
      if (occluded || isHostPageHidden()) {
        video.pause();
      } else {
        void video.play().catch(() => undefined);
      }
    };
    syncVideoVisibility();
    return subscribeHostVisibility(syncVideoVisibility);
  }, [localMedia?.type, localMedia?.url, occluded]);

  const resolvedCustomMediaUrl = bgStyle.media === LOCAL_BACKGROUND_MEDIA_REF
    ? (localMedia?.url || '')
    : (bgStyle.media || '');
  const isCustomVideo = Boolean(localMedia?.type.startsWith('video/'));

  useEffect(() => {
    if (!resolvedCustomMediaUrl) {
      setCustomMediaReady(false);
      return;
    }
    if (isCustomVideo) {
      setCustomMediaReady(false);
      return;
    }
    let cancelled = false;
    const probe = new Image();
    probe.decoding = 'async';
    probe.onload = () => {
      if (!cancelled) setCustomMediaReady(true);
    };
    probe.onerror = () => {
      if (!cancelled) setCustomMediaReady(false);
    };
    probe.src = resolvedCustomMediaUrl;
    if (probe.complete && probe.naturalWidth > 0) {
      setCustomMediaReady(true);
    }
    return () => {
      cancelled = true;
    };
  }, [resolvedCustomMediaUrl, isCustomVideo]);

  const showGalaxyShader = shaderPreset !== undefined;
  const hasCustomMedia = Boolean(resolvedCustomMediaUrl && customMediaReady);
  // 着色器清屏透明，让本机图片/视频作为底层背景透出
  const transparentShaderBg = hasCustomMedia;
  const coverFallbackNode = (
    <div className="absolute inset-0">
      <AmbientCoverLayers coverUrl={coverUrl} />
    </div>
  );
  const handleStageErrorFallback = useCallback(() => {
    setWebglFallback(true);
  }, []);

  useEffect(() => {
    if (!showGalaxyShader || occluded) {
      void syncGalaxyHandGestureMode('off');
      return;
    }
    void syncGalaxyHandGestureMode(roomVisualFxLive.current.cameraInteraction);
    return () => {
      void syncGalaxyHandGestureMode('off');
    };
  }, [showGalaxyShader, occluded]);

  return (
    <div
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      style={occluded ? { contentVisibility: 'hidden' } : undefined}
      aria-hidden={occluded || effectiveVisualMode !== 'folia' || undefined}
    >
      {effectiveVisualMode === 'folia' ? (
        <VisualStageErrorBoundary
          resetKey={`folia:${effectiveVisualMode}`}
          fallback={coverFallbackNode}
          onErrorFallback={handleStageErrorFallback}
        >
          <Suspense fallback={coverFallbackNode}>
            <FoliaBackground song={song} isPlaying={isPlaying} paused={occluded} />
          </Suspense>
        </VisualStageErrorBoundary>
      ) : null}
      {isCustomVideo && resolvedCustomMediaUrl ? (
        <video
          ref={localVideoRef}
          className="absolute inset-0 h-full w-full object-cover"
          src={resolvedCustomMediaUrl}
          style={{ opacity: customMediaReady ? bgStyle.opacity : 0 }}
          onLoadedData={() => setCustomMediaReady(true)}
          onError={() => setCustomMediaReady(false)}
          autoPlay={!occluded}
          loop
          muted
          playsInline
          preload="metadata"
        />
      ) : resolvedCustomMediaUrl && customMediaReady ? (
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage: `url("${resolvedCustomMediaUrl}")`,
            opacity: bgStyle.opacity,
          }}
        />
      ) : null}
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: bgStyle.color,
          // 有本机媒体时只铺一层淡色罩，避免把图片/视频盖死
          opacity: hasCustomMedia ? Math.min(0.42, bgStyle.opacity * 0.45) : bgStyle.opacity,
        }}
      />
      {effectiveVisualMode === 'off' && !hasCustomMedia ? <div className="absolute inset-0 bg-[#08090b]" /> : null}
      {(showCoverUnderlay || webglFallback) && !hasCustomMedia ? coverFallbackNode : null}
      {showShaderBackground ? (
        <VisualStageErrorBoundary
          resetKey={`shader:${effectiveVisualMode}:${shaderPreset ?? 'none'}`}
          fallback={coverFallbackNode}
          onErrorFallback={handleStageErrorFallback}
        >
          <Suspense fallback={coverFallbackNode}>
            {isTopography ? (
              <TopographyBackground
                coverUrl={coverUrl}
                isPlaying={isPlaying}
                song={song}
                transparentBg={transparentShaderBg}
                paused={occluded}
                onWebglFallback={setWebglFallback}
              />
            ) : (
              <GalaxyBackground
                coverUrl={coverUrl}
                preset={shaderPreset!}
                isPlaying={isPlaying}
                song={song}
                immersivePanelFocus={immersivePanelFocus}
                transparentBg={transparentShaderBg}
                paused={occluded}
                onWebglFallback={setWebglFallback}
              />
            )}
          </Suspense>
        </VisualStageErrorBoundary>
      ) : null}
      {isSonicWorkshop ? (
        <VisualStageErrorBoundary
          resetKey={`sonic:${effectiveVisualMode}`}
          fallback={coverFallbackNode}
          onErrorFallback={handleStageErrorFallback}
        >
          <Suspense fallback={coverFallbackNode}>
            <div
              className="absolute inset-0"
              style={hasCustomMedia ? { opacity: Math.max(0.55, 1 - (1 - bgStyle.opacity) * 0.55) } : undefined}
            >
              <SonicWorkshopBackground
                isPlaying={isPlaying}
                song={song}
                paused={occluded}
                onWebglFallback={setWebglFallback}
              />
            </div>
          </Suspense>
        </VisualStageErrorBoundary>
      ) : null}
    </div>
  );
});

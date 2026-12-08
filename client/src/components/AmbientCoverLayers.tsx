import { useEffect, useRef, useState } from 'react';
import {
  extractCoverBackdropTuning,
  peekCachedCoverBackdropTuning,
  peekCoverBackdropTuning,
  sampleCoverBackdropTuning,
  type CoverBackdropTuning,
} from '../lib/coverBackdrop';
import { getCoverPixelSize } from '../lib/coverUrl';
import { cacheCoverImage } from '../lib/coverImageCache';
import { toProxiedMediaUrl } from '../lib/mediaProxyUrl';
import { resolveSignedApiUrl } from '../lib/signedApiUrl';
import { loadSharedCoverResource } from '../lib/sharedCoverResource';
import {
  AMBIENT_COVER_EMPTY_GRACE_MS,
  AMBIENT_COVER_FADE_MS,
  commitReadyAmbientCover,
  createInitialAmbientCoverState,
  finishAmbientCoverEmptyFade,
  finishAmbientCoverTransition,
  revealIncomingAmbientCover,
  startAmbientCoverEmptyFade,
  type AmbientCoverLayerSnapshot,
} from '../lib/ambientCoverTransition';

interface Props {
  coverUrl: string | null | undefined;
  className?: string;
}

const PALETTE_WAIT_BUDGET_MS = 420;

async function preloadDecodedImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    let settled = false;
    const finishOk = () => {
      if (settled) return;
      settled = true;
      resolve(img);
    };
    const finishErr = () => {
      if (settled) return;
      settled = true;
      reject(new Error('cover decode failed'));
    };
    img.onload = () => {
      if (typeof img.decode === 'function') {
        void img.decode().then(finishOk, finishOk);
      } else {
        finishOk();
      }
    };
    img.onerror = finishErr;
    img.src = src;
    if (img.complete && img.naturalWidth > 0) {
      if (typeof img.decode === 'function') {
        void img.decode().then(finishOk, finishOk);
      } else {
        finishOk();
      }
    }
  });
}

async function resolveAndPreloadCover(coverUrl: string): Promise<{
  resourceUrl: string;
  image: HTMLImageElement;
  usedProxy: boolean;
}> {
  const pixelSize = getCoverPixelSize('medium');
  const proxyUrl = /^https?:\/\//i.test(coverUrl)
    ? `/api/media-proxy?url=${encodeURIComponent(coverUrl)}${pixelSize ? `&size=${pixelSize}` : ''}`
    : null;

  const tryCandidate = async (candidate: string, usedProxy: boolean) => {
    const signed = await resolveSignedApiUrl(candidate);
    if (!signed) throw new Error('empty signed cover url');
    const resourceUrl = await loadSharedCoverResource(signed);
    if (!resourceUrl) throw new Error('empty shared cover resource');
    const image = await preloadDecodedImage(resourceUrl);
    return { resourceUrl, image, usedProxy };
  };

  try {
    return await tryCandidate(coverUrl, false);
  } catch {
    if (!proxyUrl) throw new Error('cover load failed');
    return tryCandidate(proxyUrl, true);
  }
}

function AmbientCoverLayerPlate({
  snapshot,
  opacity,
  transitionMs,
}: {
  snapshot: AmbientCoverLayerSnapshot;
  opacity: number;
  transitionMs: number;
}) {
  const { resourceUrl, tuning } = snapshot;
  return (
    <div
      className="pointer-events-none absolute inset-0 isolate bg-[#09090b]"
      style={{
        opacity,
        transform: 'translateZ(0)',
        transition: transitionMs > 0
          ? `opacity ${transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
          : 'none',
        willChange: transitionMs > 0 ? 'opacity' : 'auto',
      }}
    >
      <img
        src={resourceUrl}
        alt=""
        referrerPolicy="no-referrer"
        decoding="sync"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        style={{
          opacity: tuning.coverOpacity,
          filter: `blur(44px) brightness(${tuning.imgBrightness}) saturate(${tuning.imgSaturate ?? 1.08})`,
          transform: 'scale(1.14) translateZ(0)',
          transition: 'opacity 500ms ease, filter 500ms ease',
        }}
      />

      {/* 层 1：双光团动态氛围光场（随封面快照绑定同步淡入，高彩度封面自动收束避免过饱和色溢） */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          opacity: tuning.glowOpacity ?? 1,
          background: [
            `radial-gradient(64% 56% at 50% 34%, rgb(${tuning.primaryGlowRgb} / 0.36), transparent 72%)`,
            `radial-gradient(54% 50% at 16% 74%, rgb(${tuning.secondaryGlowRgb} / 0.24), transparent 70%)`,
            `radial-gradient(48% 46% at 86% 24%, rgb(${tuning.primaryGlowRgb} / 0.18), transparent 68%)`,
          ].join(', '),
          transition: 'opacity 500ms ease',
        }}
      />

      {/* 层 2：单层柔暗角可读性护栏（保留白字高对比度） */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `linear-gradient(180deg, rgba(8, 8, 10, ${tuning.vignetteTop}) 0%, rgba(8, 8, 10, ${tuning.vignetteMiddle}) 46%, rgba(8, 8, 10, ${tuning.vignetteBottom}) 100%)`,
        }}
      />
    </div>
  );
}

export default function AmbientCoverLayers({ coverUrl, className = 'absolute inset-0' }: Props) {
  const [state, setState] = useState(createInitialAmbientCoverState);
  const seqRef = useRef(0);
  const fadeMs = typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 0
    : AMBIENT_COVER_FADE_MS;

  useEffect(() => {
    const normalized = String(coverUrl || '').trim();
    if (!normalized) {
      // 切歌或漫游加载期间 coverUrl 可能短暂为空：保留上一首封面托底，超过宽限期仍为空才柔隐收场
      const graceTimer = window.setTimeout(() => {
        setState((prev) => startAmbientCoverEmptyFade(prev));
      }, AMBIENT_COVER_EMPTY_GRACE_MS);
      return () => {
        window.clearTimeout(graceTimer);
      };
    }

    let cancelled = false;
    const cachedPalette = peekCachedCoverBackdropTuning(normalized);
    const palettePromise: Promise<CoverBackdropTuning> = cachedPalette
      ? Promise.resolve(cachedPalette)
      : sampleCoverBackdropTuning(normalized);

    void resolveAndPreloadCover(normalized)
      .then(async ({ resourceUrl, image, usedProxy }) => {
        if (cancelled) return;
        if (usedProxy || !/^https?:\/\//i.test(normalized)) {
          cacheCoverImage(normalized, image);
          cacheCoverImage(toProxiedMediaUrl(normalized), image);
        }

        // 短窗口等待主色采样同步落地，避免新封面与光晕分两拍跳变；同源/代理图优先同步取色
        let resolvedTuning: CoverBackdropTuning;
        let waitLatePalette = false;
        const inlineTuning = !cachedPalette
          && (usedProxy || resourceUrl.startsWith('blob:') || !/^https?:\/\//i.test(normalized))
          ? extractCoverBackdropTuning(image)
          : null;

        if (cachedPalette) {
          resolvedTuning = cachedPalette;
        } else if (inlineTuning) {
          resolvedTuning = inlineTuning;
        } else {
          let paletteTimer = 0;
          const raceResult = await Promise.race([
            palettePromise.then((value) => ({ ready: true as const, value })),
            new Promise<{ ready: false }>((resolve) => {
              paletteTimer = window.setTimeout(() => resolve({ ready: false }), PALETTE_WAIT_BUDGET_MS);
            }),
          ]);
          window.clearTimeout(paletteTimer);
          if (cancelled) return;
          resolvedTuning = raceResult.ready ? raceResult.value : peekCoverBackdropTuning(normalized);
          waitLatePalette = !raceResult.ready;
        }

        const nextId = ++seqRef.current;
        setState((prev) => commitReadyAmbientCover(prev, {
          id: nextId,
          coverUrl: normalized,
          resourceUrl,
          tuning: resolvedTuning,
        }));

        if (waitLatePalette) {
          void palettePromise.then((lateTuning) => {
            if (cancelled) return;
            setState((prev) => commitReadyAmbientCover(prev, {
              id: nextId,
              coverUrl: normalized,
              resourceUrl,
              tuning: lateTuning,
            }));
          });
        }
      })
      .catch(() => {
        // 新封面拉取失败时静默保留当前底图，绝不闪黑清空
      });

    return () => {
      cancelled = true;
    };
  }, [coverUrl]);

  const incomingId = state.incoming?.id ?? 0;

  // 顶层新封面先以 opacity: 0 提交首帧，再在下一帧触发丝滑渐入；过渡完毕后晋升为托底 base 层
  useEffect(() => {
    if (!incomingId) return undefined;
    if (fadeMs <= 0) {
      setState((prev) => finishAmbientCoverTransition(prev, incomingId));
      return undefined;
    }

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setState((prev) => revealIncomingAmbientCover(prev, incomingId));
      });
    });

    const settleTimer = window.setTimeout(() => {
      setState((prev) => finishAmbientCoverTransition(prev, incomingId));
    }, fadeMs + 80);

    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      window.clearTimeout(settleTimer);
    };
  }, [incomingId, fadeMs]);

  // 空房间柔隐收场结束后清理底图
  useEffect(() => {
    if (!state.emptyFading) return undefined;
    const timer = window.setTimeout(() => {
      setState((prev) => finishAmbientCoverEmptyFade(prev));
    }, Math.max(80, fadeMs + 60));
    return () => window.clearTimeout(timer);
  }, [state.emptyFading, fadeMs]);

  const layers: Array<{
    snapshot: AmbientCoverLayerSnapshot;
    opacity: number;
    transitionMs: number;
  }> = [];
  if (state.base) {
    layers.push({ snapshot: state.base, opacity: 1, transitionMs: 0 });
  }
  if (state.incoming) {
    layers.push({
      snapshot: state.incoming,
      opacity: state.incomingVisible ? 1 : 0,
      transitionMs: fadeMs,
    });
  }

  return (
    <div className={`${className} overflow-hidden`} style={{ contain: 'strict' }} aria-hidden>
      {/* 极静无曲托底：仅在初次无封面或队列清空柔隐后露出 */}
      <div
        className="absolute inset-0 bg-[#09090b]"
        style={{
          backgroundImage: [
            'radial-gradient(60% 52% at 50% 34%, rgb(var(--om-accent-rgb) / 0.12), transparent 72%)',
            'radial-gradient(50% 48% at 18% 76%, rgba(255, 255, 255, 0.04), transparent 70%)',
          ].join(', '),
        }}
      />

      {layers.length > 0 ? (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            opacity: state.emptyFading ? 0 : 1,
            transition: fadeMs > 0
              ? `opacity ${fadeMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
              : 'none',
          }}
        >
          {/* 使用稳定 snapshot.id 作为 key：incoming 晋升为 base 时复用同一 DOM 与 GPU 模糊层，消除收尾重绘闪动 */}
          {layers.map((layer) => (
            <AmbientCoverLayerPlate
              key={layer.snapshot.id}
              snapshot={layer.snapshot}
              opacity={layer.opacity}
              transitionMs={layer.transitionMs}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

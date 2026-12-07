import { resolveSignedApiUrl } from './signedApiUrl';
import { themeRgbToHex, type ThemeRgb } from './roomThemeColor';

export type CoverBackdropTuning = {
  coverOpacity: number;
  vignetteTop: number;
  vignetteMiddle: number;
  vignetteBottom: number;
  imgBrightness: number;
  accentHex: string;
  primaryGlowRgb: string;
  secondaryGlowRgb: string;
  surfaceTintRgb: string;
};

const DEFAULT_PRIMARY_GLOW_RGB = '112 112 120';
const DEFAULT_SECONDARY_GLOW_RGB = '76 76 82';
const DEFAULT_SURFACE_TINT_RGB = '20 20 23';
const DEFAULT_COVER_ACCENT_HEX = '#ff4d55';

const FALLBACK_TUNING: CoverBackdropTuning = {
  coverOpacity: 0.72,
  vignetteTop: 0.3,
  vignetteMiddle: 0.22,
  vignetteBottom: 0.46,
  imgBrightness: 0.9,
  accentHex: DEFAULT_COVER_ACCENT_HEX,
  primaryGlowRgb: DEFAULT_PRIMARY_GLOW_RGB,
  secondaryGlowRgb: DEFAULT_SECONDARY_GLOW_RGB,
  surfaceTintRgb: DEFAULT_SURFACE_TINT_RGB,
};

const PALETTE_CACHE_MAX = 64;
const paletteCache = new Map<string, CoverBackdropTuning>();
const paletteInflight = new Map<string, Promise<CoverBackdropTuning>>();

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(v: number): number {
  const clamped = Math.min(1, Math.max(0, v));
  const encoded = clamped <= 0.0031308
    ? 12.92 * clamped
    : 1.055 * (clamped ** (1 / 2.4)) - 0.055;
  return Math.round(encoded * 255);
}

function rgbToOklch(r255: number, g255: number, b255: number): { l: number; c: number; h: number } {
  const r = srgbToLinear(r255);
  const g = srgbToLinear(g255);
  const b = srgbToLinear(b255);

  const lLin = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const mLin = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const sLin = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(lLin);
  const m_ = Math.cbrt(mLin);
  const s_ = Math.cbrt(sLin);

  const L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_;

  const C = Math.hypot(A, B);
  const h = C < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return { l: L, c: C, h };
}

function oklchToLinearRgb(L: number, C: number, hDeg: number): { r: number; g: number; b: number } {
  const rad = (hDeg * Math.PI) / 180;
  const A = C * Math.cos(rad);
  const B = C * Math.sin(rad);

  const l_ = L + 0.3963377774 * A + 0.2158037573 * B;
  const m_ = L - 0.1055613458 * A - 0.0638541728 * B;
  const s_ = L - 0.0894841775 * A - 1.2914855480 * B;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return {
    r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  };
}

function inSrgbGamut({ r, g, b }: { r: number; g: number; b: number }): boolean {
  return r >= -0.001 && r <= 1.001 && g >= -0.001 && g <= 1.001 && b >= -0.001 && b <= 1.001;
}

/** 将 OKLCH 色值安全钳制回 sRGB 色域，保持色相恒定不偏色 */
function oklchToSafeRgb(L: number, targetC: number, hDeg: number): ThemeRgb {
  const direct = oklchToLinearRgb(L, targetC, hDeg);
  if (inSrgbGamut(direct)) {
    return {
      r: linearToSrgb(direct.r),
      g: linearToSrgb(direct.g),
      b: linearToSrgb(direct.b),
    };
  }
  let lo = 0;
  let hi = targetC;
  for (let i = 0; i < 7; i += 1) {
    const mid = (lo + hi) * 0.5;
    if (inSrgbGamut(oklchToLinearRgb(L, mid, hDeg))) lo = mid;
    else hi = mid;
  }
  const safe = oklchToLinearRgb(L, lo, hDeg);
  return {
    r: linearToSrgb(safe.r),
    g: linearToSrgb(safe.g),
    b: linearToSrgb(safe.b),
  };
}

function formatRgbTriplet({ r, g, b }: ThemeRgb): string {
  return `${r} ${g} ${b}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** 采样封面平均亮度（0=暗，1=亮） */
export function measureCoverLuminance(img: HTMLImageElement): number | null {
  try {
    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    let sum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 16) continue;
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      count += 1;
    }

    return count ? sum / count / 255 : null;
  } catch {
    return null;
  }
}

function computeBrightCoverFactor(luminance: number): number {
  const bright = Math.max(0, luminance - 0.46);
  return Math.min(1, bright / 0.44);
}

/** 融合整体均值、高分位亮度与上半区均值，避免白底+局部暗主体（如大面积留白封面）被均值低估 */
export function computeEffectiveCoverLuminance(
  meanLuminance: number,
  p80Luminance: number,
  topMeanLuminance: number,
): number {
  const weighted = meanLuminance * 0.45 + p80Luminance * 0.35 + topMeanLuminance * 0.2;
  return clamp(Math.max(meanLuminance, weighted), 0, 1);
}

/** 根据封面亮度计算背景遮罩与压暗参数（供无像素调色板时兜底） */
export function tuneCoverBackdrop(luminance: number | null): CoverBackdropTuning {
  if (luminance == null) return FALLBACK_TUNING;

  const factor = computeBrightCoverFactor(luminance);

  return {
    ...FALLBACK_TUNING,
    coverOpacity: Number((0.82 - factor * 0.32).toFixed(3)),
    vignetteTop: Number((0.2 + factor * 0.26).toFixed(3)),
    vignetteMiddle: Number((0.1 + factor * 0.28).toFixed(3)),
    vignetteBottom: Number((0.38 + factor * 0.16).toFixed(3)),
    imgBrightness: Number((1.08 - factor * 0.5).toFixed(3)),
  };
}

/** 从已解码同源 <img> 提取感知均衡的 OKLCH 氛围光场与主题强调色 */
export function extractCoverBackdropTuning(img: HTMLImageElement): CoverBackdropTuning | null {
  try {
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    const BIN_COUNT = 12;
    const binWeight = new Float64Array(BIN_COUNT);
    const binCos = new Float64Array(BIN_COUNT);
    const binSin = new Float64Array(BIN_COUNT);
    const binChromaSum = new Float64Array(BIN_COUNT);

    let lumSum = 0;
    let topLumSum = 0;
    let topValidPixels = 0;
    let validPixels = 0;
    let colorfulWeightSum = 0;
    const pixelLuminances: number[] = [];
    const topBandRowLimit = Math.ceil(size * 0.68);

    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3];
      if (alpha < 32) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      const pixelLum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      lumSum += pixelLum;
      validPixels += 1;
      pixelLuminances.push(pixelLum);
      const row = Math.floor((i / 4) / size);
      if (row < topBandRowLimit) {
        topLumSum += pixelLum;
        topValidPixels += 1;
      }

      const { l, c, h } = rgbToOklch(r, g, b);
      if (l < 0.15 || l > 0.94 || c < 0.026) continue;

      const midtoneBoost = 1 - Math.min(0.65, Math.abs(l - 0.58) * 1.15);
      const weight = (c ** 1.25) * midtoneBoost;
      const bin = Math.floor(((h % 360) / 360) * BIN_COUNT) % BIN_COUNT;
      const rad = (h * Math.PI) / 180;

      binWeight[bin] += weight;
      binCos[bin] += Math.cos(rad) * weight;
      binSin[bin] += Math.sin(rad) * weight;
      binChromaSum[bin] += c * weight;
      colorfulWeightSum += weight;
    }

    if (!validPixels) return null;
    pixelLuminances.sort((a, b) => a - b);
    const meanLuminance = lumSum / validPixels;
    const topMeanLuminance = topValidPixels > 0 ? topLumSum / topValidPixels : meanLuminance;
    const p80Luminance = pixelLuminances[Math.min(pixelLuminances.length - 1, Math.floor(pixelLuminances.length * 0.8))] ?? meanLuminance;
    const effectiveLuminance = computeEffectiveCoverLuminance(meanLuminance, p80Luminance, topMeanLuminance);
    const brightFactor = computeBrightCoverFactor(effectiveLuminance);
    const base = tuneCoverBackdrop(effectiveLuminance);

    let primaryBin = -1;
    let primaryMax = 0;
    for (let b = 0; b < BIN_COUNT; b += 1) {
      if (binWeight[b] > primaryMax) {
        primaryMax = binWeight[b];
        primaryBin = b;
      }
    }

    const isAchromatic = primaryBin < 0 || colorfulWeightSum / validPixels < 0.008;
    if (isAchromatic) {
      const glowPrimary = oklchToSafeRgb(0.52 - brightFactor * 0.24, 0.004, 240);
      const glowSecondary = oklchToSafeRgb(0.42 - brightFactor * 0.2, 0.004, 240);
      const surfaceTint = oklchToSafeRgb(0.195 - brightFactor * 0.025, 0.004, 240);
      return {
        ...base,
        accentHex: DEFAULT_COVER_ACCENT_HEX,
        primaryGlowRgb: formatRgbTriplet(glowPrimary),
        secondaryGlowRgb: formatRgbTriplet(glowSecondary),
        surfaceTintRgb: formatRgbTriplet(surfaceTint),
      };
    }

    const primaryHue = ((Math.atan2(binSin[primaryBin], binCos[primaryBin]) * 180) / Math.PI + 360) % 360;
    const avgChroma = binChromaSum[primaryBin] / Math.max(1e-6, binWeight[primaryBin]);

    let secondaryHue = (primaryHue + 28) % 360;
    let secondaryBest = 0;
    for (let b = 0; b < BIN_COUNT; b += 1) {
      if (b === primaryBin || binWeight[b] < primaryMax * 0.24) continue;
      const candidateHue = ((Math.atan2(binSin[b], binCos[b]) * 180) / Math.PI + 360) % 360;
      const hueDist = Math.abs(((candidateHue - primaryHue + 540) % 360) - 180);
      if (hueDist >= 32 && binWeight[b] > secondaryBest) {
        secondaryBest = binWeight[b];
        secondaryHue = candidateHue;
      }
    }

    const accentRgb = oklchToSafeRgb(0.67, clamp(avgChroma * 1.32, 0.138, 0.178), primaryHue);
    const glowPrimary = oklchToSafeRgb(0.58 - brightFactor * 0.16, clamp(avgChroma * 1.35, 0.125, 0.185), primaryHue);
    const glowSecondary = oklchToSafeRgb(0.49 - brightFactor * 0.14, clamp(avgChroma * 1.15, 0.095, 0.155), secondaryHue);
    const surfaceTint = oklchToSafeRgb(0.205 - brightFactor * 0.025, clamp(avgChroma * 0.42, 0.024, 0.048), primaryHue);

    return {
      ...base,
      accentHex: themeRgbToHex(accentRgb),
      primaryGlowRgb: formatRgbTriplet(glowPrimary),
      secondaryGlowRgb: formatRgbTriplet(glowSecondary),
      surfaceTintRgb: formatRgbTriplet(surfaceTint),
    };
  } catch {
    return null;
  }
}

function buildSameOriginSampleUrl(coverUrl: string): string {
  if (!coverUrl) return '';
  if (coverUrl.startsWith('data:') || coverUrl.startsWith('blob:')) return coverUrl;
  if (coverUrl.startsWith('/api/meting')) {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
      const parsed = new URL(coverUrl, origin);
      if (parsed.searchParams.get('type') === 'pic') {
        parsed.searchParams.set('size', '96');
        return `${parsed.pathname}?${parsed.searchParams.toString()}`;
      }
    } catch {
      return coverUrl;
    }
    return coverUrl;
  }
  if (coverUrl.startsWith('/api/media-proxy')) {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
      const parsed = new URL(coverUrl, origin);
      parsed.searchParams.set('size', '64');
      return `${parsed.pathname}?${parsed.searchParams.toString()}`;
    } catch {
      return coverUrl;
    }
  }
  if (coverUrl.startsWith('/')) return coverUrl;
  if (/^https?:\/\//i.test(coverUrl)) {
    return `/api/media-proxy?url=${encodeURIComponent(coverUrl)}&size=64`;
  }
  return '';
}

export function peekCachedCoverBackdropTuning(coverUrl: string | null | undefined): CoverBackdropTuning | null {
  if (!coverUrl) return null;
  return paletteCache.get(coverUrl) ?? null;
}

export function peekCoverBackdropTuning(coverUrl: string | null | undefined): CoverBackdropTuning {
  return peekCachedCoverBackdropTuning(coverUrl) ?? FALLBACK_TUNING;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.decoding = 'async';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('cover sample failed'));
    el.src = src;
  });
}

async function sampleDirectCorsCover(coverUrl: string): Promise<CoverBackdropTuning | null> {
  if (!/^https?:\/\//i.test(coverUrl) || typeof fetch !== 'function' || typeof URL === 'undefined') {
    return null;
  }
  if (typeof window !== 'undefined' && window.location.protocol === 'https:' && /^http:\/\//i.test(coverUrl)) {
    return null;
  }
  let objectUrl = '';
  try {
    const res = await fetch(coverUrl, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (contentType && !contentType.toLowerCase().startsWith('image/')) return null;
    const blob = await res.blob();
    if (!blob.size) return null;
    objectUrl = URL.createObjectURL(blob);
    const img = await loadImageElement(objectUrl);
    return extractCoverBackdropTuning(img);
  } catch {
    return null;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export async function sampleCoverBackdropTuning(coverUrl: string): Promise<CoverBackdropTuning> {
  if (!coverUrl || typeof document === 'undefined') return FALLBACK_TUNING;
  const hit = paletteCache.get(coverUrl);
  if (hit) return hit;

  const inflight = paletteInflight.get(coverUrl);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      let extracted: CoverBackdropTuning | null = null;
      const rawSampleUrl = buildSameOriginSampleUrl(coverUrl);
      if (rawSampleUrl) {
        try {
          const sampleUrl = (await resolveSignedApiUrl(rawSampleUrl).catch(() => rawSampleUrl)) || rawSampleUrl;
          const img = await loadImageElement(sampleUrl);
          extracted = extractCoverBackdropTuning(img);
        } catch {
          extracted = null;
        }
      }
      // 同源代理采样失败（如限流或本地代理拦截）时，降级尝试匿名 CORS 直连采样，避免纯白封面退化为固定亮度参数
      if (!extracted && /^https?:\/\//i.test(coverUrl)) {
        extracted = await sampleDirectCorsCover(coverUrl);
      }
      if (!extracted) return FALLBACK_TUNING;
      paletteCache.set(coverUrl, extracted);
      while (paletteCache.size > PALETTE_CACHE_MAX) {
        const oldest = paletteCache.keys().next().value;
        if (!oldest) break;
        paletteCache.delete(oldest);
      }
      return extracted;
    } catch {
      return FALLBACK_TUNING;
    } finally {
      paletteInflight.delete(coverUrl);
    }
  })();

  paletteInflight.set(coverUrl, task);
  return task;
}

export function applyRoomAmbientPaletteCssVars(tuning: CoverBackdropTuning | null): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (!tuning) {
    root.style.removeProperty('--room-glow-primary-rgb');
    root.style.removeProperty('--room-glow-secondary-rgb');
    root.style.removeProperty('--room-surface-tint-rgb');
    return;
  }
  root.style.setProperty('--room-glow-primary-rgb', tuning.primaryGlowRgb);
  root.style.setProperty('--room-glow-secondary-rgb', tuning.secondaryGlowRgb);
  root.style.setProperty('--room-surface-tint-rgb', tuning.surfaceTintRgb);
}

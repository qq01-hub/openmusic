/**
 * 封面纯白边（左右竖条 / 上下横条）自动检测与无失真裁切工具。
 *
 * 部分音乐平台原图自带硬编码白边（如《愿与愁》2000×2000 左右各 45px 纯白竖条），
 * 在暗色界面缩略图与黑胶盘上会形成突兀白边。
 *
 * 防误判原则：
 * 1. 仅匹配「对边纯白且另两对边非白」（左+右竖条 或 上+下横条），绝不误裁四边全白极简封面或白框拍立得封面。
 * 2. 必须存在清晰的亮度台阶（白边紧邻的内侧画面明显非白），排除柔和白雾/雪景渐变封面。
 * 3. 单边裁切上限 17%，且输出统一 1:1 居中方形 inset，避免无 object-cover 容器产生拉伸。
 * 4. 仅在已验证支持 CORS 的封面源或同源代理上开启 anonymous 像素采样；结果按归一化 URL LRU 缓存，每张封面最多采样一次。
 */

const SAMPLE_SIZE = 96;
const MAX_SCAN_RATIO = 0.15;
const EDGE_MARGIN_PX = 2;
const WHITE_MIN_CHANNEL = 238;
const WHITE_MAX_SPREAD = 14;
const WHITE_MIN_ALPHA = 245;
const WHITE_LINE_RATIO = 0.94;
const INNER_STEP_MAX_LUMA = 216;
const INNER_STEP_MAX_WHITE_RATIO = 0.38;
const SAFETY_BLEED_PX = 1.25;
const MIN_TRIM_RATIO = 0.02;
const MAX_TRIM_RATIO = 0.17;
const TRIM_CACHE_LIMIT = 512;
const CROPPED_URL_CACHE_LIMIT = 32;
const TRIM_IDLE_BATCH_LIMIT = 2;
const TRIM_IDLE_BUDGET_MS = 4;

const CORS_SAFE_COVER_HOST_RE = /(?:^|\.)(?:music\.126\.net|kugou\.com|kgimg\.com)$/i;

export interface CoverBorderTrim {
  axis: 'pillarbox' | 'letterbox';
  /** 统一 1:1 居中裁切每边比例（0.02 ~ 0.17） */
  insetRatio: number;
  /** CSS object-view-box 值，如 inset(3.4%) */
  objectViewBox: string;
}

const trimCache = new Map<string, CoverBorderTrim | null>();
const croppedDataUrlCache = new Map<string, string>();
let sharedSampleCanvas: HTMLCanvasElement | null = null;
let sharedSampleCtx: CanvasRenderingContext2D | null = null;
let cachedSupportsObjectViewBox: boolean | null = null;

export function supportsObjectViewBox(): boolean {
  if (cachedSupportsObjectViewBox !== null) return cachedSupportsObjectViewBox;
  cachedSupportsObjectViewBox = typeof CSS !== 'undefined'
    && typeof CSS.supports === 'function'
    && CSS.supports('object-view-box', 'inset(1%)');
  return cachedSupportsObjectViewBox;
}

/**
 * 归一化封面缓存键：去除一次性签名参数（sig/ts/nonce），保证同一张封面跨组件复用缓存。
 */
export function normalizeCoverTrimCacheKey(url: string): string {
  if (!url) return '';
  if (url.startsWith('data:') || url.startsWith('blob:')) return '';
  // 无一次性签名参数的同源/CDN 地址直接返回，避免列表滚屏期间高频 new URL() 分配
  const hasSignParam = url.includes('sig=') || url.includes('ts=') || url.includes('nonce=');
  if (!hasSignParam) {
    if (url.startsWith('/')) {
      const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
      return `${base}${url}`;
    }
    if (/^https?:\/\//i.test(url)) return url;
  }
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const parsed = new URL(url, base);
    parsed.searchParams.delete('sig');
    parsed.searchParams.delete('ts');
    parsed.searchParams.delete('nonce');
    return `${parsed.origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

const corsSafeUrlCache = new Map<string, boolean>();

/**
 * 判断封面 URL 是否可安全使用 crossOrigin="anonymous" 以便进行像素边缘检测。
 * 严格限定同源路径及已实测返回 Access-Control-Allow-Origin: * 的 CDN，避免破坏无 CORS 头源（如 QQ 音乐）的直链加载。
 */
export function canUseAnonymousCorsForCover(url: string): boolean {
  if (!url || url.startsWith('data:') || url.startsWith('blob:')) return false;
  if (url.startsWith('/')) return true;
  const cached = corsSafeUrlCache.get(url);
  if (cached !== undefined) return cached;
  let safe = false;
  try {
    const parsed = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
      safe = true;
    } else {
      safe = CORS_SAFE_COVER_HOST_RE.test(parsed.hostname);
    }
  } catch {
    safe = false;
  }
  if (corsSafeUrlCache.size >= 512) {
    const oldest = corsSafeUrlCache.keys().next().value;
    if (oldest !== undefined) corsSafeUrlCache.delete(oldest);
  }
  corsSafeUrlCache.set(url, safe);
  return safe;
}

function isNearWhitePixel(r: number, g: number, b: number, a: number): boolean {
  if (a < WHITE_MIN_ALPHA) return false;
  if (r < WHITE_MIN_CHANNEL || g < WHITE_MIN_CHANNEL || b < WHITE_MIN_CHANNEL) return false;
  const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
  const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
  return maxC - minC <= WHITE_MAX_SPREAD;
}

function sampleColumnStats(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
): { whiteRatio: number; meanLuma: number } {
  const yStart = Math.min(EDGE_MARGIN_PX, Math.floor(height / 6));
  const yEnd = Math.max(yStart + 1, height - yStart);
  let whiteCount = 0;
  let lumaSum = 0;
  const total = yEnd - yStart;
  for (let y = yStart; y < yEnd; y += 1) {
    const idx = (y * width + x) * 4;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const a = rgba[idx + 3];
    if (isNearWhitePixel(r, g, b, a)) whiteCount += 1;
    lumaSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  return {
    whiteRatio: whiteCount / total,
    meanLuma: lumaSum / total,
  };
}

function sampleRowStats(
  rgba: Uint8ClampedArray,
  width: number,
  y: number,
): { whiteRatio: number; meanLuma: number } {
  const xStart = Math.min(EDGE_MARGIN_PX, Math.floor(width / 6));
  const xEnd = Math.max(xStart + 1, width - xStart);
  let whiteCount = 0;
  let lumaSum = 0;
  const total = xEnd - xStart;
  const rowBase = y * width;
  for (let x = xStart; x < xEnd; x += 1) {
    const idx = (rowBase + x) * 4;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const a = rgba[idx + 3];
    if (isNearWhitePixel(r, g, b, a)) whiteCount += 1;
    lumaSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  return {
    whiteRatio: whiteCount / total,
    meanLuma: lumaSum / total,
  };
}

function hasSharpInnerTransition(statsA: { whiteRatio: number; meanLuma: number }, statsB: { whiteRatio: number; meanLuma: number }): boolean {
  const avgLuma = (statsA.meanLuma + statsB.meanLuma) * 0.5;
  const avgWhite = (statsA.whiteRatio + statsB.whiteRatio) * 0.5;
  return avgLuma <= INNER_STEP_MAX_LUMA && avgWhite <= INNER_STEP_MAX_WHITE_RATIO;
}

function buildTrimResult(axis: 'pillarbox' | 'letterbox', barPx: number, dimension: number): CoverBorderTrim {
  const rawRatio = (barPx + SAFETY_BLEED_PX) / dimension;
  const insetRatio = Math.min(MAX_TRIM_RATIO, Math.max(MIN_TRIM_RATIO, rawRatio));
  const pct = Number((insetRatio * 100).toFixed(2));
  return {
    axis,
    insetRatio,
    objectViewBox: `inset(${pct}%)`,
  };
}

/**
 * 纯函数：对采样 RGBA 缓冲检测是否存在硬编码纯白竖条（左+右）或纯白横条（上+下）。
 * 普通封面在检查首列/首行时即 O(height) 快速短路返回 null。
 */
export function detectWhiteCoverBorders(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): CoverBorderTrim | null {
  if (width < 24 || height < 24 || rgba.length < width * height * 4) return null;

  const maxScanX = Math.max(2, Math.floor(width * MAX_SCAN_RATIO));
  const maxScanY = Math.max(2, Math.floor(height * MAX_SCAN_RATIO));

  // 快速短路：先看四条最外边线是否接近纯白
  const leftOuterWhite = sampleColumnStats(rgba, width, height, 0).whiteRatio >= WHITE_LINE_RATIO;
  const rightOuterWhite = sampleColumnStats(rgba, width, height, width - 1).whiteRatio >= WHITE_LINE_RATIO;
  const topOuterWhite = sampleRowStats(rgba, width, 0).whiteRatio >= WHITE_LINE_RATIO;
  const bottomOuterWhite = sampleRowStats(rgba, width, height - 1).whiteRatio >= WHITE_LINE_RATIO;

  // 左右纯白竖条（pillarbox），且上下边不能同样纯白（排除全白极简/拍立得白框封面）
  if (leftOuterWhite && rightOuterWhite && !topOuterWhite && !bottomOuterWhite) {
    let leftPx = 1;
    while (leftPx < maxScanX && sampleColumnStats(rgba, width, height, leftPx).whiteRatio >= WHITE_LINE_RATIO) {
      leftPx += 1;
    }
    let rightPx = 1;
    while (rightPx < maxScanX && sampleColumnStats(rgba, width, height, width - 1 - rightPx).whiteRatio >= WHITE_LINE_RATIO) {
      rightPx += 1;
    }
    const maxSide = Math.max(leftPx, rightPx);
    const symmetryTol = Math.max(2, Math.ceil(maxSide * 0.45));
    if (
      leftPx < maxScanX
      && rightPx < maxScanX
      && Math.abs(leftPx - rightPx) <= symmetryTol
      && leftPx + 2 < width - rightPx - 2
    ) {
      const leftInnerOk = hasSharpInnerTransition(
        sampleColumnStats(rgba, width, height, leftPx + 1),
        sampleColumnStats(rgba, width, height, leftPx + 2),
      );
      const rightInnerOk = hasSharpInnerTransition(
        sampleColumnStats(rgba, width, height, width - 2 - rightPx),
        sampleColumnStats(rgba, width, height, width - 3 - rightPx),
      );
      if (leftInnerOk && rightInnerOk) {
        return buildTrimResult('pillarbox', maxSide, width);
      }
    }
  }

  // 上下纯白横条（letterbox），且左右边不能同样纯白
  if (topOuterWhite && bottomOuterWhite && !leftOuterWhite && !rightOuterWhite) {
    let topPx = 1;
    while (topPx < maxScanY && sampleRowStats(rgba, width, topPx).whiteRatio >= WHITE_LINE_RATIO) {
      topPx += 1;
    }
    let bottomPx = 1;
    while (bottomPx < maxScanY && sampleRowStats(rgba, width, height - 1 - bottomPx).whiteRatio >= WHITE_LINE_RATIO) {
      bottomPx += 1;
    }
    const maxSide = Math.max(topPx, bottomPx);
    const symmetryTol = Math.max(2, Math.ceil(maxSide * 0.45));
    if (
      topPx < maxScanY
      && bottomPx < maxScanY
      && Math.abs(topPx - bottomPx) <= symmetryTol
      && topPx + 2 < height - bottomPx - 2
    ) {
      const topInnerOk = hasSharpInnerTransition(
        sampleRowStats(rgba, width, topPx + 1),
        sampleRowStats(rgba, width, topPx + 2),
      );
      const bottomInnerOk = hasSharpInnerTransition(
        sampleRowStats(rgba, width, height - 2 - bottomPx),
        sampleRowStats(rgba, width, height - 3 - bottomPx),
      );
      if (topInnerOk && bottomInnerOk) {
        return buildTrimResult('letterbox', maxSide, height);
      }
    }
  }

  return null;
}

function setLru<K, V>(map: Map<K, V>, key: K, value: V, limit: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

export function getCachedCoverBorderTrim(url: string): CoverBorderTrim | null | undefined {
  const key = normalizeCoverTrimCacheKey(url);
  if (!key) return null;
  if (!trimCache.has(key)) return undefined;
  const val = trimCache.get(key) ?? null;
  // LRU touch
  trimCache.delete(key);
  trimCache.set(key, val);
  return val;
}

function getSampleContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedSampleCanvas) {
    sharedSampleCanvas = document.createElement('canvas');
    sharedSampleCanvas.width = SAMPLE_SIZE;
    sharedSampleCanvas.height = SAMPLE_SIZE;
    sharedSampleCtx = sharedSampleCanvas.getContext('2d', { willReadFrequently: true });
  }
  return sharedSampleCtx;
}

/**
 * 在已解码图片上执行一次 96×96 离屏白边采样并缓存；遇到跨域污染时静默返回 null。
 */
export function inspectCoverBorderTrim(img: HTMLImageElement, sourceUrl: string): CoverBorderTrim | null {
  const key = normalizeCoverTrimCacheKey(sourceUrl);
  if (!key) return null;
  if (trimCache.has(key)) {
    return trimCache.get(key) ?? null;
  }
  if (!img.complete || img.naturalWidth < 24 || img.naturalHeight < 24) {
    return null;
  }
  const ctx = getSampleContext();
  if (!ctx) return null;

  try {
    ctx.clearRect(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    ctx.drawImage(img, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const { data } = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const result = detectWhiteCoverBorders(data, SAMPLE_SIZE, SAMPLE_SIZE);
    setLru(trimCache, key, result, TRIM_CACHE_LIMIT);
    return result;
  } catch {
    // 跨域画布受污染时静默跳过，不污染错误路径
    setLru(trimCache, key, null, TRIM_CACHE_LIMIT);
    return null;
  }
}

interface PendingCoverTrimTask {
  sourceUrl: string;
  onDetected: (trim: CoverBorderTrim | null) => void;
}

const pendingTrimQueue = new Map<HTMLImageElement, PendingCoverTrimTask>();
let listScrollBusyUntil = 0;
let pendingDrainTimer: number | null = null;
let pendingDrainIdleId: number | null = null;
const pausedAmbientAnims = new Set<Animation>();
let resumeAmbientAnimsTimer: number | null = null;

function pauseAmbientRoomAnimationsForScroll(durationMs: number): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (pausedAmbientAnims.size === 0) {
    const nodes = document.querySelectorAll<HTMLElement>('.om-eq-bar, .om-header-playing-pulse');
    for (const node of nodes) {
      if (typeof node.getAnimations !== 'function') continue;
      for (const anim of node.getAnimations()) {
        if (anim.playState === 'running') {
          anim.pause();
          pausedAmbientAnims.add(anim);
        }
      }
    }
  }
  if (resumeAmbientAnimsTimer !== null) {
    window.clearTimeout(resumeAmbientAnimsTimer);
  }
  resumeAmbientAnimsTimer = window.setTimeout(() => {
    resumeAmbientAnimsTimer = null;
    for (const anim of pausedAmbientAnims) {
      try {
        if (anim.playState === 'paused') anim.play();
      } catch {
        // ignore detached animations
      }
    }
    pausedAmbientAnims.clear();
  }, Math.max(120, durationMs));
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * 标记列表正在滚动：短时间内暂缓非命中缓存的封面离屏像素采样与入场淡入动画，
 * 并通过 Web Animations API 零回流暂停少量常驻律动微动画，避免主线程每帧 Style Recalc 拖垮滚屏帧率。
 */
export function markListScrollActive(durationMs = 180): void {
  listScrollBusyUntil = Math.max(listScrollBusyUntil, nowMs() + durationMs);
  pauseAmbientRoomAnimationsForScroll(durationMs);
}

export function isListScrollActive(now = nowMs()): boolean {
  return now < listScrollBusyUntil;
}

function scheduleDrainNext(delayMs = 0): void {
  if (pendingDrainTimer !== null || pendingDrainIdleId !== null || pendingTrimQueue.size === 0) {
    return;
  }
  if (typeof window === 'undefined') return;
  if (delayMs > 0) {
    pendingDrainTimer = window.setTimeout(() => {
      pendingDrainTimer = null;
      drainPendingTrimQueue();
    }, delayMs);
    return;
  }
  const ric = (window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  }).requestIdleCallback;
  if (typeof ric === 'function') {
    pendingDrainIdleId = ric(() => {
      pendingDrainIdleId = null;
      drainPendingTrimQueue();
    }, { timeout: 120 });
    return;
  }
  pendingDrainTimer = window.setTimeout(() => {
    pendingDrainTimer = null;
    drainPendingTrimQueue();
  }, 16);
}

function drainPendingTrimQueue(): void {
  if (pendingTrimQueue.size === 0) return;
  const start = nowMs();
  if (isListScrollActive(start)) {
    scheduleDrainNext(Math.max(32, Math.ceil(listScrollBusyUntil - start) + 12));
    return;
  }

  let processed = 0;
  for (const [img, task] of pendingTrimQueue) {
    pendingTrimQueue.delete(img);
    if (!img.isConnected || !img.complete || img.naturalWidth < 24 || img.naturalHeight < 24) {
      continue;
    }
    const existing = getCachedCoverBorderTrim(task.sourceUrl);
    if (existing !== undefined) {
      task.onDetected(existing);
      continue;
    }
    const detected = inspectCoverBorderTrim(img, task.sourceUrl);
    task.onDetected(detected);
    processed += 1;
    if (processed >= TRIM_IDLE_BATCH_LIMIT || nowMs() - start >= TRIM_IDLE_BUDGET_MS) {
      break;
    }
  }

  if (pendingTrimQueue.size > 0) {
    scheduleDrainNext();
  }
}

/**
 * 调度封面白边检测：命中缓存立即同步回调；未命中时排入低优先级空闲微批次，
 * 滚动期间自动让步，停滚后迅速补齐裁切，兼顾首屏/滚屏丝滑度与《愿与愁》类白边去除。
 */
export function scheduleCoverBorderTrim(
  img: HTMLImageElement,
  sourceUrl: string,
  onDetected: (trim: CoverBorderTrim | null) => void,
): void {
  const existing = getCachedCoverBorderTrim(sourceUrl);
  if (existing !== undefined) {
    onDetected(existing);
    return;
  }
  pendingTrimQueue.set(img, { sourceUrl, onDetected });
  const now = nowMs();
  if (isListScrollActive(now)) {
    scheduleDrainNext(Math.max(32, Math.ceil(listScrollBusyUntil - now) + 12));
  } else {
    scheduleDrainNext();
  }
}

export function cancelScheduledCoverBorderTrim(img: HTMLImageElement | null | undefined): void {
  if (!img) return;
  pendingTrimQueue.delete(img);
}

/**
 * 兜底方案：在不支持 CSS object-view-box 的浏览器（如 Safari/Firefox）上，
 * 仅对确实检测到白边的少数封面生成一次居中裁切 JPEG Data URL 并做小容量 LRU 缓存。
 */
export function buildCroppedCoverDataUrl(
  img: HTMLImageElement,
  sourceUrl: string,
  trim: CoverBorderTrim,
  targetPixelSize = 192,
): string | null {
  const baseKey = normalizeCoverTrimCacheKey(sourceUrl);
  if (!baseKey) return null;
  const outSize = Math.min(
    Math.max(128, Math.min(512, targetPixelSize * 2)),
    Math.min(img.naturalWidth, img.naturalHeight),
  );
  if (outSize < 32) return null;
  const cacheKey = `${baseKey}|${trim.objectViewBox}|${outSize}`;
  const cached = croppedDataUrlCache.get(cacheKey);
  if (cached) return cached;

  if (typeof document === 'undefined') return null;
  try {
    const sx = Math.round(img.naturalWidth * trim.insetRatio);
    const sy = Math.round(img.naturalHeight * trim.insetRatio);
    const sw = Math.max(1, img.naturalWidth - sx * 2);
    const sh = Math.max(1, img.naturalHeight - sy * 2);
    const canvas = document.createElement('canvas');
    canvas.width = outSize;
    canvas.height = outSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outSize, outSize);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    setLru(croppedDataUrlCache, cacheKey, dataUrl, CROPPED_URL_CACHE_LIMIT);
    return dataUrl;
  } catch {
    return null;
  }
}

let cachedCanPlayVp9: boolean | null = null;
let runtimeWebmAlphaSupport: boolean | null = null;

/**
 * 判断当前 UA 是否属于不支持 WebM VP9 Alpha 透明通道的 WebKit 浏览器
 * （iOS / iPadOS 全系浏览器与 macOS Safari 均会将 VP9 透明背景渲染为不透明纯黑）。
 */
export function isWebKitWithoutWebmAlpha(
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints = typeof navigator !== 'undefined' ? (navigator.maxTouchPoints || 0) : 0,
): boolean {
  const ua = String(userAgent || '');
  if (!ua) return false;
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && maxTouchPoints > 1) return true;
  return /Safari/i.test(ua)
    && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS|Android/i.test(ua);
}

function canPlayVp9Webm(): boolean {
  if (cachedCanPlayVp9 !== null) return cachedCanPlayVp9;
  if (typeof document === 'undefined') return true;
  try {
    const video = document.createElement('video');
    cachedCanPlayVp9 = Boolean(video.canPlayType?.('video/webm; codecs="vp9"'));
  } catch {
    cachedCanPlayVp9 = false;
  }
  return cachedCanPlayVp9;
}

export function supportsTransparentWebmVideo(): boolean {
  if (runtimeWebmAlphaSupport !== null) return runtimeWebmAlphaSupport;
  if (isWebKitWithoutWebmAlpha()) return false;
  return canPlayVp9Webm();
}

export function isRuntimeWebmAlphaResolved(): boolean {
  return runtimeWebmAlphaSupport !== null;
}

export function markTransparentWebmSupported(): void {
  runtimeWebmAlphaSupport = true;
}

export function markTransparentWebmUnsupported(): void {
  runtimeWebmAlphaSupport = false;
}

/** 仅供单元测试重置模块缓存 */
export function resetTransparentWebmSupportForTests(): void {
  cachedCanPlayVp9 = null;
  runtimeWebmAlphaSupport = null;
}

/**
 * 判断采样到的四个顶角 RGBA 像素是否表现为「丢失 Alpha 通道的纯黑底」。
 * 所有 106 个桌宠 WebM 动画均为 640×360 居中构图，四角正常情况下应全透明（a=0）；
 * 若浏览器解码 VP9 时丢弃透明通道，四角会变成不透明近纯黑（a>=250 且 rgb<=12）。
 */
export function areCornerPixelsOpaqueBlack(pixels: Uint8ClampedArray): boolean {
  if (pixels.length < 16) return false;
  for (let offset = 0; offset < 16; offset += 4) {
    const r = pixels[offset];
    const g = pixels[offset + 1];
    const b = pixels[offset + 2];
    const a = pixels[offset + 3];
    if (a < 250 || r > 12 || g > 12 || b > 12) {
      return false;
    }
  }
  return true;
}

/**
 * 运行时兜底探测：采样视频四个极角 1×1 像素，检测非 Safari 宿主（如部分 WebView）
 * 是否在硬解 VP9 时丢弃透明通道。返回 null 表示暂不可判定（未解码或读取异常）。
 */
export function probeVideoHasTransparentCorners(video: HTMLVideoElement): boolean | null {
  if (typeof document === 'undefined') return null;
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height || video.readyState < 2) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.clearRect(0, 0, 2, 2);
    // 分别采样原视频四个极角（左上、右上、左下、右下）的 1×1 像素，避免整帧缩略图把角色边缘混入角像素
    ctx.drawImage(video, 0, 0, 1, 1, 0, 0, 1, 1);
    ctx.drawImage(video, width - 1, 0, 1, 1, 1, 0, 1, 1);
    ctx.drawImage(video, 0, height - 1, 1, 1, 0, 1, 1, 1);
    ctx.drawImage(video, width - 1, height - 1, 1, 1, 1, 1, 1, 1);
    const { data } = ctx.getImageData(0, 0, 2, 2);
    return !areCornerPixelsOpaqueBlack(data);
  } catch {
    return null;
  }
}

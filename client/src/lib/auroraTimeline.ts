export const AURORA_DEFAULT_MAX_DELTA_MS = 50;
export const AURORA_DEFAULT_MAX_PIXELS = 180_000;

export interface AuroraTimelineStep {
  elapsedMs: number;
  frameTs: number;
}

/**
 * 连续累加极光动画时间：
 * - 暂停后恢复（prevFrameTs === null）时增量为 0，避免墙钟跳变造成极光画面瞬移/闪烁；
 * - 正常帧增量限幅至 maxDeltaMs，防止偶发掉帧或切回前台时相位突变。
 */
export function advanceAuroraElapsedMs(
  prevElapsedMs: number,
  prevFrameTs: number | null,
  nowTs: number,
  maxDeltaMs = AURORA_DEFAULT_MAX_DELTA_MS,
): AuroraTimelineStep {
  const safePrevElapsed = Number.isFinite(prevElapsedMs) && prevElapsedMs >= 0 ? prevElapsedMs : 0;
  const safeNowTs = Number.isFinite(nowTs) ? nowTs : 0;
  if (prevFrameTs === null || !Number.isFinite(prevFrameTs)) {
    return {
      elapsedMs: safePrevElapsed,
      frameTs: safeNowTs,
    };
  }
  const safeMaxDelta = Number.isFinite(maxDeltaMs) && maxDeltaMs > 0 ? maxDeltaMs : AURORA_DEFAULT_MAX_DELTA_MS;
  const rawDelta = safeNowTs - prevFrameTs;
  const clampedDelta = rawDelta <= 0 ? 0 : Math.min(safeMaxDelta, rawDelta);
  return {
    elapsedMs: safePrevElapsed + clampedDelta,
    frameTs: safeNowTs,
  };
}

/** 与原始 `timestamp * 0.01 * speed * 0.1` 等价的着色器时间 uniform */
export function computeAuroraTimeUniform(elapsedMs: number, speed: number): number {
  const safeElapsed = Number.isFinite(elapsedMs) && elapsedMs >= 0 ? elapsedMs : 0;
  const safeSpeed = Number.isFinite(speed) && speed >= 0 ? speed : 0;
  return safeElapsed * 0.001 * safeSpeed;
}

/**
 * 极光是低频柔和渐变，按像素上限缩放 DPR 再由 GPU 双线性放大，
 * 视觉肉眼无损，同时显著降低片元着色器与纹理上传开销。
 */
export function computeAuroraRenderDpr(
  cssWidth: number,
  cssHeight: number,
  maxPixels = AURORA_DEFAULT_MAX_PIXELS,
): number {
  const area = Math.max(1, cssWidth * cssHeight);
  const budget = Math.max(1, maxPixels);
  return Math.min(1, Math.sqrt(budget / area));
}

/**
 * 与极光片元着色器中垂直柔化遮罩一致的分段线性衰减函数：
 * topRatio = 0（顶部）→ 1.0，0.34 → 0.82，0.64 → 0.34，0.94+ → 0.0。
 */
export function sampleAuroraVerticalFade(topRatio: number): number {
  if (!Number.isFinite(topRatio) || topRatio <= 0) return 1;
  if (topRatio >= 0.94) return 0;
  if (topRatio <= 0.34) {
    return 1 + (0.82 - 1) * (topRatio / 0.34);
  }
  if (topRatio <= 0.64) {
    return 0.82 + (0.34 - 0.82) * ((topRatio - 0.34) / 0.3);
  }
  return 0.34 * (1 - (topRatio - 0.64) / 0.3);
}

/**
 * Google Antigravity（AGY holiday-frost & holiday-snow-overlay）1:1 复刻下雪与冰霜引擎。
 *
 * 与 AGY 原版源码结构保持一致：
 * 1. 局部飘雪与顶沿积雪（holiday-snow-overlay）：
 *    - 紧贴容器正上方，画布左右各外扩 16px，雪点在容器正上方柔滑飘落，精确落到 1px 精度波浪积雪线上并按高斯核缓慢增厚
 *    - 越过顶沿两侧边缘的少量雪点在 18px 内柔和淡出，绝不扩散到屏幕两侧大空白区或底部大厅
 *    - 支持输入时的轻盈吹雪粒子（puff），带重力抛散与自然回落
 * 2. 边角冰霜纹理（holiday-frost-overlay）：
 *    - 容器内壁右上角主冰霜 + 左下角副冰霜（0.36x），由冰雾径向渐变、8 档微粒霜粉、递归冰晶蕨枝与径向高光边线构成
 *    - 首次出现时平滑生长至完整结晶态（grow: 0 -> 1），完成后停止重绘零开销
 */

export type AgySnowVariant = 'console' | 'header';

export interface AgySnowPalette {
  flakeRgb: string;
  flakeAlphaScale: number;
  puffRgb: string;
  puffAlphaScale: number;
  driftTopRgba: string;
  driftBottomRgba: string;
  driftStrokeRgba?: string;
}

export interface AgyFrostPalette {
  hazeRgb: string;
  hazeAlpha0: number;
  hazeAlpha1: number;
  speckRgb: string;
  speckAlphaScale: number;
  fernRgb: string;
  fernAlphaScale: number;
  rimRgb: string;
  rimAlpha: number;
}

/** AGY 原版深色主题飘雪配色（gEd） */
export const AGY_DARK_SNOW_PALETTE: AgySnowPalette = {
  flakeRgb: '255,255,255',
  flakeAlphaScale: 1,
  puffRgb: '255,255,255',
  puffAlphaScale: 0.85,
  driftTopRgba: 'rgba(255,255,255,0.98)',
  driftBottomRgba: 'rgba(206,224,246,0.95)',
};

/** AGY 原版深色主题边角冰霜配色（NDd） */
export const AGY_DARK_FROST_PALETTE: AgyFrostPalette = {
  hazeRgb: '196,224,255',
  hazeAlpha0: 0.13,
  hazeAlpha1: 0.05,
  speckRgb: '230,242,255',
  speckAlphaScale: 1,
  fernRgb: '226,240,255',
  fernAlphaScale: 1,
  rimRgb: '235,246,255',
  rimAlpha: 0.42,
};

export interface AgySnowFlake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  vyOffset: number;
  r: number;
  a: number;
  sw: number;
  ph: number;
}

export interface AgySnowPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  r: number;
}

export interface AgySnowLayout {
  hostWidth: number;
  borderRadius: number;
  overhangX: number;
  canvasWidth: number;
  fallHeight: number;
  belowHeight: number;
  canvasHeight: number;
  offsetLeft: number;
  offsetTop: number;
  surface: {
    x: number;
    y: number;
    w: number;
  };
  topFade: number;
  edgeInset: number;
  taperSpan: number;
  maxHeight: number;
}

export interface AgySnowSimulation {
  readonly variant: AgySnowVariant;
  readonly layout: AgySnowLayout;
  readonly flakes: AgySnowFlake[];
  readonly puffs: AgySnowPuff[];
  readonly heights: Float32Array;
  readonly arcDrops: Float32Array;
  resize: (
    hostWidth: number,
    borderRadius: number,
    options?: { fallHeight?: number; flakeCount?: number },
  ) => void;
  puff: (count: number, retainRatio: number) => void;
  disturbAt: (
    canvasX: number,
    canvasY: number,
    moveDx: number,
    moveDy: number,
    options?: { allowRidgePuff?: boolean; intensity?: number },
  ) => boolean;
  hasActivePuffs: () => boolean;
  hasActiveMotion: () => boolean;
  stepAndDraw: (
    ctx: CanvasRenderingContext2D,
    elapsedSec: number,
    dtSec: number,
    palette?: AgySnowPalette,
    speedScale?: number,
  ) => void;
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

/** 与 AGY 相同的 Mulberry32 确定性伪随机数生成器（PDd / iEd） */
export function createSeededRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 计算容器正上方飘雪画布与积雪基线的几何参数：
 * - 控制台（console）1:1 采用 AGY 96px 上方飘雪区 + 28px 边缘淡出区 + 左右各 16px 外扩
 * - 顶部栏（header）贴合顶部实际留白（约 24px）且缩短 topFade 保证顶部飘雪清晰可见
 */
export function computeAgySnowLayout(
  hostWidth: number,
  borderRadius: number,
  variant: AgySnowVariant,
  fallHeightOverride?: number,
): AgySnowLayout {
  const safeW = Math.max(40, Math.round(hostWidth));
  const safeR = clamp(Math.round(borderRadius), 0, Math.min(44, Math.floor(safeW * 0.42)));
  const overhangX = 16;
  const fallHeight = variant === 'console'
    ? Math.max(48, Math.round(fallHeightOverride ?? 96))
    : Math.max(24, Math.min(48, Math.round(fallHeightOverride ?? 24)));
  const belowHeight = 28;
  const canvasWidth = safeW + overhangX * 2;
  const canvasHeight = fallHeight + belowHeight;
  const edgeInset = safeR > 0
    ? clamp(Math.round(safeR * 0.62), 10, Math.max(10, Math.floor(safeW * 0.18)))
    : 8;
  const taperSpan = 22;
  const topFade = variant === 'console'
    ? 22
    : Math.min(22, Math.max(6, Math.round(fallHeight * 0.28)));
  const maxHeight = variant === 'console' ? 5.5 : 4.4;

  return {
    hostWidth: safeW,
    borderRadius: safeR,
    overhangX,
    canvasWidth,
    fallHeight,
    belowHeight,
    canvasHeight,
    offsetLeft: -overhangX,
    offsetTop: -fallHeight,
    surface: {
      x: overhangX,
      y: fallHeight,
      w: safeW,
    },
    topFade,
    edgeInset,
    taperSpan,
    maxHeight,
  };
}

/**
 * 计算单像素精度雪点可见度（修复左右边界淡出逻辑，严格遵循 AGY 顶部与底边淡出公式）
 */
export function computeFlakeAlpha(
  flake: Pick<AgySnowFlake, 'a' | 'y'>,
  layout: Pick<AgySnowLayout, 'topFade' | 'surface'>,
  flakeAlphaScale = 1,
): number {
  const topFactor = clamp01(flake.y / Math.max(1, layout.topFade));
  const bottomFactor = flake.y > layout.surface.y + 4
    ? clamp01(1 - (flake.y - (layout.surface.y + 4)) / 18)
    : 1;
  return clamp01(flake.a * flakeAlphaScale * topFactor * bottomFactor);
}

/**
 * 创建 AGY 原版 1:1 飘雪 + 积雪 + 吹雪仿真器（对应 AGY `jEd`）
 */
export function createAgySnowSimulation(
  variant: AgySnowVariant,
  seed = variant === 'console' ? 5 : 19,
): AgySnowSimulation {
  const rand = createSeededRandom(seed);
  const flakes: AgySnowFlake[] = [];
  const puffs: AgySnowPuff[] = [];

  let layout = computeAgySnowLayout(0, 0, variant);
  let heights = new Float32Array(0);
  let baseHeights = new Float32Array(0);
  let arcDrops = new Float32Array(0);
  let ridgeDirty = true;
  let cachedPath: Path2D | null = null;
  let cachedGradient: CanvasGradient | null = null;
  let gradientCtx: CanvasRenderingContext2D | null = null;
  let gradientPalette: AgySnowPalette | null = null;
  let gradientY = -1;

  const MAX_PUFFS = 56;

  const resetFlake = (flake: AgySnowFlake, fromTop: boolean): AgySnowFlake => {
    flake.x = rand() * layout.canvasWidth;
    flake.y = fromTop ? -4 : rand() * Math.max(1, layout.surface.y);
    flake.vx = 0;
    flake.vy = variant === 'header' ? 10 + rand() * 12 : 13 + rand() * 16;
    flake.vyOffset = 0;
    flake.r = 0.6 + rand();
    flake.a = 0.35 + rand() * 0.5;
    flake.sw = 0.6 + rand() * 1.2;
    flake.ph = rand() * Math.PI * 2;
    return flake;
  };

  const defaultFlakeCount = (hostWidth: number) => (
    variant === 'console'
      ? 34
      : clamp(Math.round(hostWidth / 24), 22, 52)
  );

  const resize = (
    hostWidth: number,
    borderRadius: number,
    options?: { fallHeight?: number; flakeCount?: number },
  ) => {
    const prevHeights = heights;
    const prevLen = prevHeights.length;
    const nextLayout = computeAgySnowLayout(hostWidth, borderRadius, variant, options?.fallHeight);
    layout = nextLayout;

    const z = Math.max(2, Math.round(layout.surface.w));
    const R = layout.borderRadius;
    const edgeInset = layout.edgeInset;
    const taperSpan = layout.taperSpan;
    const ridgeScale = variant === 'header' ? 0.85 : 1;

    if (z !== prevLen) {
      const nextHeights = new Float32Array(z);
      const nextBaseHeights = new Float32Array(z);
      const nextArcDrops = new Float32Array(z);
      for (let w = 0; w < z; w += 1) {
        const dist = Math.min(w, z - 1 - w);
        const taper = clamp01((dist - edgeInset) / taperSpan);
        const baseWave = Math.max(
          0.3,
          1.6
            + 1.1 * Math.sin(w * 0.045 + 1)
            + 0.7 * Math.sin(w * 0.13 + 4)
            + 0.4 * Math.sin(w * 0.31),
        ) * taper * ridgeScale;
        nextBaseHeights[w] = baseWave;

        if (prevLen > 32) {
          const srcIdx = clamp(Math.round((w / Math.max(1, z - 1)) * (prevLen - 1)), 0, prevLen - 1);
          nextHeights[w] = clamp(Math.max(baseWave, prevHeights[srcIdx]), 0, layout.maxHeight * taper);
        } else {
          nextHeights[w] = baseWave;
        }

        if (R <= 0 || dist >= R) {
          nextArcDrops[w] = 0;
        } else {
          const dx = R - dist;
          nextArcDrops[w] = R - Math.sqrt(Math.max(0, R * R - dx * dx));
        }
      }
      heights = nextHeights;
      baseHeights = nextBaseHeights;
      arcDrops = nextArcDrops;
    }

    ridgeDirty = true;
    cachedPath = null;

    const desiredCount = Math.max(8, Math.round(options?.flakeCount ?? defaultFlakeCount(layout.hostWidth)));
    while (flakes.length < desiredCount) {
      flakes.push(resetFlake({ x: 0, y: 0, vx: 0, vy: 0, vyOffset: 0, r: 0, a: 0, sw: 0, ph: 0 }, false));
    }
    if (flakes.length > desiredCount) {
      flakes.length = desiredCount;
    }
    for (let i = 0; i < flakes.length; i += 1) {
      const f = flakes[i];
      if (f.x < 0 || f.x > layout.canvasWidth) {
        f.x = rand() * layout.canvasWidth;
      }
      if (f.y > layout.canvasHeight) {
        f.y = rand() * Math.max(1, layout.surface.y);
      }
    }
  };

  const puff = (count: number, retainRatio: number) => {
    const z = heights.length;
    if (z <= layout.edgeInset * 2 + 8) return;
    const clampedRatio = clamp(retainRatio, 0, 1);
    for (let i = 0; i < z; i += 1) {
      heights[i] *= clampedRatio;
    }
    ridgeDirty = true;
    cachedPath = null;

    const spanStart = layout.edgeInset;
    const spanLen = Math.max(1, z - spanStart * 2);
    const spawnCount = Math.min(count, Math.max(0, MAX_PUFFS - puffs.length));
    for (let i = 0; i < spawnCount; i += 1) {
      const col = spanStart + Math.floor(rand() * spanLen);
      puffs.push({
        x: layout.surface.x + col,
        y: layout.surface.y + arcDrops[col] - 2,
        vx: (rand() - 0.5) * 46,
        vy: -(8 + rand() * 30),
        life: 0,
        max: 0.7 + rand() * 0.6,
        r: 0.7 + rand() * 0.9,
      });
    }
  };

  /**
   * 鼠标拂过飘雪区或触碰顶沿积雪时的 AGY 风格物理反馈：
   * - 附近雪点受微弱气流轻托飘起少许，随后按阻力自然回落
   * - 触碰顶沿积雪线时按 AGY 吹雪参数局部扬起细白雪尘并轻柔抹浅少许积雪
   */
  const disturbAt = (
    canvasX: number,
    canvasY: number,
    moveDx: number,
    moveDy: number,
    options?: { allowRidgePuff?: boolean; intensity?: number },
  ): boolean => {
    const z = heights.length;
    if (z <= layout.edgeInset * 2 + 8) return false;

    const scale = clamp(options?.intensity ?? 1, 0.35, 1.4);
    const clampedDx = clamp(moveDx, -36, 36);
    const clampedDy = clamp(moveDy, -36, 36);
    const speed = Math.min(36, Math.hypot(clampedDx, clampedDy));

    // 1. 轻柔托起附近飘雪点
    const radius = 48;
    const radiusSq = radius * radius;
    for (let i = 0; i < flakes.length; i += 1) {
      const f = flakes[i];
      const dx = f.x - canvasX;
      const dy = f.y - canvasY;
      const distSq = dx * dx + dy * dy;
      if (distSq >= radiusSq) continue;
      const dist = Math.sqrt(distSq);
      const falloff = (1 - dist / radius) * (1 - dist / radius);
      const awayX = dist > 0.5 ? dx / dist : (rand() - 0.5);
      f.vx = clamp(f.vx + (awayX * 14 + clampedDx * 1.15) * falloff * scale, -44, 44);
      f.vyOffset = clamp(f.vyOffset - (14 + speed * 0.65) * falloff * scale, -38, 10);
    }

    // 2. 鼠标触碰顶沿积雪线：按 AGY puff 参数局部扬起雪尘
    if (options?.allowRidgePuff === false) return false;
    const col = Math.round(canvasX - layout.surface.x);
    if (col < layout.edgeInset || col >= z - layout.edgeInset) return false;

    const surfaceY = layout.surface.y + arcDrops[col] - heights[col];
    if (Math.abs(canvasY - surfaceY) > 18 || heights[col] <= 0.32) return false;

    const brushRadius = 12;
    const brushStrength = (0.12 + Math.min(0.1, speed * 0.003)) * scale;
    let ridgeChanged = false;
    for (let offset = -brushRadius; offset <= brushRadius; offset += 1) {
      const idx = col + offset;
      if (idx < layout.edgeInset || idx >= z - layout.edgeInset) continue;
      const kernel = Math.exp(-(offset * offset) / 48);
      const floorH = (baseHeights[idx] ?? 0) * 0.28;
      const nextH = Math.max(floorH, heights[idx] * (1 - brushStrength * kernel));
      if (heights[idx] - nextH > 0.005) {
        heights[idx] = nextH;
        ridgeChanged = true;
      }
    }
    if (ridgeChanged) {
      ridgeDirty = true;
      cachedPath = null;
    }

    const desiredCount = Math.max(2, Math.round((3 + Math.min(3, speed * 0.1)) * scale));
    const spawnCount = Math.min(desiredCount, Math.max(0, MAX_PUFFS - puffs.length));
    for (let i = 0; i < spawnCount; i += 1) {
      const jitterCol = clamp(col + Math.round((rand() - 0.5) * 14), layout.edgeInset, z - layout.edgeInset - 1);
      const puffY = layout.surface.y + arcDrops[jitterCol] - heights[jitterCol];
      puffs.push({
        x: layout.surface.x + jitterCol,
        y: puffY - 1 - rand() * 2,
        vx: clamp(clampedDx * 1.65, -34, 34) + (rand() - 0.5) * 28,
        vy: -(11 + rand() * 24 + Math.min(8, Math.abs(clampedDx) * 0.2)),
        life: 0,
        max: 0.65 + rand() * 0.55,
        r: 0.7 + rand() * 0.9,
      });
    }

    return spawnCount > 0 || ridgeChanged;
  };

  const hasActivePuffs = () => puffs.length > 0;

  const hasActiveMotion = () => {
    if (puffs.length > 0) return true;
    for (let i = 0; i < flakes.length; i += 1) {
      if (Math.abs(flakes[i].vx) > 2 || Math.abs(flakes[i].vyOffset) > 2) {
        return true;
      }
    }
    return false;
  };

  const drawRidge = (ctx: CanvasRenderingContext2D, palette: AgySnowPalette) => {
    const z = heights.length;
    const start = layout.edgeInset;
    const end = z - layout.edgeInset;
    if (end <= start + 2) return;

    const { x: sx, y: sy } = layout.surface;

    if (!cachedGradient || gradientCtx !== ctx || gradientPalette !== palette || gradientY !== sy) {
      const grad = ctx.createLinearGradient(0, sy - 6, 0, sy + 3);
      grad.addColorStop(0, palette.driftTopRgba);
      grad.addColorStop(1, palette.driftBottomRgba);
      cachedGradient = grad;
      gradientCtx = ctx;
      gradientPalette = palette;
      gradientY = sy;
    }

    ctx.globalAlpha = 1;
    ctx.fillStyle = cachedGradient;

    if (typeof Path2D !== 'undefined') {
      if (ridgeDirty || !cachedPath) {
        const path = new Path2D();
        path.moveTo(sx + start, sy + arcDrops[start] + 0.6);
        for (let i = start; i < end; i += 1) {
          path.lineTo(sx + i, sy + arcDrops[i] - heights[i]);
        }
        for (let i = end - 1; i >= start; i -= 1) {
          path.lineTo(sx + i, sy + arcDrops[i] + 0.6);
        }
        path.closePath();
        cachedPath = path;
        ridgeDirty = false;
      }
      ctx.fill(cachedPath);
      if (palette.driftStrokeRgba) {
        ctx.strokeStyle = palette.driftStrokeRgba;
        ctx.lineWidth = 0.75;
        ctx.stroke(cachedPath);
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(sx + start, sy + arcDrops[start] + 0.6);
      for (let i = start; i < end; i += 1) {
        ctx.lineTo(sx + i, sy + arcDrops[i] - heights[i]);
      }
      for (let i = end - 1; i >= start; i -= 1) {
        ctx.lineTo(sx + i, sy + arcDrops[i] + 0.6);
      }
      ctx.closePath();
      ctx.fill();
      if (palette.driftStrokeRgba) {
        ctx.strokeStyle = palette.driftStrokeRgba;
        ctx.lineWidth = 0.75;
        ctx.stroke();
      }
      ridgeDirty = false;
    }
  };

  const stepAndDraw = (
    ctx: CanvasRenderingContext2D,
    elapsedSec: number,
    dtSec: number,
    palette: AgySnowPalette = AGY_DARK_SNOW_PALETTE,
    speedScale = 1,
  ) => {
    const z = heights.length;
    ctx.clearRect(0, 0, layout.canvasWidth, layout.canvasHeight);
    if (layout.canvasWidth <= 0 || layout.canvasHeight <= 0 || z <= 32) return;

    const dt = clamp(dtSec, 0, 0.05) * clamp(speedScale, 0.25, 2);
    const { x: sx, y: sy } = layout.surface;
    const hitMargin = Math.max(8, layout.edgeInset - 6);

    // 1. 飘雪更新与绘制（即使首帧 dt === 0 也完整绘制，绝不出现空白首帧）
    const wakeDamping = dt > 0 ? Math.exp(-dt * 3.8) : 1;
    ctx.fillStyle = `rgb(${palette.flakeRgb})`;
    for (let i = 0; i < flakes.length; i += 1) {
      const f = flakes[i];
      if (dt > 0) {
        const prevY = f.y;
        f.vx *= wakeDamping;
        f.vyOffset *= wakeDamping;
        if (Math.abs(f.vx) < 0.05) f.vx = 0;
        if (Math.abs(f.vyOffset) < 0.05) f.vyOffset = 0;
        f.y = Math.max(-4, f.y + (f.vy + f.vyOffset) * dt);
        f.x += (Math.sin(elapsedSec * f.sw + f.ph) * 7 + f.vx) * dt;

        const col = Math.round(f.x - sx);
        if (col > hitMargin && col < z - hitMargin) {
          const surfaceY = sy + arcDrops[col] - heights[col];
          if (prevY < surfaceY && f.y >= surfaceY) {
            let changed = false;
            for (let d = -5; d <= 5; d += 1) {
              const idx = col + d;
              if (idx >= 0 && idx < z) {
                const taper = clamp01((Math.min(idx, z - 1 - idx) - layout.edgeInset) / layout.taperSpan);
                const cap = layout.maxHeight * taper;
                const nextH = Math.min(cap, heights[idx] + 0.3 * f.r * Math.exp((-d * d) / 8));
                if (nextH > heights[idx]) {
                  heights[idx] = nextH;
                  changed = true;
                }
              }
            }
            if (changed) ridgeDirty = true;
            resetFlake(f, true);
            continue;
          }
        }

        if (f.y > layout.canvasHeight + 4) {
          resetFlake(f, true);
        }
      }

      const alpha = computeFlakeAlpha(f, layout, palette.flakeAlphaScale);
      if (alpha > 0.01) {
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2. 输入吹雪粒子（puff）
    if (puffs.length > 0) {
      ctx.fillStyle = `rgb(${palette.puffRgb})`;
      for (let i = puffs.length - 1; i >= 0; i -= 1) {
        const p = puffs[i];
        p.life += dt;
        if (p.life > p.max) {
          puffs.splice(i, 1);
          continue;
        }
        p.vy += 70 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        ctx.globalAlpha = clamp01(palette.puffAlphaScale * (1 - p.life / p.max));
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. 顶沿波浪积雪线
    drawRidge(ctx, palette);
    ctx.globalAlpha = 1;
  };

  return {
    variant,
    get layout() {
      return layout;
    },
    flakes,
    puffs,
    get heights() {
      return heights;
    },
    get arcDrops() {
      return arcDrops;
    },
    resize,
    puff,
    disturbAt,
    hasActivePuffs,
    hasActiveMotion,
    stepAndDraw,
  };
}

// ============================================================================
// AGY 原版 1:1 边角冰霜引擎（holiday-frost-overlay：VDd / WDd / XDd / YDd）
// ============================================================================

interface FrostSpeck {
  x: number;
  y: number;
  d: number;
  baseAlpha: number;
  size: number;
}

interface FrostFern {
  seed: number;
  x: number;
  y: number;
  a: number;
  len: number;
  near: number;
  baseAlpha: number;
}

const MAX_FROST_SPAN = 175 * (1 + 0.36);
const speckCache = new Map<string, FrostSpeck[]>();
const fernCache = new Map<string, FrostFern[]>();

function lruGet<T>(map: Map<string, T>, key: string): T | undefined {
  const val = map.get(key);
  if (val !== undefined) {
    map.delete(key);
    map.set(key, val);
  }
  return val;
}

function lruSet<T>(map: Map<string, T>, key: string, val: T): void {
  if (map.size >= 16) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, val);
}

/** 生成单角霜粉微粒与递归冰晶蕨枝骨架（对应 AGY `VDd`，兼容胶囊大圆角） */
function getCornerFrostGeometry(
  seed: number,
  scale: number,
  cornerRadius: number,
  containerHeight: number,
): { specks: FrostSpeck[]; ferns: FrostFern[] } {
  const speckKey = `${seed}:${scale.toFixed(3)}`;
  let specks = lruGet(speckCache, speckKey);
  if (!specks) {
    const span = 175 * scale;
    const rand = createSeededRandom(seed);
    const count = Math.round(1300 * scale);
    const nextSpecks: FrostSpeck[] = [];
    for (let i = 0; i < count; i += 1) {
      const dist = Math.pow(rand(), 1.7) * span;
      const angle = (rand() * Math.PI) / 2;
      const base = rand();
      const sparkle = rand() < 0.08;
      nextSpecks.push({
        x: Math.cos(angle) * dist,
        y: Math.sin(angle) * dist,
        d: dist,
        baseAlpha: 0.05 + base * 0.3,
        size: sparkle ? 1.4 : 0.8,
      });
    }
    specks = nextSpecks;
    lruSet(speckCache, speckKey, specks);
  }

  const fernKey = `${speckKey}:${cornerRadius.toFixed(1)}:${Math.round(containerHeight)}`;
  let ferns = lruGet(fernCache, fernKey);
  if (!ferns) {
    const rand = createSeededRandom(seed + 99);
    const rawRoots: { x: number; y: number; a: number; d: number }[] = [];
    const maxEdgeX = 150 * scale;
    const maxEdgeY = Math.min(84 * scale + 12, Math.max(cornerRadius + 4, containerHeight - 2));

    // 水平顶边/底边向内生长的冰晶蕨
    for (let x = Math.max(0, cornerRadius - 2); x < maxEdgeX; x += 9 + rand() * 7) {
      rawRoots.push({ x, y: 0, a: Math.PI / 2 + (rand() - 0.5) * 0.9, d: x });
    }

    // 垂直右侧/左侧边向内生长的冰晶蕨（胶囊圆角下半弧自动贴弧，不被裁剪）
    const straightBottom = Math.max(cornerRadius, containerHeight - cornerRadius);
    for (let y = Math.max(0, cornerRadius - 2); y < maxEdgeY; y += 9 + rand() * 7) {
      if (y <= straightBottom || cornerRadius <= 2) {
        rawRoots.push({ x: 0, y, a: (rand() - 0.5) * 0.9, d: y * 1.7 });
      } else {
        const dy = y - straightBottom;
        if (dy < cornerRadius - 2) {
          const insetX = cornerRadius - Math.sqrt(Math.max(0, cornerRadius * cornerRadius - dy * dy));
          const inwardAngle = Math.atan2(-dy, cornerRadius - insetX) + (rand() - 0.5) * 0.45;
          rawRoots.push({ x: insetX, y, a: inwardAngle, d: y * 1.7 });
        }
      }
    }

    // 圆角弧线上向内生长的冰晶蕨
    const arcCount = Math.max(2, Math.min(4, Math.round(cornerRadius / 11)));
    for (let i = 0; i < arcCount; i += 1) {
      const theta = Math.PI + ((i + 0.5) / arcCount) * (Math.PI / 2);
      rawRoots.push({
        x: cornerRadius + Math.cos(theta) * cornerRadius,
        y: cornerRadius + Math.sin(theta) * cornerRadius,
        a: theta + Math.PI + (rand() - 0.5) * 0.4,
        d: 30 * scale,
      });
    }

    ferns = rawRoots.map((root, idx) => {
      const near = 1 - clamp01(root.d / Math.max(1, 150 * scale));
      const len = (5 + 24 * Math.pow(near, 1.3)) * Math.pow(scale, 0.5) * (0.6 + rand() * 0.7);
      return {
        seed: seed * 13 + idx * 101,
        x: root.x,
        y: root.y,
        a: root.a,
        len,
        near,
        baseAlpha: 0.1 + 0.3 * near,
      };
    });
    lruSet(fernCache, fernKey, ferns);
  }

  return { specks, ferns };
}

/** 递归绘制 AGY 冰晶蕨枝（对应 AGY `WDd`） */
function drawFrostFern(
  ctx: CanvasRenderingContext2D,
  seed: number,
  x0: number,
  y0: number,
  angle: number,
  len: number,
  depth: number,
  baseAlpha: number,
  progress: number,
): void {
  if (progress <= 0 || len < 2.5) return;
  const rand = createSeededRandom(seed);
  const steps = Math.max(3, Math.round(len / 4.5));
  const segLen = len / steps;
  let cx = x0;
  let cy = y0;
  let curAngle = angle;

  for (let step = 1; step <= steps; step += 1) {
    curAngle += (rand() - 0.5) * 0.16;
    const tEnd = step / steps;
    const tStart = (step - 1) / steps;
    const branchScaleRand = rand();
    const pairScaleRand = rand();
    const nx = cx + Math.cos(curAngle) * segLen;
    const ny = cy + Math.sin(curAngle) * segLen;

    if (tStart < progress) {
      const segFrac = clamp01((progress - tStart) * steps);
      ctx.globalAlpha = clamp01(baseAlpha * (1 - tEnd * 0.7));
      ctx.lineWidth = Math.max(0.45, (1.05 - depth * 0.28) * (1 - tEnd * 0.45));
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + (nx - cx) * segFrac, cy + (ny - cy) * segFrac);
      ctx.stroke();

      if ((depth < 1 || (depth < 2 && len > 13)) && step < steps && segFrac >= 1) {
        const subLen = len * 0.36 * (1 - tEnd * 0.8) * (0.7 + branchScaleRand * 0.6);
        const subProgress = clamp01(((progress - tEnd) / (1 - tEnd + 0.001)) * 1.15);
        const subSeed = (seed * 31 + step * 7) % 2147483000;
        drawFrostFern(ctx, subSeed + 1, nx, ny, curAngle + 0.95, subLen, depth + 1, baseAlpha * 0.8, subProgress);
        drawFrostFern(
          ctx,
          subSeed + 2,
          nx,
          ny,
          curAngle - 0.95,
          subLen * (0.6 + pairScaleRand * 0.6),
          depth + 1,
          baseAlpha * 0.8,
          subProgress,
        );
      }
    }

    cx = nx;
    cy = ny;
  }
}

/** 绘制单个边角冰霜（对应 AGY `XDd`） */
function drawFrostCorner(
  ctx: CanvasRenderingContext2D,
  originX: number,
  originY: number,
  scaleX: number,
  scaleY: number,
  scale: number,
  seed: number,
  grow: number,
  cornerRadius: number,
  containerHeight: number,
  palette: AgyFrostPalette,
): void {
  const span = 175 * scale * (0.25 + 0.75 * grow);
  if (span <= 1) return;

  const clampedR = Math.max(1, Math.min(cornerRadius, span, containerHeight * 0.5));
  const { specks, ferns } = getCornerFrostGeometry(seed, scale, clampedR, containerHeight);

  ctx.save();
  ctx.translate(originX, originY);
  ctx.scale(scaleX, scaleY);

  // 1. 角落寒雾渐变
  const hazeGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, span);
  hazeGrad.addColorStop(0, `rgba(${palette.hazeRgb},${palette.hazeAlpha0 * grow})`);
  hazeGrad.addColorStop(0.45, `rgba(${palette.hazeRgb},${palette.hazeAlpha1 * grow})`);
  hazeGrad.addColorStop(1, `rgba(${palette.hazeRgb},0)`);
  ctx.fillStyle = hazeGrad;
  ctx.fillRect(0, 0, span, span);

  // 2. 8 档分层细腻白霜粉点阵（fillRect 保持 AGY 锐利微粒质感）
  const maxSpeckAlpha = 0.35 * palette.speckAlphaScale * grow;
  if (maxSpeckAlpha > 0.002) {
    const buckets: FrostSpeck[][] = Array.from({ length: 8 }, () => []);
    for (let i = 0; i < specks.length; i += 1) {
      const s = specks[i];
      if (s.d > span) continue;
      const bucketIdx = Math.min(
        7,
        Math.floor((((1 - s.d / span) * s.baseAlpha * palette.speckAlphaScale * grow) / maxSpeckAlpha) * 8),
      );
      buckets[bucketIdx].push(s);
    }
    ctx.fillStyle = `rgb(${palette.speckRgb})`;
    for (let b = 0; b < 8; b += 1) {
      const list = buckets[b];
      if (list.length === 0) continue;
      ctx.globalAlpha = clamp01(((b + 0.5) / 8) * maxSpeckAlpha);
      for (let i = 0; i < list.length; i += 1) {
        const s = list[i];
        ctx.fillRect(s.x, s.y, s.size, s.size);
      }
    }
  }

  // 3. 递归冰晶蕨枝
  ctx.strokeStyle = `rgb(${palette.fernRgb})`;
  for (let i = 0; i < ferns.length; i += 1) {
    const f = ferns[i];
    drawFrostFern(
      ctx,
      f.seed,
      f.x,
      f.y,
      f.a,
      f.len,
      0,
      f.baseAlpha * palette.fernAlphaScale,
      clamp01(grow * 1.7 - (1 - f.near) * 0.7),
    );
  }

  // 4. 边角高光冰棱细边线（兼容胶囊圆角）
  ctx.globalAlpha = 1;
  const rimGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, span * 0.9);
  rimGrad.addColorStop(0, `rgba(${palette.rimRgb},${palette.rimAlpha * grow})`);
  rimGrad.addColorStop(1, `rgba(${palette.rimRgb},0)`);
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(span, 0.5);
  ctx.lineTo(clampedR, 0.5);
  const arcR = Math.max(0.5, clampedR - 0.5);
  if (containerHeight <= clampedR * 2 + 2) {
    // 完整胶囊半圆端盖
    ctx.arc(clampedR, clampedR, arcR, -Math.PI / 2, Math.PI / 2, true);
  } else {
    ctx.arc(clampedR, clampedR, arcR, -Math.PI / 2, Math.PI, true);
    ctx.lineTo(0.5, Math.min(span, containerHeight - clampedR));
  }
  ctx.stroke();

  ctx.restore();
}

export interface RenderAgyFrostOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  grow: number;
  topRightRadius?: number;
  bottomLeftRadius?: number;
  variant?: AgySnowVariant;
  palette?: AgyFrostPalette;
}

/**
 * 1:1 渲染 AGY 边角冰霜画布（对应 AGY `YDd`）：
 * 右上角主冰霜 + 左下角副冰霜（0.36x）
 */
export function renderAgyFrostOverlay({
  ctx,
  width,
  height,
  grow,
  topRightRadius = 20,
  bottomLeftRadius = 20,
  variant = 'console',
  palette = AGY_DARK_FROST_PALETTE,
}: RenderAgyFrostOptions): void {
  ctx.clearRect(0, 0, width, height);
  if (grow < 0.01 || width <= 0 || height <= 0) return;

  const maxScale = variant === 'header' ? 0.78 : 1;
  const k = Math.min(maxScale, (width * 0.92) / MAX_FROST_SPAN);
  if (k <= 0) return;

  drawFrostCorner(ctx, width, 0, -1, 1, k, 7, grow, topRightRadius, height, palette);
  drawFrostCorner(ctx, 0, height, 1, -1, 0.36 * k, 23, grow, bottomLeftRadius, height, palette);
}

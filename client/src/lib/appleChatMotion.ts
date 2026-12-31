/**
 * Apple WWDC "Designing Fluid Interfaces" 物理弹簧与聊天发送动效控制。
 * 采用解析解阻尼谐振子（dampingRatio, response），不依赖额外动效库，
 * 仅操作 transform 与 opacity，天然支持任意刷新率（60/120/144Hz）与中途速度衔接打断。
 */

export interface AppleSpringSpec {
  /** 阻尼比：1.0 为临界阻尼（无过冲）；< 1.0 为轻微动量回弹 */
  dampingRatio: number;
  /** 响应时间（秒）：越小越干脆 */
  response: number;
}

export interface SpringSample {
  value: number;
  velocity: number;
  settled: boolean;
}

export interface ChatSendLaunchOrigin {
  /** 输入框/发送条相对视口的矩形，用于把发出气泡锚定到输入区方向 */
  top: number;
  left: number;
  right: number;
  width: number;
  height: number;
  capturedAt: number;
}

export const APPLE_CHAT_SPRINGS = {
  /** 消息流上托：临界阻尼，无回弹，与 Apple 默认位移动效一致 */
  streamLift: { dampingRatio: 1.0, response: 0.34 } satisfies AppleSpringSpec,
  /** 我方发出的气泡纵向起飞：带轻微物理动量落位 */
  sendBubbleY: { dampingRatio: 0.86, response: 0.36 } satisfies AppleSpringSpec,
  /** 我方发出的气泡横向归位：独立 X 轴临界阻尼，避免 2D 运动失同步 */
  sendBubbleX: { dampingRatio: 1.0, response: 0.34 } satisfies AppleSpringSpec,
  /** 我方发出的气泡缩放展开（锚定右下角） */
  sendBubbleScale: { dampingRatio: 0.86, response: 0.34 } satisfies AppleSpringSpec,
  /** 他人来信：克制温和的临界阻尼，不抢焦点 */
  incomingBubble: { dampingRatio: 1.0, response: 0.32 } satisfies AppleSpringSpec,
} as const;

const SETTLE_EPSILON = 0.08;
const SETTLE_VELOCITY = 0.4;
const MAX_STREAM_LIFT_PX = 320;
const BUBBLE_ANIM_SAFETY_MS = 720;
const REDUCED_FADE_MS = 150;

/**
 * 解析计算 Apple (dampingRatio, response) 弹簧在 t 秒时的位置与速度（目标值默认为 0）。
 * 传入 initialOffset = x(0) - target、initialVelocity = v(0)。
 */
export function evaluateAppleSpring(
  initialOffset: number,
  initialVelocity: number,
  elapsedSec: number,
  spec: AppleSpringSpec,
  options?: { valueEpsilon?: number; velocityEpsilon?: number },
): SpringSample {
  const valueEps = options?.valueEpsilon ?? SETTLE_EPSILON;
  const velEps = options?.velocityEpsilon ?? SETTLE_VELOCITY;
  const t = Math.max(0, elapsedSec);

  if (Math.abs(initialOffset) <= valueEps && Math.abs(initialVelocity) <= velEps) {
    return { value: 0, velocity: 0, settled: true };
  }
  if (t === 0) {
    return { value: initialOffset, velocity: initialVelocity, settled: false };
  }

  const response = Math.max(0.05, spec.response);
  const zeta = Math.max(0.1, spec.dampingRatio);
  const omega = (2 * Math.PI) / response;

  let value: number;
  let velocity: number;

  if (Math.abs(zeta - 1) < 1e-4) {
    // 临界阻尼：x(t) = e^(-ωt) * (x0 + (v0 + ω*x0)*t)
    const exp = Math.exp(-omega * t);
    const c2 = initialVelocity + omega * initialOffset;
    value = exp * (initialOffset + c2 * t);
    velocity = exp * (initialVelocity - omega * c2 * t);
  } else if (zeta < 1) {
    // 欠阻尼（带轻微动量回弹）
    const omegaD = omega * Math.sqrt(1 - zeta * zeta);
    const exp = Math.exp(-zeta * omega * t);
    const cos = Math.cos(omegaD * t);
    const sin = Math.sin(omegaD * t);
    const a = initialOffset;
    const b = (initialVelocity + zeta * omega * initialOffset) / omegaD;
    value = exp * (a * cos + b * sin);
    velocity = exp * ((b * omegaD - a * zeta * omega) * cos - (a * omegaD + b * zeta * omega) * sin);
  } else {
    // 过阻尼
    const s = Math.sqrt(zeta * zeta - 1);
    const r1 = -omega * (zeta - s);
    const r2 = -omega * (zeta + s);
    const c1 = (initialVelocity - r2 * initialOffset) / (r1 - r2);
    const c2 = initialOffset - c1;
    const e1 = Math.exp(r1 * t);
    const e2 = Math.exp(r2 * t);
    value = c1 * e1 + c2 * e2;
    velocity = c1 * r1 * e1 + c2 * r2 * e2;
  }

  const settled = Math.abs(value) <= valueEps && Math.abs(velocity) <= velEps;
  return settled
    ? { value: 0, velocity: 0, settled: true }
    : { value, velocity, settled: false };
}

/** 根据发送条与消息行几何位置估算克制的起飞偏移，避免超长飞跃 */
export function computeSendBubbleOriginOffset(
  rowRect: { top: number; bottom: number; left: number; right: number; width: number; height: number } | null,
  origin: ChatSendLaunchOrigin | null,
  streamShiftPx: number,
): { fromX: number; fromY: number } {
  const freshOrigin = origin && (Date.now() - origin.capturedAt < 1200) ? origin : null;
  if (!rowRect || !freshOrigin) {
    return {
      fromX: -14,
      fromY: streamShiftPx > 4 ? 14 : 34,
    };
  }
  const rawDeltaY = freshOrigin.top - rowRect.bottom + Math.min(24, freshOrigin.height * 0.45);
  // 列表流已下移 streamShiftPx，扣除重叠位移使气泡恰好从输入栏上沿优雅升起
  const residualY = rawDeltaY - Math.max(0, streamShiftPx) * 0.72;
  const fromY = Math.max(12, Math.min(52, Math.round(residualY > 0 ? residualY : 16)));
  // 略微从输入栏中右偏左位置弧线归入右侧消息列
  const inputCenterRight = freshOrigin.left + freshOrigin.width * 0.68;
  const rawDeltaX = inputCenterRight - rowRect.right;
  const fromX = Math.max(-28, Math.min(-6, Math.round(rawDeltaX * 0.22)));
  return { fromX, fromY };
}

export interface AppleStreamLiftController {
  /** 新消息推高滚动条 scrollDelta 像素时，无缝叠加到当前弹簧位置与速度上 */
  push: (deltaY: number) => void;
  /** 读取当前屏幕呈现的偏移量（px） */
  getCurrentOffset: () => number;
  /** 用户滚动或触摸时立即交还控制权 */
  interrupt: () => void;
  destroy: () => void;
}

/**
 * 驱动聊天消息流的临界阻尼上托弹簧：
 * 连发消息时继承实时位置与实时速度（无“撞墙感”），用户介入时瞬间释放。
 */
export function createAppleStreamLiftController(
  getElement: () => HTMLElement | null,
  options?: {
    spec?: AppleSpringSpec;
    now?: () => number;
    scheduleFrame?: (cb: FrameRequestCallback) => number;
    cancelFrame?: (id: number) => void;
  },
): AppleStreamLiftController {
  const spec = options?.spec ?? APPLE_CHAT_SPRINGS.streamLift;
  const now = options?.now ?? (() => performance.now());
  const scheduleFrame = options?.scheduleFrame ?? ((cb) => window.requestAnimationFrame(cb));
  const cancelFrame = options?.cancelFrame ?? ((id) => window.cancelAnimationFrame(id));

  let rafId = 0;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let active = false;
  let startTimeMs = 0;
  let startOffset = 0;
  let startVelocity = 0;

  const sampleLive = (atMs: number): SpringSample => {
    if (!active) return { value: 0, velocity: 0, settled: true };
    return evaluateAppleSpring(startOffset, startVelocity, (atMs - startTimeMs) / 1000, spec);
  };

  const applyTransform = (offsetPx: number) => {
    const el = getElement();
    if (!el) return;
    if (offsetPx === 0) {
      el.style.transform = '';
      el.style.willChange = '';
      return;
    }
    el.style.willChange = 'transform';
    el.style.transform = `translate3d(0, ${offsetPx.toFixed(2)}px, 0)`;
  };

  const stop = () => {
    if (rafId) {
      cancelFrame(rafId);
      rafId = 0;
    }
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    active = false;
    startOffset = 0;
    startVelocity = 0;
    applyTransform(0);
  };

  const tick = () => {
    rafId = 0;
    if (!active) return;
    const t = now();
    const elapsedMs = t - startTimeMs;
    const sample = sampleLive(t);
    if (sample.settled || elapsedMs >= BUBBLE_ANIM_SAFETY_MS) {
      stop();
      return;
    }
    applyTransform(sample.value);
    rafId = scheduleFrame(tick);
  };

  return {
    push(deltaY: number) {
      if (!(deltaY > 1)) return;
      const t = now();
      const live = sampleLive(t);
      const nextOffset = Math.min(MAX_STREAM_LIFT_PX, Math.max(0, live.value + deltaY));
      if (nextOffset <= SETTLE_EPSILON) {
        stop();
        return;
      }
      startOffset = nextOffset;
      startVelocity = live.velocity;
      startTimeMs = t;
      active = true;
      applyTransform(nextOffset);
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
      fallbackTimer = setTimeout(stop, BUBBLE_ANIM_SAFETY_MS + 80);
      if (!rafId) {
        rafId = scheduleFrame(tick);
      }
    },
    getCurrentOffset() {
      return sampleLive(now()).value;
    },
    interrupt() {
      if (active || rafId) stop();
    },
    destroy() {
      stop();
    },
  };
}

export function isReducedMotionPreferred(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isPerfLiteMode(): boolean {
  return typeof document !== 'undefined'
    && document.documentElement.classList.contains('om-perf-lite');
}

export interface AnimateBubbleParams {
  el: HTMLElement;
  variant: 'send' | 'incoming';
  reducedMotion: boolean;
  fromX?: number;
  fromY?: number;
  onFinish?: () => void;
}

/**
 * 以 Apple 独立轴弹簧驱动单条消息气泡入场：
 * - send：从底部输入区锚定右下角起飞，带向上初速度与轻微动量落位
 * - incoming：从左下角以临界阻尼温和进入
 * - reducedMotion：无位移缩放，仅 150ms 柔和淡入
 * 全程直接写 inline transform/opacity，DOM 槽位重排绝不触发动画重播。
 */
export function animateAppleChatBubble({
  el,
  variant,
  reducedMotion,
  fromX,
  fromY,
  onFinish,
}: AnimateBubbleParams): () => void {
  let cancelled = false;
  let rafId = 0;
  let fallbackTimer: number | null = null;
  const startMs = performance.now();

  const cleanupStyles = () => {
    el.style.transform = '';
    el.style.opacity = '';
    el.style.transformOrigin = '';
    el.style.willChange = '';
  };

  const finish = () => {
    if (cancelled) return;
    cancelled = true;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    cleanupStyles();
    onFinish?.();
  };

  if (reducedMotion) {
    el.style.transform = '';
    el.style.opacity = '0';
    el.style.willChange = 'opacity';
    const stepFade = () => {
      rafId = 0;
      if (cancelled) return;
      const progress = Math.min(1, (performance.now() - startMs) / REDUCED_FADE_MS);
      const eased = 1 - Math.pow(1 - progress, 2);
      el.style.opacity = eased.toFixed(3);
      if (progress >= 1) {
        finish();
        return;
      }
      rafId = window.requestAnimationFrame(stepFade);
    };
    rafId = window.requestAnimationFrame(stepFade);
    fallbackTimer = window.setTimeout(finish, REDUCED_FADE_MS + 120);
    return () => {
      if (cancelled) return;
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      cleanupStyles();
    };
  }

  const isSend = variant === 'send';
  const initX = isSend ? (fromX ?? -14) : -10;
  const initY = isSend ? (fromY ?? 18) : 10;
  const initVy = isSend ? -185 : 0;
  const initScaleOffset = isSend ? -0.12 : -0.055; // 0.88 -> 1.0 / 0.945 -> 1.0
  const opacityDurationMs = isSend ? 105 : 120;
  const specX = isSend ? APPLE_CHAT_SPRINGS.sendBubbleX : APPLE_CHAT_SPRINGS.incomingBubble;
  const specY = isSend ? APPLE_CHAT_SPRINGS.sendBubbleY : APPLE_CHAT_SPRINGS.incomingBubble;
  const specScale = isSend ? APPLE_CHAT_SPRINGS.sendBubbleScale : APPLE_CHAT_SPRINGS.incomingBubble;

  el.style.transformOrigin = isSend ? 'right bottom' : 'left bottom';
  el.style.willChange = 'transform, opacity';

  const applyFrame = (elapsedMs: number): boolean => {
    const tSec = Math.max(0, elapsedMs) / 1000;
    const sx = evaluateAppleSpring(initX, 0, tSec, specX);
    const sy = evaluateAppleSpring(initY, initVy, tSec, specY);
    const ss = evaluateAppleSpring(initScaleOffset, 0, tSec, specScale, {
      valueEpsilon: 0.0012,
      velocityEpsilon: 0.015,
    });
    const opProgress = Math.min(1, elapsedMs / opacityDurationMs);
    const op = isSend
      ? 0.08 + 0.92 * (1 - Math.pow(1 - opProgress, 3))
      : 1 - Math.pow(1 - opProgress, 3);
    const scale = 1 + ss.value;

    el.style.transform = `translate3d(${sx.value.toFixed(2)}px, ${sy.value.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
    el.style.opacity = op >= 0.999 ? '1' : op.toFixed(3);

    return sx.settled && sy.settled && ss.settled && opProgress >= 1;
  };

  // 首帧同步写入起飞初态，避免渲染出未位移的完整静态帧造成 1 帧闪烁
  applyFrame(0);

  const tick = () => {
    rafId = 0;
    if (cancelled) return;
    const elapsedMs = performance.now() - startMs;
    const done = applyFrame(elapsedMs) || elapsedMs >= BUBBLE_ANIM_SAFETY_MS;
    if (done) {
      finish();
      return;
    }
    rafId = window.requestAnimationFrame(tick);
  };

  rafId = window.requestAnimationFrame(tick);
  fallbackTimer = window.setTimeout(finish, BUBBLE_ANIM_SAFETY_MS + 80);

  return () => {
    if (cancelled) return;
    cancelled = true;
    if (rafId) window.cancelAnimationFrame(rafId);
    if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
    cleanupStyles();
  };
}

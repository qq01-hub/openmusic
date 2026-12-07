import { usePureModeStore } from '../stores/pureModeStore';
import {
  isEffectiveReducedGlass,
  syncLiquidGlassRootClasses,
  useGlassSettingsStore,
} from '../stores/glassSettingsStore';

const LIQUID_CONTROL_SELECTOR = [
  '.om-liquid-pill',
  '.om-liquid-btn',
  '.home-header-pill',
  '.home-header-icon',
].join(', ');

const PULL_CSS_VARS = [
  '--lg-shift-x',
  '--lg-shift-y',
  '--lg-stretch-x',
  '--lg-stretch-y',
] as const;

type AngleTracker = {
  rawAngle: number;
  turns: number;
};

/**
 * 计算圆角矩形边缘法向位移采样值（纯函数，便于单测验证中心零位移与外圈弯月面平滑过渡）。
 *
 * 返回值范围 [0, 255]：128 表示 0 像素位移；
 * 左/上边缘 > 128、右/下边缘 < 128，确保 feDisplacementMap 仅向内采样，避免视口边缘黑边或透空。
 */
export function sampleBevelNormalChannel(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  bevelPx: number,
): { r: number; g: number } {
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const rClamped = Math.max(1, Math.min(radius, halfW, halfH));
  const px = x + 0.5 - halfW;
  const py = y + 0.5 - halfH;
  const bx = halfW - rClamped;
  const by = halfH - rClamped;

  const qx = Math.abs(px) - bx;
  const qy = Math.abs(py) - by;
  const outX = Math.max(qx, 0);
  const outY = Math.max(qy, 0);
  const outDist = Math.hypot(outX, outY);
  const inDist = Math.min(Math.max(qx, qy), 0);
  const sdf = outDist + inDist - rClamped;
  const depthFromEdge = -sdf;

  if (depthFromEdge <= 0 || depthFromEdge >= bevelPx) {
    return { r: 128, g: 128 };
  }

  let nx = 0;
  let ny = 0;
  if (outDist > 0.0001) {
    nx = -(Math.sign(px) * outX) / outDist;
    ny = -(Math.sign(py) * outY) / outDist;
  } else if (qx > qy) {
    nx = -Math.sign(px);
  } else {
    ny = -Math.sign(py);
  }

  // 弯月面平方曲线：贴近玻璃最外圈的棱边曲率最大，向内丝滑收敛至零位移（中心内容区零畸变）
  const t = 1 - Math.max(0, Math.min(1, depthFromEdge / bevelPx));
  const strength = t * t * 0.96;

  const r = Math.max(0, Math.min(255, Math.round(128 + nx * strength * 127)));
  const g = Math.max(0, Math.min(255, Math.round(128 + ny * strength * 127)));
  return { r, g };
}

/**
 * 连续角度展开：把指针相对元素中心的方位角展开为连续度数，
 * 避免指针跨过 -180° / +180° 接缝时 conic 发丝高光反向回甩一整圈。
 */
export function computeContinuousAngle(
  pointerX: number,
  pointerY: number,
  rect: { left: number; top: number; width: number; height: number },
  prevRawAngle: number | null,
  prevTurns: number,
): { rawAngle: number; turns: number; angleDeg: number } {
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  const rawAngle = 90 + (Math.atan2(pointerY - cy, pointerX - cx) * 180) / Math.PI;
  let turns = prevTurns;
  if (prevRawAngle !== null && Number.isFinite(prevRawAngle)) {
    if (rawAngle - prevRawAngle > 180) {
      turns -= 1;
    } else if (prevRawAngle - rawAngle > 180) {
      turns += 1;
    }
  }
  return {
    rawAngle,
    turns,
    angleDeg: rawAngle + turns * 360,
  };
}

/**
 * 橡胶阻尼弹性拉扯：按住液态玻璃按钮微微拖动时，产生克制位移与体积守恒的果冻形变，
 * 永不越出安全上限，松开后交给 CSS 阻尼弹簧曲线回弹。
 */
export function computeElasticPull(
  dx: number,
  dy: number,
  maxShiftPx = 5.5,
  maxStretch = 0.085,
): { shiftX: number; shiftY: number; stretchX: number; stretchY: number } {
  const limit = Math.max(1, maxShiftPx);
  const soften = limit * 2.4;
  const shiftX = (dx * limit) / (soften + Math.abs(dx));
  const shiftY = (dy * limit) / (soften + Math.abs(dy));
  const pullX = Math.min(1, Math.abs(shiftX) / limit);
  const pullY = Math.min(1, Math.abs(shiftY) / limit);
  const stretchX = 1 + maxStretch * pullX - maxStretch * 0.45 * pullY;
  const stretchY = 1 + maxStretch * pullY - maxStretch * 0.45 * pullX;
  return { shiftX, shiftY, stretchX, stretchY };
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function isControlDisabled(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return true;
  return el.matches(':disabled, [aria-disabled="true"]');
}

function installPointerLightAndElasticity(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};

  const hasHoverFine = typeof window.matchMedia === 'function'
    ? window.matchMedia('(hover: hover) and (pointer: fine)').matches
    : true;

  const angleMap = new WeakMap<HTMLElement, AngleTracker>();

  const updateLightOnElement = (
    el: HTMLElement,
    clientX: number,
    clientY: number,
    rect: { left: number; top: number; width: number; height: number },
  ) => {
    if (rect.width < 4 || rect.height < 4) return;
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const pctX = Math.max(0, Math.min(100, (localX / rect.width) * 100));
    const pctY = Math.max(0, Math.min(100, (localY / rect.height) * 100));
    const prev = angleMap.get(el);
    const nextAngle = computeContinuousAngle(
      clientX,
      clientY,
      rect,
      prev ? prev.rawAngle : null,
      prev ? prev.turns : 0,
    );
    angleMap.set(el, { rawAngle: nextAngle.rawAngle, turns: nextAngle.turns });

    el.style.setProperty('--lg-light-x', `${pctX.toFixed(1)}%`);
    el.style.setProperty('--lg-light-y', `${pctY.toFixed(1)}%`);
    el.style.setProperty('--lg-light-angle', `${nextAngle.angleDeg.toFixed(1)}deg`);
  };

  // 仅追踪叶节点轻量按钮，避免在大容器（队列/聊天/弹框）上高频写 CSS 变量引发整棵子树 Style Recalc
  let activeControl: HTMLElement | null = null;
  let activeControlRect: { left: number; top: number; width: number; height: number } | null = null;
  let hoverRafId = 0;
  let latestX = 0;
  let latestY = 0;
  let lastPaintedX = -9999;
  let lastPaintedY = -9999;
  let latestEventTarget: EventTarget | null = null;

  const setLit = (prev: HTMLElement | null, next: HTMLElement | null): HTMLElement | null => {
    if (prev === next) return prev;
    if (prev) {
      prev.removeAttribute('data-lg-hover');
      prev.removeAttribute('data-lg-lit');
    }
    if (next) {
      next.setAttribute('data-lg-hover', '1');
      next.setAttribute('data-lg-lit', '1');
      const r = next.getBoundingClientRect();
      activeControlRect = { left: r.left, top: r.top, width: r.width, height: r.height };
      lastPaintedX = -9999;
      lastPaintedY = -9999;
    } else {
      activeControlRect = null;
    }
    return next;
  };

  const clearHover = () => {
    activeControl = setLit(activeControl, null);
  };

  const flushHover = () => {
    hoverRafId = 0;
    if (isEffectiveReducedGlass() || prefersReducedMotion()) {
      clearHover();
      return;
    }
    const rawTarget = latestEventTarget instanceof Element ? latestEventTarget : null;
    const nextControl = rawTarget?.closest<HTMLElement>(LIQUID_CONTROL_SELECTOR) ?? null;

    activeControl = setLit(
      activeControl,
      nextControl && !isControlDisabled(nextControl) ? nextControl : null,
    );

    if (activeControl && activeControlRect) {
      if (Math.hypot(latestX - lastPaintedX, latestY - lastPaintedY) >= 3) {
        lastPaintedX = latestX;
        lastPaintedY = latestY;
        updateLightOnElement(activeControl, latestX, latestY, activeControlRect);
      }
    }
  };

  const onHoverPointerMove = (event: PointerEvent) => {
    if (!hasHoverFine) return;
    if (event.pointerType && event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
    if (isEffectiveReducedGlass()) {
      clearHover();
      return;
    }
    const rawTarget = event.target instanceof Element ? event.target : null;
    const hitControl = rawTarget?.closest<HTMLElement>(LIQUID_CONTROL_SELECTOR) ?? null;
    // 未悬停在按钮上且此前无激活按钮时直接早退，零 rAF、零样式读写
    if (!hitControl && !activeControl) return;
    latestX = event.clientX;
    latestY = event.clientY;
    latestEventTarget = event.target;
    if (!hoverRafId) {
      hoverRafId = window.requestAnimationFrame(flushHover);
    }
  };

  // 按住浮起与轻柔弹性拉扯（松手后由 CSS --om-spring-bouncy 自动回弹）
  let pressState: {
    pointerId: number;
    control: HTMLElement;
    rect: { left: number; top: number; width: number; height: number };
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    pulling: boolean;
    rafId: number;
  } | null = null;

  const clearPress = () => {
    if (!pressState) return;
    const { control, rafId } = pressState;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
    }
    control.removeAttribute('data-lg-pressed');
    control.removeAttribute('data-lg-pulling');
    for (const cssVar of PULL_CSS_VARS) {
      control.style.removeProperty(cssVar);
    }
    pressState = null;
  };

  const flushPull = () => {
    if (!pressState) return;
    pressState.rafId = 0;
    const { control, rect, startX, startY, curX, curY } = pressState;
    const dx = curX - startX;
    const dy = curY - startY;
    updateLightOnElement(control, curX, curY, rect);
    if (!pressState.pulling && Math.hypot(dx, dy) >= 2) {
      pressState.pulling = true;
      control.setAttribute('data-lg-pulling', '1');
    }
    if (pressState.pulling) {
      const { shiftX, shiftY, stretchX, stretchY } = computeElasticPull(dx, dy, 5.5, 0.085);
      control.style.setProperty('--lg-shift-x', `${shiftX.toFixed(2)}px`);
      control.style.setProperty('--lg-shift-y', `${shiftY.toFixed(2)}px`);
      control.style.setProperty('--lg-stretch-x', stretchX.toFixed(4));
      control.style.setProperty('--lg-stretch-y', stretchY.toFixed(4));
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !event.isPrimary) return;
    if (isEffectiveReducedGlass() || prefersReducedMotion()) return;
    const rawTarget = event.target instanceof Element ? event.target : null;
    if (!rawTarget) return;
    const control = rawTarget.closest<HTMLElement>(LIQUID_CONTROL_SELECTOR);
    if (!control || isControlDisabled(control)) return;

    clearPress();
    const r = control.getBoundingClientRect();
    const rect = { left: r.left, top: r.top, width: r.width, height: r.height };
    updateLightOnElement(control, event.clientX, event.clientY, rect);
    control.setAttribute('data-lg-pressed', '1');
    pressState = {
      pointerId: event.pointerId,
      control,
      rect,
      startX: event.clientX,
      startY: event.clientY,
      curX: event.clientX,
      curY: event.clientY,
      pulling: false,
      rafId: 0,
    };
  };

  const onPullPointerMove = (event: PointerEvent) => {
    if (!pressState || event.pointerId !== pressState.pointerId) return;
    pressState.curX = event.clientX;
    pressState.curY = event.clientY;
    if (!pressState.rafId) {
      pressState.rafId = window.requestAnimationFrame(flushPull);
    }
  };

  const onPointerRelease = (event: PointerEvent) => {
    if (!pressState || event.pointerId !== pressState.pointerId) return;
    clearPress();
  };

  const onWindowBlur = () => {
    if (hoverRafId) {
      window.cancelAnimationFrame(hoverRafId);
      hoverRafId = 0;
    }
    clearHover();
    clearPress();
  };

  document.addEventListener('pointermove', onHoverPointerMove, { passive: true });
  document.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('pointermove', onPullPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerRelease, { passive: true });
  window.addEventListener('pointercancel', onPointerRelease, { passive: true });
  document.addEventListener('pointerleave', onWindowBlur, { passive: true });
  window.addEventListener('blur', onWindowBlur, { passive: true });

  return () => {
    document.removeEventListener('pointermove', onHoverPointerMove);
    document.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPullPointerMove);
    window.removeEventListener('pointerup', onPointerRelease);
    window.removeEventListener('pointercancel', onPointerRelease);
    document.removeEventListener('pointerleave', onWindowBlur);
    window.removeEventListener('blur', onWindowBlur);
    if (hoverRafId) {
      window.cancelAnimationFrame(hoverRafId);
      hoverRafId = 0;
    }
    clearHover();
    clearPress();
  };
}

let activeLiquidGlassCleanup: (() => void) | null = null;

/**
 * 全站液态玻璃引擎初始化：
 * 1. 立即同步「减弱玻璃透明」与纯净模式/系统偏好联动 class；
 * 2. 桌面 Chromium 下生成并绑定三档弯月面折射位移图（大面板/长条栏/悬浮胶囊），配合边缘微色散，中心内容区严格零畸变；
 * 3. 挂载轻量 rAF 节流的绕边连续追光（--lg-light-angle）与按住弹性拉扯物理（零 React 重渲染）。
 */
export function installLiquidGlassSystem(): () => void {
  activeLiquidGlassCleanup?.();
  syncLiquidGlassRootClasses();

  const unsubscribePure = usePureModeStore.subscribe(() => {
    syncLiquidGlassRootClasses();
  });

  let transparencyMedia: MediaQueryList | null = null;
  const onTransparencyMediaChange = (event: MediaQueryListEvent) => {
    useGlassSettingsStore.getState().setSystemReducedGlass(event.matches);
  };
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      transparencyMedia = window.matchMedia('(prefers-reduced-transparency: reduce)');
      useGlassSettingsStore.getState().setSystemReducedGlass(transparencyMedia.matches);
      transparencyMedia.addEventListener?.('change', onTransparencyMediaChange);
    } catch {
      transparencyMedia = null;
    }
  }

  // 始终使用原生 GPU 硬件加速的 CSS backdrop-filter，不再向大面积面板/弹框注入高开销 SVG feDisplacementMap 滤镜
  if (typeof document !== 'undefined') {
    document.documentElement.classList.remove('om-liquid-svg-ok');
  }

  const cleanupInteraction = installPointerLightAndElasticity();

  const cleanup = () => {
    unsubscribePure();
    transparencyMedia?.removeEventListener?.('change', onTransparencyMediaChange);
    cleanupInteraction();
    if (activeLiquidGlassCleanup === cleanup) {
      activeLiquidGlassCleanup = null;
    }
  };
  activeLiquidGlassCleanup = cleanup;
  return cleanup;
}

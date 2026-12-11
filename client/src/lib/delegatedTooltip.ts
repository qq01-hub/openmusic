import { claimActiveTooltip, releaseActiveTooltip, type TooltipSide } from '../components/Tooltip';

const TIP_CLASS =
  'om-glass-popover pointer-events-none fixed z-[220] max-w-[min(260px,calc(100vw-24px))] rounded-md border px-2 py-1 text-[11px] leading-4 text-white/90 break-words';
const VIEWPORT_PAD = 12;
const TOOLTIP_GAP = 6;

let installed = false;
let hostEl: HTMLDivElement | null = null;
let activeTarget: HTMLElement | null = null;
let activeMode: 'qtip' | 'trunc' | 'tip' | null = null;
let showTimer: ReturnType<typeof setTimeout> | null = null;
let targetObserver: MutationObserver | null = null;
let connectCheckTimer: ReturnType<typeof setInterval> | null = null;
let pointerX = 0;
let pointerY = 0;

function ensureHost(): HTMLDivElement {
  if (hostEl && hostEl.isConnected) return hostEl;
  const el = document.createElement('div');
  el.setAttribute('role', 'tooltip');
  el.className = TIP_CLASS;
  el.style.display = 'none';
  document.body.appendChild(el);
  hostEl = el;
  return el;
}

function stopTargetWatch(): void {
  if (targetObserver) {
    targetObserver.disconnect();
    targetObserver = null;
  }
  if (connectCheckTimer !== null) {
    clearInterval(connectCheckTimer);
    connectCheckTimer = null;
  }
}

function hideDelegatedTip(): void {
  if (showTimer !== null) {
    clearTimeout(showTimer);
    showTimer = null;
  }
  stopTargetWatch();
  activeTarget = null;
  activeMode = null;
  activeSide = null;
  lastAnchorRect = null;
  if (hostEl) {
    hostEl.style.display = 'none';
  }
  releaseActiveTooltip(hideDelegatedTip);
}

function isTruncated(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;
}

function positionByCursor(el: HTMLDivElement, x: number, y: number): void {
  const vw = window.innerWidth || 1200;
  const clampedX = Math.min(Math.max(x, 76), Math.max(76, vw - 76));
  const clampedY = Math.max(12, y - 30);
  el.style.left = `${clampedX}px`;
  el.style.top = `${clampedY}px`;
  el.style.transform = 'translateX(-50%)';
}

let activeSide: TooltipSide | null = null;
let lastAnchorRect: { left: number; top: number; width: number; height: number } | null = null;

function resolveAnchorSide(target: HTMLElement, mode: 'trunc' | 'tip'): TooltipSide {
  const rawSide = target.getAttribute(mode === 'tip' ? 'data-tip-side' : 'data-trunc-side');
  if (rawSide === 'top' || rawSide === 'left' || rawSide === 'right' || rawSide === 'bottom') {
    return rawSide;
  }
  return mode === 'tip' ? 'top' : 'bottom';
}

function positionByAnchor(el: HTMLDivElement, anchor: HTMLElement, side: TooltipSide): boolean {
  const rect = anchor.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    return false;
  }
  activeSide = side;
  lastAnchorRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  el.style.transform = 'none';
  el.style.visibility = 'hidden';
  el.style.display = 'block';
  const tipRect = el.getBoundingClientRect();
  const vw = window.innerWidth || 1200;
  const vh = window.innerHeight || 800;
  const clampH = (left: number) => Math.min(Math.max(left, VIEWPORT_PAD), Math.max(VIEWPORT_PAD, vw - tipRect.width - VIEWPORT_PAD));
  const clampV = (top: number) => Math.min(Math.max(top, VIEWPORT_PAD), Math.max(VIEWPORT_PAD, vh - tipRect.height - VIEWPORT_PAD));
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  let top = rect.bottom + TOOLTIP_GAP;
  let left = cx - tipRect.width / 2;

  if (side === 'top') {
    top = rect.top - TOOLTIP_GAP - tipRect.height;
    if (top < VIEWPORT_PAD) top = rect.bottom + TOOLTIP_GAP;
  } else if (side === 'bottom') {
    top = rect.bottom + TOOLTIP_GAP;
    if (top + tipRect.height > vh - VIEWPORT_PAD) top = rect.top - TOOLTIP_GAP - tipRect.height;
  } else if (side === 'left') {
    left = rect.left - TOOLTIP_GAP - tipRect.width;
    top = cy - tipRect.height / 2;
    if (left < VIEWPORT_PAD) left = rect.right + TOOLTIP_GAP;
  } else if (side === 'right') {
    left = rect.right + TOOLTIP_GAP;
    top = cy - tipRect.height / 2;
    if (left + tipRect.width > vw - VIEWPORT_PAD) left = rect.left - TOOLTIP_GAP - tipRect.width;
  }

  el.style.left = `${clampH(left)}px`;
  el.style.top = `${clampV(top)}px`;
  el.style.visibility = '';
  return true;
}

function readTargetTipText(target: HTMLElement, mode: 'qtip' | 'trunc' | 'tip'): string {
  if (mode === 'qtip') return (target.getAttribute('data-qtip') || '').trim();
  if (mode === 'tip') return (target.getAttribute('data-tip') || '').trim();
  return (target.getAttribute('data-trunc-tip') || '').trim();
}

function syncVisibleTip(): void {
  if (!activeTarget || !activeMode) return;
  if (!activeTarget.isConnected) {
    hideDelegatedTip();
    return;
  }
  const text = readTargetTipText(activeTarget, activeMode);
  if (!text || (activeMode === 'trunc' && !isTruncated(activeTarget))) {
    hideDelegatedTip();
    return;
  }
  if (!hostEl || hostEl.style.display === 'none') return;
  const textChanged = hostEl.textContent !== text;
  if (textChanged) {
    hostEl.textContent = text;
  }
  if (activeMode === 'qtip') {
    if (textChanged) positionByCursor(hostEl, pointerX, pointerY);
    return;
  }
  const nextSide = resolveAnchorSide(activeTarget, activeMode);
  const rect = activeTarget.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    hideDelegatedTip();
    return;
  }
  const rectMoved = !lastAnchorRect
    || Math.abs(rect.left - lastAnchorRect.left) >= 0.5
    || Math.abs(rect.top - lastAnchorRect.top) >= 0.5
    || Math.abs(rect.width - lastAnchorRect.width) >= 0.5
    || Math.abs(rect.height - lastAnchorRect.height) >= 0.5;
  if (textChanged || nextSide !== activeSide || rectMoved) {
    positionByAnchor(hostEl, activeTarget, nextSide);
  }
}

function startTargetWatch(target: HTMLElement): void {
  stopTargetWatch();
  if (typeof MutationObserver !== 'undefined') {
    targetObserver = new MutationObserver(() => {
      syncVisibleTip();
    });
    targetObserver.observe(target, {
      attributes: true,
      attributeFilter: ['data-qtip', 'data-trunc-tip', 'data-trunc-side', 'data-tip', 'data-tip-side'],
    });
  }
  // 仅在单个提示实际展开期间轻量巡检目标是否被卸载、移动或方向变更，闲置零开销
  connectCheckTimer = setInterval(() => {
    syncVisibleTip();
  }, 180);
}

function showForTarget(target: HTMLElement, mode: 'qtip' | 'trunc' | 'tip'): void {
  if (!target.isConnected) return;
  const text = readTargetTipText(target, mode);
  if (!text) return;
  if (mode === 'trunc' && !isTruncated(target)) return;

  claimActiveTooltip(hideDelegatedTip);
  activeTarget = target;
  activeMode = mode;
  activeSide = null;
  lastAnchorRect = null;
  const el = ensureHost();
  el.textContent = text;
  if (mode === 'qtip') {
    el.style.display = 'block';
    positionByCursor(el, pointerX, pointerY);
  } else {
    const side = resolveAnchorSide(target, mode);
    if (!positionByAnchor(el, target, side)) {
      hideDelegatedTip();
      return;
    }
  }
  startTargetWatch(target);
}

function findTipHost(node: EventTarget | null): { target: HTMLElement; mode: 'qtip' | 'trunc' | 'tip' } | null {
  if (!(node instanceof Element)) return null;
  const el = node.closest<HTMLElement>('[data-qtip], [data-trunc-tip], [data-tip]');
  if (!el) return null;
  const mode = el.hasAttribute('data-qtip')
    ? 'qtip'
    : el.hasAttribute('data-tip')
      ? 'tip'
      : 'trunc';
  return { target: el, mode };
}

/**
 * 安装全局委托式液态玻璃提示：
 * 让队列行 QueueTip 与列表截断文本 TruncateTip 彻底零 Hook / 零 Effect / 零额外 Portal 实例，
 * 滚动 500 首队列或 200 首热榜时不再高频挂载/卸载上百个 Tooltip 状态机。
 */
export function installDelegatedTooltips(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;

  document.addEventListener('pointerover', (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const found = findTipHost(e.target);
    if (!found) return;
    if (found.target === activeTarget) return;
    hideDelegatedTip();
    activeTarget = found.target;
    pointerX = e.clientX;
    pointerY = e.clientY;
    const delay = found.mode === 'qtip' ? 450 : 350;
    showTimer = setTimeout(() => {
      showTimer = null;
      if (activeTarget === found.target) {
        showForTarget(found.target, found.mode);
      }
    }, delay);
  }, { passive: true });

  document.addEventListener('pointermove', (e: PointerEvent) => {
    if (!activeTarget) return;
    pointerX = e.clientX;
    pointerY = e.clientY;
  }, { passive: true });

  document.addEventListener('pointerout', (e: PointerEvent) => {
    if (!activeTarget) return;
    const next = findTipHost(e.relatedTarget);
    if (next && next.target === activeTarget) return;
    hideDelegatedTip();
  }, { passive: true });

  document.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      const found = findTipHost(e.target);
      if (found && found.mode === 'trunc') {
        if (activeTarget === found.target && hostEl?.style.display === 'block') {
          hideDelegatedTip();
        } else {
          hideDelegatedTip();
          activeTarget = found.target;
          showForTarget(found.target, 'trunc');
        }
        return;
      }
    }
    if (activeTarget) hideDelegatedTip();
  }, { capture: true, passive: true });

  document.addEventListener('scroll', () => {
    if (activeTarget) hideDelegatedTip();
  }, { capture: true, passive: true });
}

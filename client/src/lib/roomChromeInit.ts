/**
 * 房间页顶底栏装饰初始化：
 * 与 liquidGlass.ts 保持一致，始终使用 GPU 硬件加速的原生 CSS backdrop-filter，
 * 不再挂载高开销 SVG feDisplacementMap（control-glass-svg-ok）与高频 ResizeObserver/MutationObserver 图像重生成。
 */
export function ensureRoomChromeInit(): () => void {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.remove('control-glass-svg-ok');
  }
  return () => {};
}

/** TV 模式保留独立初始化入口 */
export function ensureTvChromeInit() {
}

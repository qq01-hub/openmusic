import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Palette, RotateCcw, Sparkles, X } from 'lucide-react';
import Tooltip from './Tooltip';
import { useGlassSettingsStore } from '../stores/glassSettingsStore';
import { usePureModeStore } from '../stores/pureModeStore';
import {
  DEFAULT_THEME_COLOR,
  hexToThemeRgb,
  readRoomThemeColor,
  readRoomThemeMode,
  resetRoomThemeToCover,
  subscribeRoomThemeColor,
  themeRgbToHex,
  writeRoomThemeColor,
  type RoomThemeColorMode,
  type ThemeRgb,
} from '../lib/roomThemeColor';

interface HsvColor {
  h: number;
  s: number;
  v: number;
}

const WHEEL_SIZE = 220;

function rgbToHsv({ r, g, b }: ThemeRgb): HsvColor {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  let h = 0;
  if (delta) {
    if (max === red) h = 60 * (((green - blue) / delta) % 6);
    else if (max === green) h = 60 * ((blue - red) / delta + 2);
    else h = 60 * ((red - green) / delta + 4);
  }
  return {
    h: (h + 360) % 360,
    s: max === 0 ? 0 : delta / max,
    v: max,
  };
}

function hsvToRgb({ h, s, v }: HsvColor): ThemeRgb {
  const chroma = v * s;
  const section = h / 60;
  const x = chroma * (1 - Math.abs((section % 2) - 1));
  let red = 0;
  let green = 0;
  let blue = 0;
  if (section < 1) [red, green] = [chroma, x];
  else if (section < 2) [red, green] = [x, chroma];
  else if (section < 3) [green, blue] = [chroma, x];
  else if (section < 4) [green, blue] = [x, chroma];
  else if (section < 5) [red, blue] = [x, chroma];
  else [red, blue] = [chroma, x];
  const match = v - chroma;
  return {
    r: Math.round((red + match) * 255),
    g: Math.round((green + match) * 255),
    b: Math.round((blue + match) * 255),
  };
}

function drawColorWheel(canvas: HTMLCanvasElement, value: number) {
  const cssSize = WHEEL_SIZE;
  const dpr = window.devicePixelRatio || 1;
  const pixelSize = Math.round(cssSize * dpr);
  canvas.width = pixelSize;
  canvas.height = pixelSize;
  canvas.style.width = `${cssSize}px`;
  canvas.style.height = `${cssSize}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const radius = pixelSize / 2;
  const image = ctx.createImageData(pixelSize, pixelSize);
  const data = image.data;

  for (let y = 0; y < pixelSize; y += 1) {
    for (let x = 0; x < pixelSize; x += 1) {
      const dx = x + 0.5 - radius;
      const dy = y + 0.5 - radius;
      const distance = Math.hypot(dx, dy);
      const index = (y * pixelSize + x) * 4;
      if (distance > radius) {
        data[index + 3] = 0;
        continue;
      }
      const h = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
      const s = distance / radius;
      const { r, g, b } = hsvToRgb({ h, s, v: value });
      data[index] = r;
      data[index + 1] = g;
      data[index + 2] = b;
      data[index + 3] = 255;
    }
  }

  ctx.putImageData(image, 0, 0);
}

function RoomThemeColorPicker() {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [open, setOpen] = useState(false);
  const [panelPos, setPanelPos] = useState<{ top: number; left: number } | null>(null);
  const [mode, setMode] = useState<RoomThemeColorMode>(() => readRoomThemeMode());
  const [hsv, setHsv] = useState<HsvColor>(() => rgbToHsv(hexToThemeRgb(readRoomThemeColor())));

  useEffect(() => subscribeRoomThemeColor(() => {
    setMode(readRoomThemeMode());
    setHsv(rgbToHsv(hexToThemeRgb(readRoomThemeColor())));
  }), []);

  const rgb = hsvToRgb(hsv);
  const color = themeRgbToHex(rgb);

  const computePanelPos = useCallback(() => {
    const root = rootRef.current;
    if (!root) return null;
    const rect = root.getBoundingClientRect();
    const panelWidth = WHEEL_SIZE + 24;
    const margin = 8;
    const left = Math.max(margin, Math.min(rect.right - panelWidth, window.innerWidth - panelWidth - margin));
    const top = Math.max(margin, rect.bottom + 8);
    return { top, left };
  }, []);

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (rootRef.current?.contains(event.target) || panelRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const panelReady = Boolean(panelPos);
  useEffect(() => {
    if (!open || !panelReady || !canvasRef.current) return;
    drawColorWheel(canvasRef.current, 1);
  }, [open, panelReady]);

  useLayoutEffect(() => {
    if (!open) {
      setPanelPos(null);
      return;
    }
    const syncPosition = () => setPanelPos(computePanelPos());
    syncPosition();
    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && panelRef.current?.contains(event.target)) return;
      syncPosition();
    };
    window.addEventListener('resize', syncPosition);
    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener('resize', syncPosition);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open, computePanelPos]);

  const updateColor = (next: HsvColor) => {
    setMode('custom');
    setHsv(next);
    const hex = themeRgbToHex(hsvToRgb(next));
    writeRoomThemeColor(hex);
  };

  const handleEnableCoverSync = () => {
    resetRoomThemeToCover();
  };

  const handleLockCurrent = () => {
    writeRoomThemeColor(color);
  };

  const handleResetBrandRed = () => {
    updateColor(rgbToHsv(hexToThemeRgb(DEFAULT_THEME_COLOR)));
  };

  const updateFromWheel = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const radius = rect.width / 2;
    const dx = event.clientX - (rect.left + radius);
    const dy = event.clientY - (rect.top + radius);
    const distance = Math.min(Math.hypot(dx, dy), radius);
    const h = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
    updateColor({ ...hsv, h, s: distance / radius });
  };

  const handleWheelPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    updateFromWheel(event);
  };

  const handleWheelPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) updateFromWheel(event);
  };

  const handleWheelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const hueStep = event.shiftKey ? 10 : 2;
    let next = hsv;
    if (event.key === 'ArrowLeft') next = { ...hsv, h: (hsv.h - hueStep + 360) % 360 };
    else if (event.key === 'ArrowRight') next = { ...hsv, h: (hsv.h + hueStep) % 360 };
    else if (event.key === 'ArrowUp') next = { ...hsv, s: Math.min(1, hsv.s + 0.02) };
    else if (event.key === 'ArrowDown') next = { ...hsv, s: Math.max(0, hsv.s - 0.02) };
    else return;
    event.preventDefault();
    updateColor(next);
  };

  const markerAngle = ((hsv.h - 90) * Math.PI) / 180;
  const markerLeft = 50 + Math.cos(markerAngle) * hsv.s * 50;
  const markerTop = 50 + Math.sin(markerAngle) * hsv.s * 50;
  const brightHue = themeRgbToHex(hsvToRgb({ ...hsv, v: 1 }));
  const reducedGlass = useGlassSettingsStore((s) => s.reducedGlass);
  const systemReducedGlass = useGlassSettingsStore((s) => s.systemReducedGlass);
  const setReducedGlass = useGlassSettingsStore((s) => s.setReducedGlass);
  const pureMode = usePureModeStore((s) => s.enabled);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <Tooltip side="bottom" content={mode === 'cover' ? '跟随封面取色' : '自定义主题色'} disabled={open}>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className={`om-liquid-btn om-ico-btn flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs hover:bg-white/[0.1] min-[1200px]:px-3 ${
            open ? 'bg-white/[0.14] text-white' : 'text-white/65 hover:text-white'
          }`}
          aria-label="修改主题色"
          aria-expanded={open}
        >
          <span className="relative inline-flex items-center justify-center">
            <Palette className="om-ico om-ico--palette h-4 w-4 shrink-0" />
            <span
              aria-hidden="true"
              className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-1 ring-black/60 transition-colors duration-300"
              style={{ backgroundColor: color }}
            />
          </span>
          <span className="hidden min-[1200px]:inline">主题色</span>
        </button>
      </Tooltip>

      {open && panelPos && createPortal(
        <div
          ref={panelRef}
          className="om-glass-popover fixed z-[75] w-[calc(220px+1.5rem)] overflow-y-auto rounded-2xl border py-3"
          style={{
            top: panelPos.top,
            left: panelPos.left,
            maxHeight: `calc(100dvh - ${Math.round(panelPos.top) + 12}px)`,
          }}
        >
          <div className="mb-2.5 flex items-center justify-between px-3">
            <h2 className="text-sm font-medium text-white">房间主题色</h2>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="om-modal-close rounded-lg p-1.5 text-netease-muted hover:bg-white/10 hover:text-white"
              aria-label="关闭主题色设置"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mb-3 px-3">
            <div
              className="om-segmented"
              style={{ ['--seg-index' as string]: mode === 'custom' ? 1 : 0 }}
            >
              <span aria-hidden="true" className="om-segmented-lens" />
              <button
                type="button"
                onClick={handleEnableCoverSync}
                className={`om-segmented-btn inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium ${
                  mode === 'cover'
                    ? 'text-white'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                <Sparkles className="h-3 w-3" />
                <span>跟随封面</span>
              </button>
              <button
                type="button"
                onClick={handleLockCurrent}
                className={`om-segmented-btn inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium ${
                  mode === 'custom'
                    ? 'text-white'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                <span>锁定单色</span>
              </button>
            </div>
          </div>

          <div
            role="slider"
            tabIndex={0}
            aria-label="主题色圆盘"
            aria-valuetext={`RGB ${rgb.r}, ${rgb.g}, ${rgb.b}`}
            onPointerDown={handleWheelPointerDown}
            onPointerMove={handleWheelPointerMove}
            onKeyDown={handleWheelKeyDown}
            className="relative mx-auto cursor-crosshair outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            style={{ width: WHEEL_SIZE, height: WHEEL_SIZE, touchAction: 'none' }}
          >
            <canvas
              ref={canvasRef}
              className="block rounded-full"
              width={WHEEL_SIZE}
              height={WHEEL_SIZE}
            />
            <span
              className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_1px_5px_rgba(0,0,0,0.8)]"
              style={{ left: `${markerLeft}%`, top: `${markerTop}%`, backgroundColor: color }}
            />
          </div>

          <div className="mt-3 px-3">
            <div className="flex items-center gap-2.5">
              <span
                className="h-8 w-8 flex-shrink-0 rounded-lg border border-white/20 shadow transition-colors duration-300"
                style={{ backgroundColor: color }}
              />
              <div className="min-w-0 text-xs text-netease-muted">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono uppercase text-white">{color}</span>
                  {mode === 'cover' && (
                    <span className="rounded-full bg-white/[0.08] px-1.5 py-0.5 text-[10px] text-white/75">
                      随歌律动
                    </span>
                  )}
                </div>
                <span className="text-[11px]">RGB({rgb.r}, {rgb.g}, {rgb.b})</span>
              </div>
            </div>

            <label className="mt-3 block">
              <div className="mb-1.5 flex justify-between text-[11px] text-netease-muted">
                <span>亮度</span>
                <span>{Math.round(hsv.v * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round(hsv.v * 100)}
                onChange={(event) => updateColor({ ...hsv, v: Number(event.target.value) / 100 })}
                className="h-2 w-full cursor-pointer"
                style={{ accentColor: brightHue }}
                aria-label="主题色亮度"
              />
            </label>

            <button
              type="button"
              onClick={mode === 'custom' ? handleEnableCoverSync : handleResetBrandRed}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 py-2 text-xs text-netease-muted transition-colors hover:bg-white/5 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {mode === 'custom' ? '恢复跟随专辑封面' : '锁定经典红'}
            </button>

            <div className="mt-3 border-t border-white/10 pt-3">
              <div className="flex items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-white">减弱玻璃透明</p>
                  <p className="mt-0.5 text-[10px] leading-snug text-netease-muted">
                    {pureMode
                      ? '纯净模式已自动联动生效'
                      : systemReducedGlass
                        ? '已随系统降低透明度生效'
                        : '恢复经典磨砂样式，减轻透明感'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="减弱玻璃透明"
                  aria-checked={reducedGlass}
                  onClick={() => setReducedGlass(!reducedGlass)}
                  className={`om-toggle-switch relative h-5 w-9 flex-shrink-0 rounded-full transition-colors ${
                    reducedGlass ? 'bg-netease-red' : 'bg-white/20'
                  }`}
                >
                  <span
                    className={`om-liquid-switch-thumb absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow ${
                      reducedGlass ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

export default memo(RoomThemeColorPicker);

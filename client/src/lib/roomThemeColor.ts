const THEME_COLOR_KEY = 'openmusic:room-theme-color';
const THEME_MODE_KEY = 'openmusic:room-theme-mode';

export const DEFAULT_THEME_COLOR = '#ff4d55';

export type RoomThemeColorMode = 'cover' | 'custom';

export interface ThemeRgb {
  r: number;
  g: number;
  b: number;
}

const listeners = new Set<() => void>();
let dynamicCoverHex: string | null = null;

function notifyListeners(): void {
  listeners.forEach((listener) => listener());
}

export function subscribeRoomThemeColor(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function normalizeThemeColor(value: string): string | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
  return match ? `#${match[1].toLowerCase()}` : null;
}

export function hexToThemeRgb(hex: string): ThemeRgb {
  const normalized = normalizeThemeColor(hex) ?? DEFAULT_THEME_COLOR;
  const raw = normalized.slice(1);
  return {
    r: parseInt(raw.slice(0, 2), 16),
    g: parseInt(raw.slice(2, 4), 16),
    b: parseInt(raw.slice(4, 6), 16),
  };
}

export function themeRgbToHex({ r, g, b }: ThemeRgb): string {
  const toHex = (value: number) => Math.min(255, Math.max(0, Math.round(value))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** 与白色按比例混合，得到用于渐变的浅色变体 */
function lightenHex(hex: string, amount: number): string {
  const { r, g, b } = hexToThemeRgb(hex);
  const mix = (channel: number) => Math.round(channel + (255 - channel) * amount);
  const toHex = (channel: number) => mix(channel).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function readRoomThemeMode(): RoomThemeColorMode {
  try {
    const mode = localStorage.getItem(THEME_MODE_KEY);
    if (mode === 'cover' || mode === 'custom') return mode;
    const legacyCustom = localStorage.getItem(THEME_COLOR_KEY);
    if (legacyCustom && normalizeThemeColor(legacyCustom)) return 'custom';
  } catch {
    // localStorage may be unavailable.
  }
  return 'cover';
}

export function readCustomRoomThemeColor(): string {
  try {
    const stored = localStorage.getItem(THEME_COLOR_KEY);
    if (stored) {
      const normalized = normalizeThemeColor(stored);
      if (normalized) return normalized;
    }
  } catch {
    // localStorage may be unavailable.
  }
  return DEFAULT_THEME_COLOR;
}

export function readRoomThemeColor(): string {
  if (readRoomThemeMode() === 'cover') {
    return dynamicCoverHex ?? DEFAULT_THEME_COLOR;
  }
  return readCustomRoomThemeColor();
}

export function writeRoomThemeColor(hex: string): void {
  const normalized = normalizeThemeColor(hex) ?? DEFAULT_THEME_COLOR;
  try {
    localStorage.setItem(THEME_MODE_KEY, 'custom');
    localStorage.setItem(THEME_COLOR_KEY, normalized);
  } catch {
    // localStorage may be unavailable.
  }
  applyRoomThemeColor(normalized);
  notifyListeners();
}

export function resetRoomThemeToCover(): void {
  try {
    localStorage.setItem(THEME_MODE_KEY, 'cover');
    localStorage.removeItem(THEME_COLOR_KEY);
  } catch {
    // localStorage may be unavailable.
  }
  applyRoomThemeColor(dynamicCoverHex ?? DEFAULT_THEME_COLOR);
  notifyListeners();
}

export function setDynamicCoverThemeColor(hex: string | null): void {
  const next = hex ? normalizeThemeColor(hex) : null;
  if (dynamicCoverHex === next) return;
  dynamicCoverHex = next;
  if (readRoomThemeMode() === 'cover') {
    applyRoomThemeColor(dynamicCoverHex ?? DEFAULT_THEME_COLOR);
  }
  notifyListeners();
}

export function getDynamicCoverThemeColor(): string | null {
  return dynamicCoverHex;
}

export function applyRoomThemeColor(hex: string): void {
  if (typeof document === 'undefined') return;
  const normalized = normalizeThemeColor(hex) ?? DEFAULT_THEME_COLOR;
  const { r, g, b } = hexToThemeRgb(normalized);
  const root = document.documentElement;
  root.style.setProperty('--om-accent', normalized);
  root.style.setProperty('--om-accent-rgb', `${r} ${g} ${b}`);
  root.style.setProperty('--om-accent-soft', lightenHex(normalized, 0.35));
}

/** 启动时恢复缓存的主题色 */
export function applyStoredRoomThemeColor(): void {
  document.documentElement.removeAttribute('data-room-theme');
  try {
    localStorage.removeItem('openmusic:room-theme-style');
  } catch {
    // localStorage may be unavailable.
  }
  applyRoomThemeColor(readRoomThemeColor());
}

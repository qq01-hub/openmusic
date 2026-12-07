import { create } from 'zustand';
import { usePureModeStore } from './pureModeStore';

export const REDUCED_GLASS_STORAGE_KEY = 'openmusic:reduced-glass-transparency';

export function readReducedGlassTransparency(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(REDUCED_GLASS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeReducedGlassTransparency(enabled: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (enabled) {
      localStorage.setItem(REDUCED_GLASS_STORAGE_KEY, '1');
    } else {
      localStorage.removeItem(REDUCED_GLASS_STORAGE_KEY);
    }
  } catch {
    // localStorage may be unavailable in private browsing.
  }
}

export function readSystemReducedTransparency(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
  } catch {
    return false;
  }
}

export interface GlassSettingsState {
  /** 用户在设置中手动开启的「减弱玻璃透明」 */
  reducedGlass: boolean;
  /** 系统级 prefers-reduced-transparency 状态 */
  systemReducedGlass: boolean;
  setReducedGlass: (enabled: boolean) => void;
  setSystemReducedGlass: (enabled: boolean) => void;
}

export function isEffectiveReducedGlass(state?: Pick<GlassSettingsState, 'reducedGlass' | 'systemReducedGlass'>, pureMode?: boolean): boolean {
  const current = state ?? useGlassSettingsStore.getState();
  const isPure = pureMode ?? usePureModeStore.getState().enabled;
  return Boolean(current.reducedGlass || current.systemReducedGlass || isPure);
}

export function syncLiquidGlassRootClasses(): boolean {
  const pureMode = usePureModeStore.getState().enabled;
  const effectiveReduced = isEffectiveReducedGlass(undefined, pureMode);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.toggle('om-glass-reduced', effectiveReduced);
    root.classList.toggle('om-pure-mode', pureMode);
    if (effectiveReduced) {
      document.querySelectorAll<HTMLElement>('[data-lg-hover="1"]').forEach((el) => {
        el.removeAttribute('data-lg-hover');
      });
    }
  }
  return effectiveReduced;
}

export const useGlassSettingsStore = create<GlassSettingsState>((set) => ({
  reducedGlass: readReducedGlassTransparency(),
  systemReducedGlass: readSystemReducedTransparency(),
  setReducedGlass: (enabled) => {
    writeReducedGlassTransparency(enabled);
    set({ reducedGlass: enabled });
    syncLiquidGlassRootClasses();
  },
  setSystemReducedGlass: (enabled) => {
    set({ systemReducedGlass: enabled });
    syncLiquidGlassRootClasses();
  },
}));

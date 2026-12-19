import type { PlayMode } from './playMode';

export type ElectronLyricsPlayMode = PlayMode;

export interface ElectronLyricsPayload {
  title: string;
  artist: string;
  source: string;
  pic?: string;
  activeText: string;
  translation?: string;
  nextText?: string;
  /** 当前句逐字/平滑进度（0 ~ 1），用于 TaskbarLyrics 卡拉OK扫光 */
  progress?: number | null;
  isPlaying?: boolean;
  elapsedSec?: number;
  durationSec?: number;
  favorited?: boolean;
  playMode?: ElectronLyricsPlayMode;
  canPause?: boolean;
  canSkip?: boolean;
  canSeek?: boolean;
  canChangeMode?: boolean;
}

export interface ElectronLyricsPulsePayload {
  kind: 'like' | 'favorite' | 'coincidence' | 'info';
  text: string;
}

export interface ElectronLyricsActionPayload {
  type: 'open-app' | 'toggle-play' | 'prev' | 'next' | 'seek' | 'toggle-favorite' | 'cycle-play-mode';
  timeSec?: number;
}

export interface ElectronOAuthCallbackPayload {
  provider: 'github' | 'linuxdo';
  ticket: string;
  purpose?: 'account-login' | 'account-bind' | 'bind' | 'recover';
}

export interface ElectronLyricsAPI {
  openLyrics: () => Promise<void>;
  closeLyrics: () => Promise<void>;
  isLyricsOpen?: () => Promise<boolean>;
  updateLyrics: (payload: ElectronLyricsPayload) => void;
  sendLyricsPulse?: (payload: ElectronLyricsPulsePayload) => void;
  onLyricsOpened?: (listener: () => void) => () => void;
  onLyricsClosed?: (listener: () => void) => () => void;
  onGlobalToggleFavorite?: (listener: () => void) => () => void;
  onLyricsAction?: (listener: (action: ElectronLyricsActionPayload) => void) => () => void;
  onWindowVisibilityChange?: (listener: (visible: boolean) => void) => () => void;
  openExternal?: (url: string) => Promise<boolean>;
  consumePendingOAuthCallback?: () => Promise<ElectronOAuthCallbackPayload | null>;
  onOAuthCallback?: (listener: (payload: ElectronOAuthCallbackPayload) => void) => () => void;
}

export function isElectronRenderer(value: unknown = typeof window !== 'undefined' ? window : undefined): boolean {
  if (!value || typeof value !== 'object') return false;
  const api = (value as { electronAPI?: Partial<ElectronLyricsAPI> }).electronAPI;
  return typeof api?.openLyrics === 'function'
    && typeof api?.closeLyrics === 'function'
    && typeof api?.updateLyrics === 'function';
}

function isSafeLyricsImageUrl(value: string): boolean {
  try {
    const parsed = new URL(value, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function createElectronLyricsPayload(payload: ElectronLyricsPayload): ElectronLyricsPayload {
  const rawProgress = payload.progress;
  const progress = typeof rawProgress === 'number' && Number.isFinite(rawProgress)
    ? Math.max(0, Math.min(1, Math.round(rawProgress * 1000) / 1000))
    : undefined;
  const clampSec = (val: number | undefined) => (
    typeof val === 'number' && Number.isFinite(val) && val >= 0
      ? Math.min(86400, Math.round(val * 10) / 10)
      : undefined
  );
  const elapsedSec = clampSec(payload.elapsedSec);
  const durationSec = clampSec(payload.durationSec);
  return {
    title: String(payload.title || '').slice(0, 160),
    artist: String(payload.artist || '').slice(0, 160),
    source: String(payload.source || '').slice(0, 32),
    ...(payload.pic && isSafeLyricsImageUrl(payload.pic) ? { pic: String(payload.pic).slice(0, 2048) } : {}),
    activeText: String(payload.activeText || '').slice(0, 500),
    ...(payload.translation ? { translation: String(payload.translation).slice(0, 500) } : {}),
    ...(payload.nextText ? { nextText: String(payload.nextText).slice(0, 500) } : {}),
    ...(progress !== undefined ? { progress } : {}),
    ...(typeof payload.isPlaying === 'boolean' ? { isPlaying: payload.isPlaying } : {}),
    ...(elapsedSec !== undefined ? { elapsedSec } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
    ...(typeof payload.favorited === 'boolean' ? { favorited: payload.favorited } : {}),
    ...(payload.playMode ? { playMode: payload.playMode } : {}),
    ...(typeof payload.canPause === 'boolean' ? { canPause: payload.canPause } : {}),
    ...(typeof payload.canSkip === 'boolean' ? { canSkip: payload.canSkip } : {}),
    ...(typeof payload.canSeek === 'boolean' ? { canSeek: payload.canSeek } : {}),
    ...(typeof payload.canChangeMode === 'boolean' ? { canChangeMode: payload.canChangeMode } : {}),
  };
}

declare global {
  interface Window {
    electronAPI?: ElectronLyricsAPI;
  }
}

import type { HotRankSource } from '../api/music/toplist';

export const HOT_RANK_SOURCE_STORAGE_KEY = 'openmusic:hot-rank-source';

export function readStoredHotRankSource(storage?: Pick<Storage, 'getItem'> | null): HotRankSource {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    const v = store?.getItem(HOT_RANK_SOURCE_STORAGE_KEY);
    if (v === 'platform' || v === 'netease' || v === 'highlights') return v;
  } catch {
    // private mode
  }
  return 'netease';
}

export function writeStoredHotRankSource(
  source: HotRankSource,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    store?.setItem(HOT_RANK_SOURCE_STORAGE_KEY, source);
  } catch {
    // private mode
  }
}

/**
 * 在不破坏用户已保存偏好的前提下，推导当前可展示的热榜数据源：
 * - 进房首帧音源列表尚未拉回、或重连期间 roomId 暂空时，仅临时降级视图，绝不覆盖用户偏好；
 * - 一旦 neteaseEnabled / roomId 就绪，自动回到用户记录的「网易 / 平台 / 本房精选」。
 */
export function resolveEffectiveHotRankSource(
  preferred: HotRankSource,
  options: { neteaseEnabled: boolean; hasRoom: boolean },
): HotRankSource {
  if (preferred === 'highlights') {
    if (options.hasRoom) return 'highlights';
    return options.neteaseEnabled ? 'netease' : 'platform';
  }
  if (preferred === 'netease') {
    return options.neteaseEnabled ? 'netease' : 'platform';
  }
  return 'platform';
}

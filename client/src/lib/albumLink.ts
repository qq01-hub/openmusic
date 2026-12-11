import type { AlbumPlatform } from '../api/music/album';
import { extractMusicShareUrl } from './playlistLink';

/**
 * 判断搜索框输入是否为网易云 / QQ / 酷狗 / 汽水的「专辑」分享链接或文案。
 * 只识别明确的专辑链接，避免劫持歌曲或歌单搜索。
 */
export function detectAlbumLink(input: string): AlbumPlatform | null {
  const text = String(input || '').trim();
  if (!text) return null;
  const url = extractMusicShareUrl(text);
  if (!/^https?:\/\//i.test(url)) return null;

  if (/music\.163\.com/i.test(url) && /(?:\/|#\/)album(?:\/|\?)/i.test(url)) {
    return 'netease';
  }
  if (/\.qq\.com/i.test(url) && (/\/albumDetail\//i.test(url) || /\/details\/album/i.test(url) || /\/album\/[A-Za-z0-9]+/i.test(url) || /[?&](?:albummid|albumMid|albumid|albumId)=/i.test(url))) {
    return 'qq';
  }
  if (/kugou\.com/i.test(url) && /\/album\/(?:info\/)?\d+/i.test(url)) {
    return 'kugou';
  }
  if (/(?:qishui\.|luna\.|douyin\.)/i.test(url) && /(?:\/album[/_-]|[?&]album_id=)/i.test(url)) {
    return 'qishui';
  }
  return null;
}

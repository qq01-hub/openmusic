import { favoriteSongKey } from './favoritesSync.js';
import { normalizeArtistTokens } from './roomBlend.js';

/**
 * 纯集合算法计算大厅房间与当前已登录用户的口味匹配度（0 Token）。
 * 隐私边界：仅对未上锁、无密码的公开房间计算；密码房/锁房直接返回 null。
 */
export function computeRoomTasteMatch(viewerProfile, roomContext) {
  if (!viewerProfile || viewerProfile.songCount <= 0) return null;
  if (!roomContext || !roomContext.isPublicOpen) return null;

  const viewerSongs = viewerProfile.songKeys;
  const viewerArtists = viewerProfile.artistTokens;
  if (!viewerSongs?.size && !viewerArtists?.size) return null;

  const currentSong = roomContext.currentSong || null;
  const currentKey = currentSong ? favoriteSongKey(currentSong) : '';
  const currentArtistTokens = currentSong ? normalizeArtistTokens(currentSong.artist) : [];

  const currentSongHit = Boolean(currentKey && viewerSongs.has(currentKey));
  const currentArtistHit = !currentSongHit && currentArtistTokens.some((token) => viewerArtists.has(token));

  const queue = Array.isArray(roomContext.queue) ? roomContext.queue.slice(0, 15) : [];
  let queueSongHits = 0;
  let queueArtistHits = 0;
  for (const song of queue) {
    const key = favoriteSongKey(song);
    if (key && viewerSongs.has(key)) {
      queueSongHits += 1;
    } else if (normalizeArtistTokens(song?.artist).some((token) => viewerArtists.has(token))) {
      queueArtistHits += 1;
    }
  }

  // 聚合在房其他在线成员的收藏口味摘要（仅用集合交集，绝不暴露个人明细）
  const roomMemberSongs = new Set();
  const roomMemberArtists = new Set();
  for (const profile of Array.isArray(roomContext.memberProfiles) ? roomContext.memberProfiles : []) {
    if (!profile) continue;
    for (const key of profile.songKeys || []) roomMemberSongs.add(key);
    for (const token of profile.artistTokens || []) roomMemberArtists.add(token);
  }

  let sharedSongsWithMembers = 0;
  if (roomMemberSongs.size > 0 && viewerSongs.size > 0) {
    const [smaller, larger] = viewerSongs.size <= roomMemberSongs.size
      ? [viewerSongs, roomMemberSongs]
      : [roomMemberSongs, viewerSongs];
    for (const key of smaller) {
      if (larger.has(key)) sharedSongsWithMembers += 1;
    }
  }

  let sharedArtistsWithMembers = 0;
  if (roomMemberArtists.size > 0 && viewerArtists.size > 0) {
    const [smaller, larger] = viewerArtists.size <= roomMemberArtists.size
      ? [viewerArtists, roomMemberArtists]
      : [roomMemberArtists, viewerArtists];
    for (const token of smaller) {
      if (larger.has(token)) sharedArtistsWithMembers += 1;
    }
  }

  const artistDenom = Math.max(1, Math.min(viewerArtists.size, roomMemberArtists.size || viewerArtists.size));
  const songDenom = Math.max(1, Math.min(viewerSongs.size, roomMemberSongs.size || viewerSongs.size));
  const memberArtistRatio = roomMemberArtists.size > 0 ? sharedArtistsWithMembers / artistDenom : 0;
  const memberSongRatio = roomMemberSongs.size > 0 ? sharedSongsWithMembers / songDenom : 0;

  // 综合计算 0-98 匹配分
  let rawScore = 0;
  if (currentSongHit) rawScore += 74;
  else if (currentArtistHit) rawScore += 56;
  rawScore += Math.min(24, queueSongHits * 10 + queueArtistHits * 5);
  rawScore += Math.min(48, Math.round(memberSongRatio * 55 + memberArtistRatio * 42));
  if (sharedSongsWithMembers >= 3) rawScore += 8;
  else if (sharedSongsWithMembers >= 1) rawScore += 4;

  const score = Math.min(98, Math.max(0, Math.round(rawScore)));

  if (currentSongHit) {
    return { score: Math.max(82, score), reason: '正在放你的收藏', highlight: 'song' };
  }
  if (currentArtistHit) {
    return { score: Math.max(66, score), reason: '正在放你收藏的歌手', highlight: 'artist' };
  }
  if (queueSongHits > 0) {
    return { score: Math.max(58, score), reason: `待播里有 ${queueSongHits} 首你的收藏`, highlight: 'song' };
  }
  if (score >= 30 && (sharedSongsWithMembers > 0 || sharedArtistsWithMembers >= 2 || queueArtistHits > 0)) {
    return { score, reason: `口味重合 ${score}%`, highlight: 'taste' };
  }
  return null;
}

export function computeRandomMatchTasteBoost(tasteMatch) {
  const score = Number(tasteMatch?.score) || 0;
  if (score >= 80) return 36;
  if (score >= 60) return 24;
  if (score >= 40) return 14;
  if (score >= 30) return 8;
  return 0;
}

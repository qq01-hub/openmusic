const rootEl = document.getElementById('root');
const coverImg = document.getElementById('cover-img');
const coverFallback = document.getElementById('cover-fallback');
const titleEl = document.getElementById('title-text');
const artistEl = document.getElementById('artist-text');
const sourceRowEl = document.getElementById('source-row');
const sourceBadgeEl = document.getElementById('source-badge');
const sourceTextEl = document.getElementById('source-text');
const btnPrev = document.getElementById('btn-prev');
const btnPlay = document.getElementById('btn-play');
const btnNext = document.getElementById('btn-next');
const iconPlay = document.getElementById('icon-play');
const iconPause = document.getElementById('icon-pause');
const seekBar = document.getElementById('seek-bar');
const seekFill = document.getElementById('seek-fill');
const seekThumb = document.getElementById('seek-thumb');
const elapsedEl = document.getElementById('elapsed-text');
const durationEl = document.getElementById('duration-text');
const railMode = document.getElementById('rail-mode');
const railFav = document.getElementById('rail-fav');
const railOrder = document.getElementById('rail-order');
const orderSvg = document.getElementById('order-svg');
const railLock = document.getElementById('rail-lock');
const lockSvg = document.getElementById('lock-svg');
const railSettings = document.getElementById('rail-settings');

let loadedCover = '';
let state = {
  title: 'OpenMusic',
  artist: '',
  source: '',
  pic: '',
  isPlaying: false,
  elapsedSec: 0,
  durationSec: 0,
  favorited: false,
  playMode: 'order',
  canPause: true,
  canSkip: true,
  canSeek: false,
  canChangeMode: true,
};

function formatSec(sec) {
  const n = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const m = Math.floor(n / 60);
  const s = n % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function resolvePlatformInfo(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s.includes('netease') || s.includes('网易') || s === 'wy') {
    return { key: 'netease', glyph: '♪', label: '网易云音乐' };
  }
  if (s.includes('qq') || s.includes('tencent') || s.includes('企鹅')) {
    return { key: 'qq', glyph: 'Q', label: 'QQ音乐' };
  }
  if (s.includes('bili') || s.includes('哔哩') || s.includes('b站')) {
    return { key: 'bilibili', glyph: 'B', label: '哔哩哔哩' };
  }
  if (s.includes('kugou') || s.includes('酷狗')) {
    return { key: 'kugou', glyph: 'K', label: '酷狗音乐' };
  }
  if (s.includes('migu') || s.includes('咪咕')) {
    return { key: 'migu', glyph: 'M', label: '咪咕音乐' };
  }
  return { key: 'other', glyph: '♫', label: String(raw).trim() };
}

const PLAY_MODE_LABELS = {
  order: '顺序播放',
  shuffle: '随机播放',
  'user-round-robin': '按用户轮流播放',
  'favorite-shuffle': '随机播放收藏列表',
  'room-blend': '全房合拍',
  'artist-shuffle': '歌手随机',
  'loop-one': '单曲循环',
  'loop-all': '列表循环',
  'shuffle-loop': '列表内随机',
};

function renderOrderIcon(mode) {
  if (!orderSvg) return;
  const label = PLAY_MODE_LABELS[mode] || '顺序播放';
  railOrder.title = `当前：${label}（点击切换播放顺序）`;
  if (mode === 'loop-one') {
    orderSvg.innerHTML = '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1v4"/>';
    return;
  }
  if (mode === 'shuffle' || mode === 'artist-shuffle' || mode === 'favorite-shuffle' || mode === 'shuffle-loop') {
    orderSvg.innerHTML = '<path d="m18 14 4 4-4 4"/><path d="m18 2 4 4-4 4"/><path d="M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-8.6a4 4 0 0 1 3.3-1.7H22"/><path d="M2 6h1.972a4 4 0 0 1 3.6 2.2"/><path d="M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45"/>';
    return;
  }
  orderSvg.innerHTML = '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>';
}

function render() {
  const hasSong = Boolean(state.title && state.title !== 'OpenMusic' && state.title !== '暂无播放歌曲');
  titleEl.textContent = hasSong ? state.title : '暂无播放歌曲';
  artistEl.textContent = hasSong ? (state.artist || '未知歌手') : '在 OpenMusic 房间点歌后自动同步';

  const platform = hasSong ? resolvePlatformInfo(state.source) : null;
  if (platform) {
    sourceRowEl.hidden = false;
    sourceBadgeEl.dataset.platform = platform.key;
    sourceBadgeEl.textContent = platform.glyph;
    sourceTextEl.textContent = platform.label;
  } else {
    sourceRowEl.hidden = true;
  }

  if (state.pic && hasSong) {
    if (loadedCover !== state.pic) {
      loadedCover = state.pic;
      coverImg.src = state.pic;
    }
  } else {
    loadedCover = '';
    coverImg.hidden = true;
    coverFallback.hidden = false;
  }

  const playing = Boolean(state.isPlaying && hasSong);
  iconPlay.toggleAttribute('hidden', playing);
  iconPause.toggleAttribute('hidden', !playing);

  btnPlay.disabled = !hasSong;
  btnPrev.disabled = !hasSong || !state.canSeek;
  btnNext.disabled = !hasSong;
  railFav.disabled = !hasSong;
  railFav.classList.toggle('is-favorited', Boolean(state.favorited && hasSong));

  const dur = Number.isFinite(state.durationSec) && state.durationSec > 0 ? state.durationSec : 0;
  const cur = dur > 0 ? Math.max(0, Math.min(dur, state.elapsedSec || 0)) : Math.max(0, state.elapsedSec || 0);
  const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
  seekFill.style.width = `${pct.toFixed(2)}%`;
  seekThumb.style.left = `${pct.toFixed(2)}%`;
  seekBar.setAttribute('aria-valuenow', String(Math.round(pct)));
  seekBar.classList.toggle('is-disabled', !hasSong || !state.canSeek || dur <= 0);
  elapsedEl.textContent = formatSec(cur);
  durationEl.textContent = formatSec(dur);

  renderOrderIcon(state.playMode);
}

coverImg.addEventListener('load', () => {
  if (loadedCover) {
    coverImg.hidden = false;
    coverFallback.hidden = true;
  }
});
coverImg.addEventListener('error', () => {
  loadedCover = '';
  coverImg.hidden = true;
  coverFallback.hidden = false;
});

btnPrev.addEventListener('click', () => window.lyricsAPI.sendAction({ type: 'prev' }));
btnPlay.addEventListener('click', () => window.lyricsAPI.sendAction({ type: 'toggle-play' }));
btnNext.addEventListener('click', () => window.lyricsAPI.sendAction({ type: 'next' }));

seekBar.addEventListener('click', (event) => {
  const dur = Number(state.durationSec);
  if (!state.canSeek || !Number.isFinite(dur) || dur <= 0) return;
  const rect = seekBar.getBoundingClientRect();
  if (rect.width <= 0) return;
  const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  window.lyricsAPI.sendAction({ type: 'seek', timeSec: Math.round(ratio * dur * 10) / 10 });
});

railMode.addEventListener('click', () => void window.lyricsAPI.toggleMode());
railMode.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  window.lyricsAPI.sendAction({ type: 'open-app' });
});
railFav.addEventListener('click', () => window.lyricsAPI.sendAction({ type: 'toggle-favorite' }));
railOrder.addEventListener('click', () => window.lyricsAPI.sendAction({ type: 'cycle-play-mode' }));
railLock?.addEventListener('click', () => void window.lyricsAPI.toggleLock());
railSettings.addEventListener('click', () => void window.lyricsAPI.openSettings());

function renderLockState(locked) {
  if (!railLock || !lockSvg) return;
  const isLocked = Boolean(locked);
  railLock.classList.toggle('is-locked-active', isLocked);
  railLock.title = isLocked
    ? '已开启锁定穿透：点击解锁 (Alt+Shift+K)'
    : '锁定歌词位置并开启鼠标穿透 (Alt+Shift+K)';
  lockSvg.innerHTML = isLocked
    ? '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'
    : '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>';
}

window.lyricsAPI.onLockUpdate?.(renderLockState);
void window.lyricsAPI.getLocked?.().then(renderLockState);

window.lyricsAPI.onUpdate((payload) => {
  if (!payload) return;
  state = { ...state, ...payload };
  render();
});

window.lyricsAPI.onStyleUpdate((style) => {
  if (!style) return;
  const light = style.theme === 'light' || (style.theme === 'auto' && style.systemDark === false);
  rootEl.classList.toggle('theme-light', light);
  rootEl.classList.toggle('theme-dark', !light);
});

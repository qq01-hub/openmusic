const activeTextEl = document.querySelector('#active-text');
const sublineEl = document.querySelector('#subline');
const coverWrapEl = document.querySelector('#cover-wrap');
const coverEl = document.querySelector('#cover');
const coverFallbackEl = document.querySelector('#cover-fallback');
const pulseEl = document.querySelector('#pulse');
const shell = document.querySelector('.lyrics-shell');
const stage = document.querySelector('#stage');
const dragGrip = document.querySelector('#drag-grip');

const deckTitleEl = document.querySelector('#deck-title');
const deckSubEl = document.querySelector('#deck-sub');
const flPrev = document.querySelector('#fl-prev');
const flPlay = document.querySelector('#fl-play');
const flNext = document.querySelector('#fl-next');
const flIconPlay = document.querySelector('#fl-icon-play');
const flIconPause = document.querySelector('#fl-icon-pause');
const flSeek = document.querySelector('#fl-seek');
const flSeekFill = document.querySelector('#fl-seek-fill');
const flSeekThumb = document.querySelector('#fl-seek-thumb');
const flElapsed = document.querySelector('#fl-elapsed');
const flDuration = document.querySelector('#fl-duration');

const modeToggle = document.querySelector('#mode-toggle');
const flFav = document.querySelector('#fl-fav');
const flOrder = document.querySelector('#fl-order');
const flOrderSvg = document.querySelector('#fl-order-svg');
const flLock = document.querySelector('#fl-lock');
const settingsBtn = document.querySelector('#settings');
const lockedUnlockBtn = document.querySelector('#locked-unlock');
const lockedControlBtn = document.querySelector('#locked-control');
const lockedSettingsBtn = document.querySelector('#locked-settings');

let dragging = false;
let pulseHideTimer = null;
let pulseResetTimer = null;
let currentStyle = {
  mode: 'taskbar',
  align: 'left',
  theme: 'auto',
  subLineMode: 'auto',
  showCover: true,
  karaokeSweep: true,
  activeColor: '#ffffff',
  activeFontSize: 14,
  translationColor: '#cbd5e1',
  translationFontSize: 12,
  systemDark: true,
};
let currentPayload = {
  title: 'OpenMusic',
  artist: '',
  source: '',
  pic: '',
  activeText: '暂无歌词',
  translation: '',
  nextText: '',
  progress: null,
  isPlaying: false,
  elapsedSec: 0,
  durationSec: 0,
  favorited: false,
  playMode: 'order',
  canPause: true,
  canSkip: true,
  canSeek: false,
};
let loadedCoverSrc = '';

const lightMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

function formatSec(sec) {
  const n = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const m = Math.floor(n / 60);
  const s = n % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function resolveSourceLabel(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('netease') || s.includes('网易') || s === 'wy') return '网易云音乐';
  if (s.includes('qq') || s.includes('tencent') || s.includes('企鹅')) return 'QQ音乐';
  if (s.includes('bili') || s.includes('哔哩') || s.includes('b站')) return '哔哩哔哩';
  if (s.includes('kugou') || s.includes('酷狗')) return '酷狗音乐';
  if (s.includes('migu') || s.includes('咪咕')) return '咪咕音乐';
  return String(raw).trim();
}

function isLightThemeActive(style) {
  if (style.theme === 'light') return true;
  if (style.theme === 'dark') return false;
  if (typeof style.systemDark === 'boolean') return !style.systemDark;
  return Boolean(lightMedia?.matches);
}

function resolveDisplayColors(style, light) {
  let activeColor = style.activeColor || '#f6f7f8';
  let subColor = style.translationColor || '#a9adb5';
  if (light) {
    if (activeColor.toLowerCase() === '#ffffff' || activeColor.toLowerCase() === '#f6f7f8') activeColor = '#181a1f';
    if (['#cbd5e1', '#ffffff', '#a9adb5'].includes(subColor.toLowerCase())) subColor = '#475569';
  }
  return { activeColor, subColor };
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
  if (!flOrderSvg || !flOrder) return;
  const label = PLAY_MODE_LABELS[mode] || '顺序播放';
  flOrder.title = `当前：${label}（点击切换播放顺序）`;
  if (mode === 'loop-one') {
    flOrderSvg.innerHTML = '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1v4"/>';
    return;
  }
  if (mode === 'shuffle' || mode === 'artist-shuffle' || mode === 'favorite-shuffle' || mode === 'shuffle-loop') {
    flOrderSvg.innerHTML = '<path d="m18 14 4 4-4 4"/><path d="m18 2 4 4-4 4"/><path d="M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-8.6a4 4 0 0 1 3.3-1.7H22"/><path d="M2 6h1.972a4 4 0 0 1 3.6 2.2"/><path d="M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45"/>';
    return;
  }
  flOrderSvg.innerHTML = '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>';
}

function applyStyle(style) {
  if (!style) return;
  currentStyle = { ...currentStyle, ...style };
  const root = document.documentElement;
  const light = isLightThemeActive(currentStyle);
  const { activeColor, subColor } = resolveDisplayColors(currentStyle, light);

  root.style.setProperty('--active-color', activeColor);
  root.style.setProperty('--active-size', `${currentStyle.activeFontSize}px`);
  root.style.setProperty('--translation-color', subColor);
  root.style.setProperty('--translation-size', `${currentStyle.translationFontSize}px`);

  const isTaskbar = currentStyle.mode !== 'floating';
  shell.classList.toggle('is-taskbar', isTaskbar);
  shell.classList.toggle('is-floating', !isTaskbar);
  shell.classList.toggle('theme-light', light);
  shell.classList.toggle('theme-dark', !light);

  shell.classList.remove('align-left', 'align-center', 'align-right');
  const align = currentStyle.align === 'center' || currentStyle.align === 'right' ? currentStyle.align : 'left';
  shell.classList.add(`align-${align}`);

  renderContent();
}

function resolveSublineText(payload, style) {
  const mode = style.subLineMode || 'auto';
  if (mode === 'off') return '';
  const trans = (payload.translation || '').trim();
  const next = (payload.nextText || '').trim();
  if (mode === 'translation') return trans;
  if (mode === 'next') return next;
  if (trans) return trans;
  if (next && next !== payload.activeText) return next;
  if (payload.artist && payload.title && payload.title !== 'OpenMusic') {
    return `${payload.artist} - ${payload.title}`;
  }
  return '';
}

function syncCover(picUrl, showCover) {
  if (!coverWrapEl || !coverEl) return;
  if (!showCover) {
    coverWrapEl.hidden = true;
    return;
  }
  coverWrapEl.hidden = false;
  if (!picUrl) {
    loadedCoverSrc = '';
    coverEl.hidden = true;
    if (coverFallbackEl) coverFallbackEl.hidden = false;
    return;
  }
  if (loadedCoverSrc === picUrl) return;
  loadedCoverSrc = picUrl;
  coverEl.src = picUrl;
}

if (coverEl) {
  coverEl.addEventListener('load', () => {
    if (loadedCoverSrc) {
      coverEl.hidden = false;
      if (coverFallbackEl) coverFallbackEl.hidden = true;
    }
  });
  coverEl.addEventListener('error', () => {
    loadedCoverSrc = '';
    coverEl.hidden = true;
    if (coverFallbackEl) coverFallbackEl.hidden = false;
  });
}

function renderContent() {
  const activeStr = currentPayload.activeText || '暂无歌词';
  if (activeTextEl.textContent !== activeStr) {
    activeTextEl.textContent = activeStr;
  }

  const subStr = resolveSublineText(currentPayload, currentStyle);
  if (sublineEl.textContent !== subStr) {
    sublineEl.textContent = subStr;
  }
  sublineEl.hidden = !subStr;
  shell.classList.toggle('has-translation', Boolean(subStr));

  const hasProgress = currentStyle.karaokeSweep !== false
    && typeof currentPayload.progress === 'number'
    && Number.isFinite(currentPayload.progress);
  shell.classList.toggle('has-sweep', hasProgress);
  if (hasProgress) {
    const pct = Math.max(0, Math.min(100, currentPayload.progress * 100));
    document.documentElement.style.setProperty('--sweep-pct', `${pct.toFixed(1)}%`);
  }

  syncCover(currentPayload.pic, currentStyle.showCover !== false);

  // 同步独立悬浮窗下半部分播放控制栏与右侧毛玻璃胶囊状态
  const hasSong = Boolean(currentPayload.title && currentPayload.title !== 'OpenMusic' && currentPayload.title !== '暂无播放歌曲');
  if (deckTitleEl) deckTitleEl.textContent = hasSong ? currentPayload.title : '暂无播放歌曲';
  if (deckSubEl) {
    const srcLabel = resolveSourceLabel(currentPayload.source);
    const artistStr = currentPayload.artist || '未知歌手';
    deckSubEl.textContent = hasSong ? (srcLabel ? `${artistStr} · ${srcLabel}` : artistStr) : '在 OpenMusic 房间点歌后自动同步';
  }
  const playing = Boolean(currentPayload.isPlaying && hasSong);
  if (flIconPlay) flIconPlay.toggleAttribute('hidden', playing);
  if (flIconPause) flIconPause.toggleAttribute('hidden', !playing);
  if (flPlay) flPlay.disabled = !hasSong;
  if (flPrev) flPrev.disabled = !hasSong || !currentPayload.canSeek;
  if (flNext) flNext.disabled = !hasSong;
  if (flFav) {
    flFav.disabled = !hasSong;
    flFav.classList.toggle('is-favorited', Boolean(currentPayload.favorited && hasSong));
  }

  const dur = Number.isFinite(currentPayload.durationSec) && currentPayload.durationSec > 0 ? currentPayload.durationSec : 0;
  const cur = dur > 0
    ? Math.max(0, Math.min(dur, currentPayload.elapsedSec || 0))
    : Math.max(0, currentPayload.elapsedSec || 0);
  const seekPct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
  if (flSeekFill) flSeekFill.style.width = `${seekPct.toFixed(2)}%`;
  if (flSeekThumb) flSeekThumb.style.left = `${seekPct.toFixed(2)}%`;
  if (flSeek) {
    flSeek.setAttribute('aria-valuenow', String(Math.round(seekPct)));
    flSeek.classList.toggle('is-disabled', !hasSong || !currentPayload.canSeek || dur <= 0);
  }
  if (flElapsed) flElapsed.textContent = formatSec(cur);
  if (flDuration) flDuration.textContent = formatSec(dur);
  renderOrderIcon(currentPayload.playMode);
}

function updateText(payload) {
  if (!payload) return;
  currentPayload = { ...currentPayload, ...payload };
  renderContent();
}

function showPulse(payload) {
  if (!pulseEl || !payload || typeof payload.text !== 'string' || !payload.text.trim()) return;
  if (pulseHideTimer) clearTimeout(pulseHideTimer);
  if (pulseResetTimer) clearTimeout(pulseResetTimer);

  pulseEl.textContent = payload.text.trim();
  pulseEl.hidden = false;
  pulseEl.classList.toggle('is-accent', payload.kind === 'favorite' || payload.kind === 'coincidence');

  requestAnimationFrame(() => {
    pulseEl.classList.add('is-visible');
  });

  pulseHideTimer = setTimeout(() => {
    pulseEl.classList.remove('is-visible');
    pulseResetTimer = setTimeout(() => {
      pulseEl.hidden = true;
    }, 240);
  }, 2200);
}

function bindDragSurface(el) {
  if (!el) return;
  const finishDrag = (pointerId) => {
    if (!dragging) return;
    dragging = false;
    if (typeof pointerId === 'number' && el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
    window.lyricsAPI.endDrag();
  };
  el.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || shell.classList.contains('is-locked')) return;
    if (event.target.closest('button') && !(currentStyle.mode === 'floating' && event.target.closest('#cover-wrap'))) {
      return;
    }
    dragging = true;
    el.setPointerCapture(event.pointerId);
    window.lyricsAPI.startDrag();
  });
  // 拖动坐标改由主进程按固定节奏采样 screen.getCursorScreenPoint()，
  // 不再在 pointermove 高频发 IPC，彻底避免窗口移动触发合成 pointermove 导致回弹抖动。
  el.addEventListener('pointerup', (event) => finishDrag(event.pointerId));
  el.addEventListener('pointercancel', (event) => finishDrag(event.pointerId));
  el.addEventListener('lostpointercapture', () => finishDrag());
  window.addEventListener('blur', () => finishDrag());
}

lightMedia?.addEventListener?.('change', () => applyStyle(currentStyle));

shell.addEventListener('pointerenter', () => shell.classList.add('is-hovered'));
shell.addEventListener('pointerleave', () => shell.classList.remove('is-hovered'));
bindDragSurface(stage);
bindDragSurface(dragGrip);

coverWrapEl?.addEventListener('click', (event) => {
  if (currentStyle.mode === 'floating' || shell.classList.contains('is-locked')) return;
  event.stopPropagation();
  void window.lyricsAPI.toggleControlPanel?.();
});

flPrev?.addEventListener('click', () => window.lyricsAPI.sendAction?.({ type: 'prev' }));
flPlay?.addEventListener('click', () => window.lyricsAPI.sendAction?.({ type: 'toggle-play' }));
flNext?.addEventListener('click', () => window.lyricsAPI.sendAction?.({ type: 'next' }));
flSeek?.addEventListener('click', (event) => {
  const dur = Number(currentPayload.durationSec);
  if (!currentPayload.canSeek || !Number.isFinite(dur) || dur <= 0) return;
  const rect = flSeek.getBoundingClientRect();
  if (rect.width <= 0) return;
  const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  window.lyricsAPI.sendAction?.({ type: 'seek', timeSec: Math.round(ratio * dur * 10) / 10 });
});

modeToggle?.addEventListener('click', () => void window.lyricsAPI.toggleMode?.());
modeToggle?.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  window.lyricsAPI.sendAction?.({ type: 'open-app' });
});
flFav?.addEventListener('click', () => window.lyricsAPI.sendAction?.({ type: 'toggle-favorite' }));
flOrder?.addEventListener('click', () => window.lyricsAPI.sendAction?.({ type: 'cycle-play-mode' }));
flLock?.addEventListener('click', () => void window.lyricsAPI.toggleLock?.());
settingsBtn?.addEventListener('click', () => void window.lyricsAPI.openSettings());

lockedUnlockBtn?.addEventListener('click', (event) => {
  event.stopPropagation();
  void window.lyricsAPI.toggleLock?.();
});
lockedControlBtn?.addEventListener('click', (event) => {
  event.stopPropagation();
  void window.lyricsAPI.toggleControlPanel?.();
});
lockedSettingsBtn?.addEventListener('click', (event) => {
  event.stopPropagation();
  void window.lyricsAPI.openSettings?.();
});

window.lyricsAPI.onUpdate(updateText);
window.lyricsAPI.onPulse?.(showPulse);
window.lyricsAPI.onStyleUpdate(applyStyle);
window.lyricsAPI.onControlPanelState?.((open) => {
  shell.classList.toggle('is-panel-open', Boolean(open));
});
window.lyricsAPI.onLockUpdate((locked) => {
  shell.classList.toggle('is-locked', Boolean(locked));
  if (locked) shell.classList.remove('is-hovered');
  else shell.classList.remove('is-locked-hover');
});
window.lyricsAPI.onLockedHover?.((hovering) => {
  shell.classList.toggle('is-locked-hover', Boolean(hovering));
});

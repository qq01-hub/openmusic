const activeTextEl = document.querySelector('#active-text');
const sublineEl = document.querySelector('#subline');
const coverWrapEl = document.querySelector('#cover-wrap');
const coverEl = document.querySelector('#cover');
const pulseEl = document.querySelector('#pulse');
const shell = document.querySelector('.lyrics-shell');
const stage = document.querySelector('.lyrics-stage');
const modeToggle = document.querySelector('#mode-toggle');
const lock = document.querySelector('#lock');
const settings = document.querySelector('#settings');
const close = document.querySelector('#close');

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
};
let loadedCoverSrc = '';

const lightMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

function isLightThemeActive(style) {
  if (style.theme === 'light') return true;
  if (style.theme === 'dark') return false;
  if (typeof style.systemDark === 'boolean') return !style.systemDark;
  return Boolean(lightMedia?.matches);
}

function resolveDisplayColors(style, light) {
  let activeColor = style.activeColor || '#ffffff';
  let subColor = style.translationColor || '#cbd5e1';
  if (light) {
    if (activeColor.toLowerCase() === '#ffffff') activeColor = '#0f172a';
    if (subColor.toLowerCase() === '#cbd5e1' || subColor.toLowerCase() === '#ffffff') subColor = '#475569';
  }
  return { activeColor, subColor };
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

  if (modeToggle) {
    modeToggle.textContent = isTaskbar ? '⬓' : '⬒';
    modeToggle.title = isTaskbar ? '切换为桌面悬浮歌词' : '切换为任务栏嵌入歌词 (TaskbarLyrics)';
  }

  renderContent();
}

function resolveSublineText(payload, style) {
  const mode = style.subLineMode || 'auto';
  if (mode === 'off') return '';
  const trans = (payload.translation || '').trim();
  const next = (payload.nextText || '').trim();
  if (mode === 'translation') return trans;
  if (mode === 'next') return next;
  // TaskbarLyrics 双行智能副行：有翻译优先译文，无译文展示下一句歌词，空闲展示歌手歌名
  if (trans) return trans;
  if (next && next !== payload.activeText) return next;
  if (payload.artist && payload.title && payload.title !== 'OpenMusic') {
    return `${payload.artist} - ${payload.title}`;
  }
  return '';
}

function syncCover(picUrl, showCover) {
  if (!coverWrapEl || !coverEl) return;
  if (!showCover || !picUrl) {
    coverWrapEl.hidden = true;
    return;
  }
  if (loadedCoverSrc === picUrl) {
    coverWrapEl.hidden = false;
    return;
  }
  loadedCoverSrc = picUrl;
  coverEl.src = picUrl;
}

if (coverEl) {
  coverEl.addEventListener('load', () => {
    if (currentStyle.showCover && currentPayload.pic) {
      coverWrapEl.hidden = false;
    }
  });
  coverEl.addEventListener('error', () => {
    loadedCoverSrc = '';
    coverWrapEl.hidden = true;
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

lightMedia?.addEventListener?.('change', () => applyStyle(currentStyle));

shell.addEventListener('pointerenter', () => shell.classList.add('is-hovered'));
shell.addEventListener('pointerleave', () => shell.classList.remove('is-hovered'));
stage.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || shell.classList.contains('is-locked')) return;
  dragging = true;
  stage.setPointerCapture(event.pointerId);
  window.lyricsAPI.startDrag();
});
stage.addEventListener('pointermove', () => {
  if (dragging) window.lyricsAPI.moveDrag();
});
stage.addEventListener('pointerup', (event) => {
  if (!dragging) return;
  dragging = false;
  if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
  window.lyricsAPI.endDrag();
});
stage.addEventListener('pointercancel', () => {
  if (dragging) {
    dragging = false;
    window.lyricsAPI.endDrag();
  }
});

modeToggle?.addEventListener('click', () => void window.lyricsAPI.toggleMode?.());
lock.addEventListener('click', () => void window.lyricsAPI.toggleLock());
settings.addEventListener('click', () => void window.lyricsAPI.openSettings());
close.addEventListener('click', () => void window.lyricsAPI.close());

window.lyricsAPI.onUpdate(updateText);
window.lyricsAPI.onPulse?.(showPulse);
window.lyricsAPI.onStyleUpdate(applyStyle);
window.lyricsAPI.onLockUpdate((locked) => {
  shell.classList.toggle('is-locked', locked);
  if (locked) shell.classList.remove('is-hovered');
  lock.textContent = locked ? '🔒' : '🔓';
  lock.setAttribute('aria-label', locked ? '解锁歌词位置' : '锁定歌词并开启鼠标穿透');
  shell.title = locked
    ? '已锁定并开启鼠标穿透；可在系统托盘图标右键解锁'
    : '拖动可微调位置；点击锁图标可开启任务栏穿透';
});

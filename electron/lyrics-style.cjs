const DEFAULT_LYRICS_STYLE = Object.freeze({
  mode: 'taskbar',
  taskbarSlot: 'left',
  align: 'left',
  theme: 'auto',
  subLineMode: 'auto',
  showCover: true,
  karaokeSweep: true,
  width: 440,
  activeColor: '#ffffff',
  activeFontSize: 14,
  translationColor: '#cbd5e1',
  translationFontSize: 12,
});

const VALID_MODES = new Set(['taskbar', 'floating']);
const VALID_SLOTS = new Set(['left', 'right', 'custom']);
const VALID_ALIGNS = new Set(['left', 'center', 'right']);
const VALID_THEMES = new Set(['auto', 'dark', 'light']);
const VALID_SUB_MODES = new Set(['auto', 'translation', 'next', 'off']);

function normalizeColor(value, fallback) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : fallback;
}

function normalizeFontSize(value, fallback, min = 11, max = 32) {
  const size = Number(value);
  return Number.isFinite(size) ? Math.min(max, Math.max(min, Math.round(size))) : fallback;
}

function normalizeWidth(value, fallback) {
  const width = Number(value);
  return Number.isFinite(width) ? Math.min(960, Math.max(260, Math.round(width))) : fallback;
}

function normalizeEnum(value, allowed, fallback) {
  return typeof value === 'string' && allowed.has(value) ? value : fallback;
}

function normalizeBool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function normalizeLyricsStyle(value) {
  const mode = normalizeEnum(value?.mode, VALID_MODES, DEFAULT_LYRICS_STYLE.mode);
  const defaultActiveSize = mode === 'floating' ? 20 : DEFAULT_LYRICS_STYLE.activeFontSize;
  const defaultSubSize = mode === 'floating' ? 15 : DEFAULT_LYRICS_STYLE.translationFontSize;
  const defaultWidth = mode === 'floating' ? 548 : DEFAULT_LYRICS_STYLE.width;
  // 升级兼容：旧版默认 #a7ffb8 + 22px 且从未存过 mode 时，平滑迁移至 TaskbarLyrics 清爽默认样式
  const isLegacyUntouched = value
    && value.mode === undefined
    && String(value.activeColor || '').toLowerCase() === '#a7ffb8'
    && Number(value.activeFontSize) === 22;

  return {
    mode,
    taskbarSlot: normalizeEnum(value?.taskbarSlot, VALID_SLOTS, DEFAULT_LYRICS_STYLE.taskbarSlot),
    align: normalizeEnum(value?.align, VALID_ALIGNS, mode === 'floating' ? 'center' : DEFAULT_LYRICS_STYLE.align),
    theme: normalizeEnum(value?.theme, VALID_THEMES, DEFAULT_LYRICS_STYLE.theme),
    subLineMode: normalizeEnum(value?.subLineMode, VALID_SUB_MODES, DEFAULT_LYRICS_STYLE.subLineMode),
    showCover: normalizeBool(value?.showCover, DEFAULT_LYRICS_STYLE.showCover),
    karaokeSweep: normalizeBool(value?.karaokeSweep, DEFAULT_LYRICS_STYLE.karaokeSweep),
    width: normalizeWidth(value?.width, defaultWidth),
    activeColor: isLegacyUntouched
      ? DEFAULT_LYRICS_STYLE.activeColor
      : normalizeColor(value?.activeColor, DEFAULT_LYRICS_STYLE.activeColor),
    activeFontSize: isLegacyUntouched
      ? defaultActiveSize
      : normalizeFontSize(value?.activeFontSize, defaultActiveSize, 11, 32),
    translationColor: isLegacyUntouched
      ? DEFAULT_LYRICS_STYLE.translationColor
      : normalizeColor(value?.translationColor, DEFAULT_LYRICS_STYLE.translationColor),
    translationFontSize: isLegacyUntouched
      ? defaultSubSize
      : normalizeFontSize(value?.translationFontSize, defaultSubSize, 10, 26),
  };
}

module.exports = { DEFAULT_LYRICS_STYLE, normalizeLyricsStyle };

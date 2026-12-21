const modeEl = document.querySelector('#mode');
const slotRow = document.querySelector('#slot-row');
const slotEl = document.querySelector('#taskbar-slot');
const alignEl = document.querySelector('#align');
const sublineModeEl = document.querySelector('#subline-mode');
const themeEl = document.querySelector('#theme');
const showCoverEl = document.querySelector('#show-cover');
const karaokeSweepEl = document.querySelector('#karaoke-sweep');
const lockedToggleEl = document.querySelector('#locked-toggle');
const widthEl = document.querySelector('#width');
const widthValue = document.querySelector('#width-value');
const activeColor = document.querySelector('#active-color');
const activeSize = document.querySelector('#active-size');
const activeSizeValue = document.querySelector('#active-size-value');
const translationColor = document.querySelector('#translation-color');
const translationSize = document.querySelector('#translation-size');
const translationSizeValue = document.querySelector('#translation-size-value');
const close = document.querySelector('#settings-close');

function render(style) {
  if (!style) return;
  const isTaskbar = style.mode !== 'floating';
  modeEl.value = isTaskbar ? 'taskbar' : 'floating';
  slotRow.hidden = !isTaskbar;
  slotEl.value = style.taskbarSlot || 'left';
  alignEl.value = style.align || 'left';
  sublineModeEl.value = style.subLineMode || 'auto';
  themeEl.value = style.theme || 'auto';
  showCoverEl.checked = style.showCover !== false;
  karaokeSweepEl.checked = style.karaokeSweep !== false;
  widthEl.value = String(style.width || 440);
  widthValue.textContent = `${style.width || 440}px`;
  activeColor.value = style.activeColor || '#ffffff';
  activeSize.value = String(style.activeFontSize || 14);
  activeSizeValue.textContent = `${style.activeFontSize || 14}px`;
  translationColor.value = style.translationColor || '#cbd5e1';
  translationSize.value = String(style.translationFontSize || 12);
  translationSizeValue.textContent = `${style.translationFontSize || 12}px`;
}

function send(extraPatch = {}) {
  const nextMode = modeEl.value === 'floating' ? 'floating' : 'taskbar';
  slotRow.hidden = nextMode !== 'taskbar';
  window.lyricsSettingsAPI.set({
    mode: nextMode,
    taskbarSlot: slotEl.value,
    align: alignEl.value,
    subLineMode: sublineModeEl.value,
    theme: themeEl.value,
    showCover: showCoverEl.checked,
    karaokeSweep: karaokeSweepEl.checked,
    width: Number(widthEl.value),
    activeColor: activeColor.value,
    activeFontSize: Number(activeSize.value),
    translationColor: translationColor.value,
    translationFontSize: Number(translationSize.value),
    ...extraPatch,
  });
}

modeEl.addEventListener('change', () => {
  const toFloating = modeEl.value === 'floating';
  send(toFloating
    ? { width: 720, align: 'center', activeFontSize: Math.max(18, Number(activeSize.value)), translationFontSize: Math.max(14, Number(translationSize.value)) }
    : { width: 440, align: slotEl.value === 'right' ? 'right' : 'left', activeFontSize: Math.min(15, Number(activeSize.value)), translationFontSize: Math.min(12, Number(translationSize.value)) });
});
slotEl.addEventListener('change', () => {
  const nextAlign = slotEl.value === 'right' ? 'right' : slotEl.value === 'left' ? 'left' : alignEl.value;
  alignEl.value = nextAlign;
  send({ align: nextAlign });
});
alignEl.addEventListener('change', () => send());
sublineModeEl.addEventListener('change', () => send());
themeEl.addEventListener('change', () => send());
showCoverEl.addEventListener('change', () => send());
karaokeSweepEl.addEventListener('change', () => send());
lockedToggleEl?.addEventListener('change', () => {
  void window.lyricsSettingsAPI.setLocked?.(lockedToggleEl.checked);
});
widthEl.addEventListener('input', () => {
  widthValue.textContent = `${widthEl.value}px`;
  send();
});
activeColor.addEventListener('input', () => send());
activeSize.addEventListener('input', () => {
  activeSizeValue.textContent = `${activeSize.value}px`;
  send();
});
translationColor.addEventListener('input', () => send());
translationSize.addEventListener('input', () => {
  translationSizeValue.textContent = `${translationSize.value}px`;
  send();
});
close.addEventListener('click', () => void window.lyricsSettingsAPI.close());

window.lyricsSettingsAPI.onUpdate(render);
window.lyricsSettingsAPI.onLockUpdate?.((locked) => {
  if (lockedToggleEl) lockedToggleEl.checked = Boolean(locked);
});
void window.lyricsSettingsAPI.get().then(render);
void window.lyricsSettingsAPI.getLocked?.().then((locked) => {
  if (lockedToggleEl) lockedToggleEl.checked = Boolean(locked);
});

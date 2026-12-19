const TRAY_LYRICS_BOUNDS = Object.freeze({ width: 440, height: 48 });
const FLOATING_LYRICS_BOUNDS = Object.freeze({ width: 720, height: 64 });

/**
 * 计算当前显示器任务栏几何区域（适配 Windows 10/11 底/顶/左/右任务栏及自动隐藏任务栏）。
 */
function detectTaskbarMetrics(display) {
  const bounds = display?.bounds || { x: 0, y: 0, width: 1920, height: 1080 };
  const workArea = display?.workArea || bounds;
  const topInset = Math.max(0, workArea.y - bounds.y);
  const bottomInset = Math.max(0, (bounds.y + bounds.height) - (workArea.y + workArea.height));
  const leftInset = Math.max(0, workArea.x - bounds.x);
  const rightInset = Math.max(0, (bounds.x + bounds.width) - (workArea.x + workArea.width));

  if (bottomInset >= 24) {
    return {
      edge: 'bottom',
      autoHidden: false,
      barBounds: {
        x: bounds.x,
        y: workArea.y + workArea.height,
        width: bounds.width,
        height: bottomInset,
      },
    };
  }
  if (topInset >= 24) {
    return {
      edge: 'top',
      autoHidden: false,
      barBounds: {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: topInset,
      },
    };
  }
  // 任务栏自动隐藏或垂直侧边栏时，贴合屏幕底边渲染标准 46px 紧凑条
  return {
    edge: leftInset >= 24 ? 'left' : rightInset >= 24 ? 'right' : 'bottom',
    autoHidden: bottomInset < 24 && topInset < 24,
    barBounds: {
      x: workArea.x,
      y: workArea.y + workArea.height - 46,
      width: workArea.width,
      height: 46,
    },
  };
}

function resolveLyricsWindowSize(style, display) {
  const mode = style?.mode === 'floating' ? 'floating' : 'taskbar';
  const bounds = display?.bounds || { width: 1920, height: 1080 };
  const workArea = display?.workArea || bounds;
  if (mode === 'floating') {
    const rawW = Number(style?.width) || FLOATING_LYRICS_BOUNDS.width;
    const maxW = Math.max(260, workArea.width - 16);
    return {
      width: Math.min(maxW, Math.max(260, Math.round(rawW))),
      height: FLOATING_LYRICS_BOUNDS.height,
    };
  }
  const metrics = detectTaskbarMetrics(display);
  const barHeight = Math.min(58, Math.max(38, Math.round(metrics.barBounds.height)));
  const rawW = Number(style?.width) || TRAY_LYRICS_BOUNDS.width;
  // Win11 居中任务栏单侧留白通常约占屏幕 28%~35%，限制最大宽度避免盖住居中应用图标或系统托盘
  const maxW = Math.max(240, Math.min(960, bounds.width - 120));
  return {
    width: Math.min(maxW, Math.max(240, Math.round(rawW))),
    height: barHeight,
  };
}

function computeTaskbarSlotPosition(style, windowSize, display, savedPosition) {
  const metrics = detectTaskbarMetrics(display);
  const bar = metrics.barBounds;
  const y = Math.round(bar.y + (bar.height - windowSize.height) / 2);
  const slot = style?.taskbarSlot || 'left';
  // Win11 左下角小组件按钮宽约 148px（未开启时也可微调），右侧系统托盘宽约 210px
  const safeMinX = bar.x + 8;
  const safeMaxX = Math.max(safeMinX, bar.x + bar.width - windowSize.width - 8);

  if (slot === 'custom' && savedPosition && Number.isFinite(savedPosition.x)) {
    return {
      x: Math.min(safeMaxX, Math.max(safeMinX, Math.round(savedPosition.x))),
      y,
    };
  }
  if (slot === 'right') {
    const trayReserve = Math.min(220, Math.round(bar.width * 0.14));
    const rightX = bar.x + bar.width - windowSize.width - trayReserve;
    return {
      x: Math.min(safeMaxX, Math.max(safeMinX, Math.round(rightX))),
      y,
    };
  }
  // 默认任务栏左侧（留出小组件/开始菜单边距，贴近 TaskbarLyrics 原生观感）
  const leftMargin = bar.width >= 1440 ? 148 : 16;
  return {
    x: Math.min(safeMaxX, Math.max(safeMinX, Math.round(bar.x + leftMargin))),
    y,
  };
}

function constrainBoundsToDisplay(bounds, display, mode = 'taskbar') {
  const area = mode === 'taskbar' ? (display?.bounds || bounds) : (display?.workArea || display?.bounds || bounds);
  const minX = area.x;
  const maxX = Math.max(minX, area.x + area.width - bounds.width);
  const minY = area.y;
  const maxY = Math.max(minY, area.y + area.height - bounds.height);
  return {
    x: Math.min(Math.max(bounds.x, minX), maxX),
    y: Math.min(Math.max(bounds.y, minY), maxY),
  };
}

function lockLyricsBounds(bounds, targetSize = TRAY_LYRICS_BOUNDS) {
  return {
    x: bounds.x,
    y: bounds.y,
    width: targetSize.width,
    height: targetSize.height,
  };
}

function shouldHideToTray(isQuitting) {
  return !isQuitting;
}

module.exports = {
  TRAY_LYRICS_BOUNDS,
  FLOATING_LYRICS_BOUNDS,
  detectTaskbarMetrics,
  resolveLyricsWindowSize,
  computeTaskbarSlotPosition,
  constrainBoundsToDisplay,
  lockLyricsBounds,
  shouldHideToTray,
};

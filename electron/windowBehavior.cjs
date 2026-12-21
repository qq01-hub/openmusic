const TRAY_LYRICS_BOUNDS = Object.freeze({ width: 440, height: 48 });
const FLOATING_LYRICS_BOUNDS = Object.freeze({ width: 548, height: 164 });
const LYRICS_CONTROL_PANEL_BOUNDS = Object.freeze({ width: 408, height: 124 });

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
    const maxW = Math.max(380, workArea.width - 16);
    return {
      width: Math.min(maxW, Math.max(380, Math.round(rawW))),
      height: FLOATING_LYRICS_BOUNDS.height,
    };
  }
  const metrics = detectTaskbarMetrics(display);
  const barHeight = Math.min(58, Math.max(38, Math.round(metrics.barBounds.height)));
  const rawW = Number(style?.width) || TRAY_LYRICS_BOUNDS.width;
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

/**
 * 计算任务栏模式下点击封面弹出的 408x124 毛玻璃播放控制面板 + 右侧独立扩展胶囊位置。
 */
function computeControlPanelPosition(lyricsBounds, display) {
  const workArea = display?.workArea || display?.bounds || { x: 0, y: 0, width: 1920, height: 1032 };
  const metrics = detectTaskbarMetrics(display);
  const panelW = LYRICS_CONTROL_PANEL_BOUNDS.width;
  const panelH = LYRICS_CONTROL_PANEL_BOUNDS.height;
  const minX = workArea.x + 8;
  const maxX = Math.max(minX, workArea.x + workArea.width - panelW - 8);
  const x = Math.min(maxX, Math.max(minX, Math.round(lyricsBounds?.x ?? minX)));

  if (metrics.edge === 'top') {
    const belowY = (lyricsBounds ? lyricsBounds.y + lyricsBounds.height : workArea.y) + 8;
    const maxY = Math.max(workArea.y + 8, workArea.y + workArea.height - panelH - 8);
    return { x, y: Math.min(maxY, Math.max(workArea.y + 8, Math.round(belowY))) };
  }
  const aboveY = (lyricsBounds ? lyricsBounds.y : workArea.y + workArea.height) - panelH - 8;
  const maxY = Math.max(workArea.y + 8, workArea.y + workArea.height - panelH - 8);
  return { x, y: Math.min(maxY, Math.max(workArea.y + 8, Math.round(aboveY))) };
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

/**
 * 锁定穿透状态下，鼠标移入歌词区域时右侧浮出的解锁/控播/设置胶囊命中热区。
 * 仅在该小矩形内临时恢复鼠标响应，其余歌词主体区域继续保持穿透。
 */
function computeLockedDockHitRect(bounds, mode = 'taskbar') {
  if (!bounds || !Number.isFinite(bounds.x) || !Number.isFinite(bounds.y)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const width = Math.max(0, Number(bounds.width) || 0);
  const height = Math.max(0, Number(bounds.height) || 0);
  if (mode === 'floating') {
    const dockW = Math.min(width, 96);
    const dockH = Math.min(height, 42);
    return {
      x: Math.round(bounds.x + width - dockW),
      y: Math.round(bounds.y),
      width: Math.round(dockW),
      height: Math.round(dockH),
    };
  }
  const dockW = Math.min(width, 108);
  return {
    x: Math.round(bounds.x + width - dockW),
    y: Math.round(bounds.y),
    width: Math.round(dockW),
    height: Math.round(height),
  };
}

function isPointInRect(point, rect) {
  if (!point || !rect) return false;
  return point.x >= rect.x
    && point.x <= rect.x + rect.width
    && point.y >= rect.y
    && point.y <= rect.y + rect.height;
}

function shouldHideToTray(isQuitting) {
  return !isQuitting;
}

module.exports = {
  TRAY_LYRICS_BOUNDS,
  FLOATING_LYRICS_BOUNDS,
  LYRICS_CONTROL_PANEL_BOUNDS,
  detectTaskbarMetrics,
  resolveLyricsWindowSize,
  computeTaskbarSlotPosition,
  computeControlPanelPosition,
  constrainBoundsToDisplay,
  lockLyricsBounds,
  computeLockedDockHitRect,
  isPointInRect,
  shouldHideToTray,
};

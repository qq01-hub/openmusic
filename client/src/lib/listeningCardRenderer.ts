/**
 * OpenMusic 听歌卡（1080 × 1440）Canvas 渲染引擎。
 * 保留审稿确认的五款风格：暮色列车、月下海岸、黑胶画报、山水留声、泡泡磁带。
 */

export type ListeningCardPeriodId = 'today' | 'yesterday' | '7d' | '30d' | 'total';

export interface ListeningCardTopSong {
  name: string;
  artist: string;
  count: number;
}

export interface ListeningCardPeriodStats {
  id: ListeningCardPeriodId;
  label: string;
  dateLabel: string;
  peak: number;
  peakMoment: string;
  room: {
    durationSec: number;
    playCount: number;
    listenerCount: number;
    topSong: ListeningCardTopSong | null;
  };
  me: {
    durationSec: number;
    listenCount: number;
    uniqueSongCount: number;
    activeDayCount: number;
    requestedCount: number;
    topSong: ListeningCardTopSong | null;
  };
}

export interface ListeningCardStatsResponse {
  roomId: string;
  roomName: string;
  generatedAt: number;
  hasPersonalIdentity: boolean;
  periods: ListeningCardPeriodStats[];
}

export interface ListeningCardThemeMeta {
  id: number;
  name: string;
  accent: string;
  tint: string;
  glow: string;
  maxNameChars: number;
}

export const LISTENING_CARD_THEMES: readonly ListeningCardThemeMeta[] = [
  { id: 0, name: '暮色列车', accent: '#ffd2ac', tint: '#ff9971', glow: '#482c30', maxNameChars: 10 },
  { id: 1, name: '月下海岸', accent: '#b7f7ff', tint: '#72c6ea', glow: '#133e58', maxNameChars: 12 },
  { id: 2, name: '黑胶画报', accent: '#ffe5cb', tint: '#ff926e', glow: '#512621', maxNameChars: 10 },
  { id: 3, name: '山水留声', accent: '#d4f5e6', tint: '#86c6ad', glow: '#1c3937', maxNameChars: 10 },
  { id: 4, name: '泡泡磁带', accent: '#ffd2ec', tint: '#ef9adc', glow: '#482249', maxNameChars: 12 },
] as const;

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1440;

export function formatCount(value: number): string {
  const safe = Math.max(0, Math.floor(Number(value) || 0));
  return safe.toLocaleString('en-US');
}

/** 将秒数转为 `H:MM`（小时带千分位）供卡片大数字排版 */
export function formatDurationClock(durationSec: number): string {
  const totalMinutes = Math.max(0, Math.floor((Number(durationSec) || 0) / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours.toLocaleString('en-US')}:${String(minutes).padStart(2, '0')}`;
}

export function formatDurationHeadline(durationSec: number): string {
  const sec = Math.max(0, Math.floor(Number(durationSec) || 0));
  if (sec > 0 && sec < 60) return '不足 1 分';
  const totalMinutes = Math.floor(sec / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}分`;
  return `${hours.toLocaleString('en-US')}小时${String(minutes).padStart(2, '0')}分`;
}

export function truncateCardRoomName(rawName: string, maxChars: number): string {
  const cleaned = String(rawName || '').trim() || 'OpenMusic 房间';
  const letters = Array.from(cleaned);
  return letters.length > maxChars ? `${letters.slice(0, maxChars - 1).join('')}…` : letters.join('');
}

export function buildCardFilename(personal: boolean, periodLabel: string, themeName: string): string {
  return `OpenMusic-${personal ? '我的' : '房间'}听歌卡-${periodLabel.replace(/\s+/g, '')}-${themeName}.png`;
}

function randomGenerator(initialSeed: number) {
  let seed = initialSeed;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function createDrawHelpers(ctx: CanvasRenderingContext2D) {
  const gradient = (y: number, end: number, colors: Array<[number, string]>) => {
    const g = ctx.createLinearGradient(0, y, 0, end);
    colors.forEach(([offset, color]) => g.addColorStop(offset, color));
    return g;
  };
  const rect = (x: number, y: number, w: number, h: number, fill: string | CanvasGradient) => {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
  };
  const disk = (x: number, y: number, r: number, fill: string | CanvasGradient) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  const stroke = (points: Array<[number, number]>, color: string, width = 1) => {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  const shape = (points: Array<[number, number]>, fill: string | CanvasGradient) => {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const rounded = (x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) => {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
    } else {
      const rr = Math.min(r, w / 2, h / 2);
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    }
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const illuminate = (x: number, y: number, r: number, tint: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, tint);
    g.addColorStop(1, `${tint.slice(0, 7)}00`);
    disk(x, y, r, g);
  };
  const setLetterSpacing = (px: number) => {
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${px}px`;
  };
  const label = (
    str: string,
    x: number,
    y: number,
    size: number,
    weight = 500,
    color = '#fff7ed',
    align: CanvasTextAlign = 'left',
    spacing = 0,
  ) => {
    ctx.font = `${weight} ${size}px Arial,"Microsoft YaHei","PingFang SC",sans-serif`;
    ctx.textAlign = align;
    setLetterSpacing(spacing);
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
    return ctx.measureText(str).width;
  };
  const fit = (
    str: string,
    x: number,
    y: number,
    size: number,
    maxWidth: number,
    color: string,
    align: CanvasTextAlign = 'left',
    weight = 700,
    family = 'Arial,"Microsoft YaHei","PingFang SC",sans-serif',
  ) => {
    ctx.save();
    ctx.font = `${weight} ${size}px ${family}`;
    setLetterSpacing(0);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(str, x, y, maxWidth);
    ctx.restore();
  };
  const sparkle = (x: number, y: number, r: number, color: string) => {
    shape(
      [
        [x - r, y],
        [x - r * 0.2, y - r * 0.18],
        [x, y - r * 1.4],
        [x + r * 0.2, y - r * 0.18],
        [x + r, y],
        [x + r * 0.2, y + r * 0.18],
        [x, y + r * 1.4],
        [x - r * 0.2, y + r * 0.18],
      ],
      color,
    );
  };
  const texture = (amount: number) => {
    const random = randomGenerator(785);
    const pixels = ctx.getImageData(0, 0, CARD_WIDTH, CARD_HEIGHT);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const noise = (random() - 0.5) * amount;
      for (let j = 0; j < 3; j += 1) pixels.data[i + j] += noise;
    }
    ctx.putImageData(pixels, 0, 0);
  };
  const vinyl = (x: number, y: number, r: number, color: string) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.shadowColor = '#130b2038';
    ctx.shadowOffsetY = 6;
    ctx.shadowBlur = 10;
    disk(0, 0, r, '#16151c');
    ctx.shadowColor = 'transparent';
    const sheen = ctx.createConicGradient(0.35, 0, 0);
    for (let i = 0; i <= 8; i += 1) {
      sheen.addColorStop(i / 8, ['#17141e', '#55515c', '#15151a', '#1d1b23'][i % 4]);
    }
    disk(0, 0, r - 2, sheen);
    for (let i = 39; i < r; i += 3) {
      ctx.beginPath();
      ctx.arc(0, 0, i, 0, Math.PI * 2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#ffffff2b';
      ctx.stroke();
    }
    disk(0, 0, 36, color);
    disk(0, 0, 8, '#1d1923');
    disk(0, 0, 4, '#fff9e8');
    ctx.restore();
  };
  const duration = (
    x: number,
    y: number,
    value: string,
    size: number,
    unitSize: number,
    tone: string,
    maxWidth: number,
  ) => {
    const [hours, minutes] = value.replace(/^0(?=\d)/, '').split(':');
    ctx.save();
    ctx.translate(x, y);
    const numeric = (str: string) => {
      ctx.font = `bold ${size}px Arial`;
      setLetterSpacing(-size * 0.05);
      return ctx.measureText(str).width;
    };
    const width = numeric(hours) + numeric(minutes) + 3 * unitSize + size * 0.23;
    if (width > maxWidth) ctx.scale(maxWidth / width, maxWidth / width);
    let left = label(hours, 0, 0, size, 700, tone, 'left', -size * 0.05) + size * 0.06;
    left += label('小时', left, -3, unitSize, 600, tone) + size * 0.1;
    left += label(minutes, left, 0, size, 700, tone, 'left', -size * 0.05) + size * 0.07;
    label('分', left, -3, unitSize, 600, tone);
    ctx.restore();
  };
  return { gradient, rect, disk, stroke, shape, rounded, illuminate, setLetterSpacing, label, fit, sparkle, texture, vinyl, duration };
}

function paintSunsetTrain(ctx: CanvasRenderingContext2D) {
  const { gradient, rect, disk, stroke, shape, rounded, illuminate } = createDrawHelpers(ctx);
  const rand = randomGenerator(9472);
  const base = '#fff7e9';
  const far = '#2c1c32';
  const ink = '#1b151f';
  const lights = '#ffda8a';
  const sky = ['#22192e', '#753455', '#e76b56', '#ffcf86'];

  rect(0, 0, CARD_WIDTH, CARD_HEIGHT, ink);
  rect(0, 0, CARD_WIDTH, 670, gradient(0, 653, [[0, sky[0]], [0.46, sky[1]], [0.8, sky[2]], [1, sky[3]]]));
  const sunX = 842;
  const sunY = 493;
  const radius = 147;
  illuminate(sunX, sunY, 595, '#ffad60ee');
  for (let i = 0; i < 130; i += 1) {
    disk(rand() * 1080, rand() * 494, rand() * 1.7, `rgba(255,249,224,${rand() * 0.76})`);
  }
  for (const [x, y, size] of [[586, 140, 6], [949, 206, 8], [723, 240, 11], [520, 457, 5], [104, 522, 7], [288, 105, 4]]) {
    illuminate(x, y, size * 2, '#ffdda577');
    shape(
      [
        [x, y - size], [x + 1.5, y - 1.5], [x + size * 0.72, y], [x + 1.5, y + 1.5],
        [x, y + size], [x - 1.5, y + 1.5], [x - size * 0.72, y], [x - 1.5, y - 1.5],
      ],
      base,
    );
  }
  ctx.save();
  ctx.shadowColor = '#ffdb60';
  ctx.shadowBlur = 54;
  disk(sunX, sunY, radius, gradient(sunY - radius, sunY + radius, [[0, '#fffbdc'], [1, '#ffe691']]));
  ctx.restore();
  for (let i = 1; i < 16; i += 1) rect(sunX - 145, sunY + 8 * i, 290, i * 0.27, '#ff995c68');
  for (let i = 0; i < 35; i += 1) {
    const x = rand() * 1330 - 180;
    const y = 444 + rand() * 180;
    const w = rand() * 300;
    const g = ctx.createLinearGradient(x, y, x + w, y);
    g.addColorStop(0, '#ffdda200');
    g.addColorStop(0.45, '#ffdda237');
    g.addColorStop(1, '#ffdda200');
    for (let j = 0; j < 8; j += 1) rect(x + rand() * w * 0.2, y + rand() * 8, w * (0.5 + rand() * 0.5), rand() * 3, g);
  }
  for (const [a, b, s] of [[644, 448, 0.88], [703, 414, 0.57], [581, 493, 0.61], [663, 485, 0.34], [744, 454, 0.4], [488, 500, 0.36]]) {
    stroke([[a - 21 * s, b - 6 * s], [a - 11 * s, b - 6 * s], [a, b], [a + 8 * s, b - 10 * s], [a + 19 * s, b - 13 * s]], far, 3.3 * s);
  }
  const horizon = 650;
  for (let j = 0; j < 4; j += 1) {
    const tone = ['#db7867', '#b9585e', '#863f54', '#55324a'][j];
    let noise = 0;
    for (let x = 0; x < 1080; x += 2) {
      noise = noise * 0.92 + (rand() - 0.5) * 5;
      const ridge = Math.max(0, 1 - x / 720) * (0.6 + 0.4 * Math.sin(x / 98 + 1 + j * 0.75));
      const y = 601 + j * 26 + noise + Math.sin(x / 67 + j * 1.2) * 17 + Math.sin(x / 123 + j) * 16 + Math.cos(x / 24) * 5 - 102 * ridge - 100 * Math.max(0, (x - 886) / 194);
      if (y < horizon) rect(x, Math.floor(y), 2, Math.ceil(horizon - y) + 1, tone);
    }
  }
  rect(0, horizon, 1080, 1440 - horizon, gradient(horizon, 944, [[0, '#ffb26a'], [0.31, '#ce6661'], [1, ink]]));
  for (let i = 0; i < 3950; i += 1) {
    const x = rand() * 1080;
    const y = horizon + rand() * 223;
    const bright = Math.abs(x - sunX) < (rand() * 110 + 32 + (y - horizon) * 0.32) && rand() > 0.4;
    rect(x, y, 1 + rand() * ((y - horizon) * 0.14 + 8), 0.6 + rand() * 2.6, bright ? '#fff4a8ab' : rand() > 0.57 ? '#34184443' : '#ffdfac31');
  }
  for (let i = 0; i < 600; i += 1) {
    const x = rand() * 1120;
    const w = 1 + rand() * 11;
    if (x > 594 && x < 920) continue;
    const y = horizon - 4 - rand() * 28 * (1 - x / 1250) + rand() * 6;
    rect(x, y, w, 657 - y, far);
    if (rand() > 0.28) rect(x, y + 3, 2.4, 1.7, lights);
  }
  for (let i = 0; i < 85; i += 1) {
    const x = rand() * 545;
    illuminate(x, 653, rand() * 9, '#ffb652a1');
    rect(x, 651, 3, 2, lights);
  }
  ctx.save();
  ctx.translate(0, 760);
  ctx.rotate(-0.038);
  for (let x = -90; x < 1140; x += 202) {
    shape([[x, 43], [x + 40, 43], [x + 53, 180], [x - 13, 180]], far);
    rect(x - 10, 45, 60, 12, ink);
    for (let i = 0; i < 4; i += 1) rect(x + 6, 64 + i * 19, 25, 2, '#ffffff12');
  }
  rect(-20, 38, 1180, 15, ink);
  rect(-20, 34, 1180, 4, '#f4954e');
  for (let x = 0; x < 1150; x += 13) rect(x, 24, 3, 18, far);
  rect(-10, 22, 1130, 3, far);
  for (let j = 0; j < 4; j += 1) {
    const x = 75 + 217 * j;
    rect(x - 14, -13, 19, 33, ink);
    rounded(x, -46, 212, 70, 8, far);
    rounded(x + 10, -52, 44, 6, 2, far);
    rounded(x + 119, -51, 42, 6, 2, far);
    rect(x + 6, -43, 201, 2, '#ffad6e');
    rect(x, 1, 212, 9, '#a64238');
    rect(x, 11, 212, 2, '#e99d6e');
    for (let k = 0; k < 10; k += 1) {
      const x0 = x + 6 + k * 20;
      rounded(x0, -34, k === 0 || k === 9 ? 12 : 15, 23, 2, rand() < 0.18 ? '#b36a56' : gradient(-34, -11, [[0, '#fff8ba'], [1, '#f9a85a']]));
      rect(x0, -29, 15, 1, far);
      if (rand() > 0.48) {
        disk(x0 + 7, -18, 3.4, far);
        rect(x0 + 3, -15, 8, 4, far);
      }
      if (k === 0 || k === 9) rect(x0 - 1, -9, 14, 28, far);
    }
    for (const off of [28, 181]) disk(x + off, 25, 8, ink);
    rect(x + 21, 22, 173, 4, far);
  }
  illuminate(938, -9, 80, '#ffbf6a80');
  disk(938, -9, 4, '#ffeea8');
  for (let x = -76; x < 1200; x += 308) {
    rect(x, -132, 6, 172, far);
    stroke([[x, -120], [x + 48, -121], [x, -88]], far, 3);
    for (const y of [-122, -98]) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 154, y + 23, x + 308, y);
      ctx.lineWidth = 1.65;
      ctx.strokeStyle = far;
      ctx.stroke();
    }
  }
  ctx.restore();
  rect(0, 805, 1080, 185, gradient(805, 957, [[0, `${ink}00`], [1, ink]]));
  for (let x = 0; x < 1080; x += 1) {
    const y = 753 + 136 * Math.sin(0.06 + (x / 1080) * 2.88) + Math.sin(x * 0.033) * 8 - rand() * 12;
    rect(x, y, 1, 1000 - y, ink);
    if (rand() < 0.46) {
      const top = y - rand() * 68;
      const dx = rand() * 26 - 13;
      stroke([[x, y + 3], [x + dx, top]], ink, 1.8);
      if (rand() > 0.83) disk(x + dx, top, 1 + rand() * 2, lights);
    }
  }
  for (let i = 0; i < 60; i += 1) {
    const x = rand() * 1080;
    const y = 810 + rand() * 130;
    if (rand() < 0.7 && x > 230 && x < 890) continue;
    illuminate(x, y, 10, `${lights}57`);
    disk(x, y, rand() * 2.5, lights);
  }
  const pixels = ctx.getImageData(0, 0, CARD_WIDTH, CARD_HEIGHT);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const noise = (rand() - 0.5) * (7 + 11 * Math.min(1, Math.max(0, (970 - i / 4320) / 160)));
    for (let j = 0; j < 3; j += 1) pixels.data[i + j] += noise;
  }
  ctx.putImageData(pixels, 0, 0);
}

function paintMoonCoast(ctx: CanvasRenderingContext2D) {
  const { gradient, rect, disk, stroke, shape, illuminate, sparkle, texture } = createDrawHelpers(ctx);
  const random = randomGenerator(190);
  const deep = '#041529';
  rect(0, 0, CARD_WIDTH, CARD_HEIGHT, gradient(0, 710, [[0, '#040f25'], [0.53, '#094578'], [1, '#41c6d3']]));
  illuminate(540, 605, 506, '#68f9ff87');
  for (let i = 0; i < 850; i += 1) disk(random() * 1080, random() * 670, random() * 1.9, '#fffaff99');
  for (let i = 0; i < 20; i += 1) sparkle(random() * 1080, random() * 560, random() * 7, '#e9fdff');
  for (const x of [22, 745]) {
    shape([[x, 332], [x + 316, 159], [x + 1, 335]], '#cefbff72');
    illuminate(x, 334, 19, '#e5fffd96');
  }
  illuminate(540, 583, 290, '#cefeffa6');
  disk(540, 583, 126, gradient(457, 709, [[0, '#fffcd7'], [1, '#abfdff']]));
  ctx.save();
  ctx.beginPath();
  ctx.arc(540, 583, 126, 0, 7);
  ctx.clip();
  for (let i = 0; i < 115; i += 1) disk(414 + random() * 252, 457 + random() * 252, random() * 18, '#4caaba11');
  ctx.restore();
  for (let j = 0; j < 3; j += 1) {
    for (let x = 0; x < 1080; x += 2) {
      const h = (Math.cos(x / 73 + j) * 32 + Math.sin(x / 45) * 12 + random() * 4 + 124) * Math.abs(x - 540) / 540;
      rect(x, 694 - h + j * 29, 2, h + 8, ['#328aa8', '#1b6090', '#10436a'][j]);
    }
  }
  rect(0, 692, 1080, 748, gradient(692, 1020, [[0, '#197d99'], [0.63, '#053552'], [1, deep]]));
  for (let i = 0; i < 3600; i += 1) {
    const x = random() * 1080;
    const y = random() * 246;
    const glint = Math.abs(x - 540) < random() * (120 + y * 0.29);
    rect(x, 692 + y, random() * (12 + y * 0.16), 1 + random() * 2, glint ? '#afffff96' : random() < 0.65 ? '#56f6f738' : '#06274e60');
  }
  shape([[863, 492], [180, 411], [430, 634]], '#fbffe526');
  shape([[0, 669], [76, 681], [214, 745], [0, 822]], deep);
  shape([[660, 757], [799, 668], [927, 651], [1080, 576], [1080, 906], [898, 801]], deep);
  shape([[824, 682], [846, 520], [882, 520], [907, 682]], '#12314a');
  shape([[824, 682], [846, 520], [860, 520], [845, 682]], '#b2dcca');
  rect(831, 508, 66, 12, deep);
  rect(841, 471, 46, 37, '#ffedab');
  shape([[828, 472], [864, 440], [900, 472]], deep);
  stroke([[864, 440], [864, 420]], deep, 3);
  illuminate(863, 490, 82, '#ffe8a7bb');
  for (const x of [855, 875]) rect(x, 472, 3, 37, deep);
  for (const y of [548, 594, 640]) rect(859, y, 9, 19, '#ffe4a6');
  shape([[293, 748], [348, 652], [348, 743]], deep);
  shape([[356, 738], [356, 681], [390, 738]], '#144b61');
  shape([[284, 755], [398, 747], [380, 766], [302, 768]], deep);
  stroke([[352, 646], [352, 757]], deep, 3);
  rect(0, 777, 1080, 663, gradient(777, 973, [[0, `${deep}00`], [1, deep]]));
  for (let i = 0; i < 64; i += 1) disk(random() * 1080, 790 + random() * 134, random() * 3, '#54fffb9c');
  texture(11);
}

function paintRecordSleeve(ctx: CanvasRenderingContext2D) {
  const { rect, disk, label, vinyl, texture } = createDrawHelpers(ctx);
  const paper = '#f7efdb';
  const red = '#e73620';
  const ink = '#191914';
  rect(0, 0, CARD_WIDTH, CARD_HEIGHT, paper);
  rect(0, 152, CARD_WIDTH, 633, red);
  for (let i = 0; i < 32; i += 1) rect(0, 152 + i * 20, CARD_WIDTH, 1, '#77150d34');
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 152, CARD_WIDTH, 633);
  ctx.clip();
  ctx.translate(956, 449);
  ctx.scale(4.6, 4.6);
  vinyl(0, 0, 94, '#ef4623');
  disk(0, 0, 30, paper);
  disk(0, 0, 4, ink);
  for (let i = 0; i < 8; i += 1) rect(-15, 10 + i * 1.35, 30, 0.45, ink);
  label('OM', 0, -7, 14, 900, ink, 'center', -0.8);
  ctx.restore();
  for (let x = 65; x < 1016; x += 7) rect(x, 1093, 3, 4, ink);
  rect(64, 165, 3, 38, paper);
  rect(48, 183, 35, 3, paper);
  for (let x = 62; x < 1008; x += 9) rect(x, 1380, 3 + (x % 5), 18, ink);
  texture(19);
}

function paintInkLandscape(ctx: CanvasRenderingContext2D) {
  const { gradient, rect, disk, stroke, shape, texture } = createDrawHelpers(ctx);
  const random = randomGenerator(223);
  const paper = '#f6f2e5';
  rect(0, 0, CARD_WIDTH, CARD_HEIGHT, paper);
  disk(796, 498, 114, '#d45338');
  for (let j = 0; j < 5; j += 1) {
    const tone = ['#cbdbcc', '#a6c2b9', '#759e97', '#366764', '#143c40'][j];
    let noise = 0;
    const fill = gradient(407 + j * 90, 720 + j * 64, [[0, tone], [1, paper]]);
    for (let x = 0; x < 1080; x += 1) {
      noise = noise * 0.978 + (random() - 0.5) * 7;
      const y = 557 + j * 88 + Math.sin(x / 142 + j * 1.7) * 97 + Math.cos(x / 58 - j * 0.91) * 30 + noise;
      rect(x, y, 1, 1080 - y, fill);
      if (j > 1 && random() < 0.19) {
        const height = random() * 34;
        shape([[x - 6, y + 2], [x, y - height], [x + 7, y + 5]], `${tone}90`);
      }
    }
  }
  rect(0, 740, 1080, 342, gradient(740, 953, [[0, `${paper}00`], [1, paper]]));
  for (let i = 0; i < 500; i += 1) rect(random() * 1080, 837 + random() * 178, random() * 82, random() * 2, '#69958732');
  for (const [x, y, r] of [[440, 493, 1], [483, 468, 0.7], [525, 479, 0.5], [572, 450, 0.66], [575, 515, 0.46], [616, 484, 0.5]]) {
    stroke([[x - 19 * r, y - 8 * r], [x - 6 * r, y - 6 * r], [x, y], [x + 6 * r, y - 10 * r], [x + 18 * r, y - 13 * r]], '#193733', 3 * r);
  }
  shape([[345, 886], [414, 898], [535, 887], [506, 907], [387, 909]], '#192e2d');
  disk(424, 862, 8, '#192e2d');
  shape([[408, 893], [425, 866], [440, 892]], '#192e2d');
  stroke([[401, 845], [480, 926]], '#192e2d', 3);
  for (let i = 0; i < 3; i += 1) rect(388 + i * 12, 917 + i * 9, 110 - i * 21, 2, '#799287');
  rect(68, 1165, 944, 2, '#7d988f');
  texture(20);
}

function paintCassette(ctx: CanvasRenderingContext2D) {
  const { gradient, rect, disk, shape, rounded, sparkle, texture } = createDrawHelpers(ctx);
  const ink = '#291844';
  const cream = '#fff2c6';
  const pink = '#ff79bc';
  rect(0, 0, CARD_WIDTH, CARD_HEIGHT, gradient(0, CARD_HEIGHT, [[0, '#ffbde5'], [0.55, '#b09afa'], [1, '#ffc7d3']]));
  for (let x = 0; x < 1080; x += 50) {
    for (let y = 0; y < 1440; y += 50) disk(x, y, 3, '#fefcff60');
  }
  for (const [x, y, r] of [[109, 253, 54], [945, 408, 73], [89, 684, 56], [971, 837, 46], [184, 462, 23], [858, 164, 21]]) {
    sparkle(x, y, r + 8, ink);
    sparkle(x, y, r, cream);
  }
  ctx.save();
  ctx.translate(536, 649);
  ctx.rotate(-0.09);
  ctx.scale(0.938, 0.938);
  rounded(-353, -188, 743, 454, 38, ink);
  rounded(-370, -210, 740, 450, 36, ink);
  rounded(-360, -200, 720, 430, 30, pink);
  rounded(-321, -161, 642, 293, 26, ink);
  rounded(-312, -152, 624, 275, 19, cream);
  for (let j = 0; j < 4; j += 1) rect(-311, -50 + j * 38, 622, 38, ['#ff9940', '#fe567f', '#8978fc', '#61e9ed'][j]);
  rounded(-238, -48, 476, 147, 74, ink);
  rounded(-92, -9, 184, 70, 8, '#675580');
  rect(-89, 42, 178, 13, '#19152e');
  for (const x of [-160, 160]) {
    disk(x, 25, 57, cream);
    disk(x, 25, 32, ink);
    for (let i = 0; i < 8; i += 1) disk(x + Math.cos(i * 0.785) * 31, 25 + Math.sin(i * 0.785) * 31, 7, cream);
  }
  for (const x of [-333, 333]) {
    for (const y of [-173, 202]) {
      disk(x, y, 12, ink);
      rect(x - 7, y - 2, 14, 4, cream);
      rect(x - 2, y - 7, 4, 14, cream);
    }
  }
  shape([[-245, 228], [-210, 149], [210, 149], [245, 228]], ink);
  for (const x of [-165, -107, 107, 165]) disk(x, 191, 12, pink);
  ctx.restore();
  for (let i = 0; i < 2; i += 1) {
    for (let j = 0; j < 36; j += 1) {
      if ((i + j) % 2 === 0) rect(j * 30, 1380 + i * 30, 30, 30, ink);
    }
  }
  rounded(56, 923, 976, 438, 38, ink);
  rounded(45, 911, 976, 438, 38, ink);
  rounded(54, 920, 958, 420, 30, '#fff6de');
  texture(10);
}

const SCENE_PAINTERS = [paintSunsetTrain, paintMoonCoast, paintRecordSleeve, paintInkLandscape, paintCassette];
const cachedScenes: Array<HTMLCanvasElement | null> = [null, null, null, null, null];

function getSceneBuffer(themeId: number): HTMLCanvasElement {
  const safeId = Math.max(0, Math.min(SCENE_PAINTERS.length - 1, themeId));
  const existing = cachedScenes[safeId];
  if (existing) return existing;
  const offscreen = document.createElement('canvas');
  offscreen.width = CARD_WIDTH;
  offscreen.height = CARD_HEIGHT;
  const offCtx = offscreen.getContext('2d');
  if (offCtx) {
    SCENE_PAINTERS[safeId](offCtx);
  }
  cachedScenes[safeId] = offscreen;
  return offscreen;
}

export interface RenderListeningCardOptions {
  canvas: HTMLCanvasElement;
  themeId: number;
  personal: boolean;
  roomName: string;
  period: ListeningCardPeriodStats;
  qrImage: HTMLImageElement | null;
}

export function renderListeningCard({
  canvas,
  themeId,
  personal,
  roomName,
  period,
  qrImage,
}: RenderListeningCardOptions): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const id = Math.max(0, Math.min(LISTENING_CARD_THEMES.length - 1, themeId));
  const themeMeta = LISTENING_CARD_THEMES[id];
  const { rect, disk, stroke, rounded, label, fit, vinyl, duration, setLetterSpacing } = createDrawHelpers(ctx);

  ctx.save();
  ctx.lineCap = 'round';
  setLetterSpacing(0);
  ctx.drawImage(getSceneBuffer(id), 0, 0);

  const paper = '#fff7e9';
  const ink = '#1a1915';
  const jade = '#163f3d';
  const purple = '#291844';

  const displayRoom = truncateCardRoomName(roomName, themeMeta.maxNameChars);
  const title = personal ? '我的听歌记录' : '房间听歌记录';
  const roomClock = formatDurationClock(period.room.durationSec);
  const meClock = formatDurationClock(period.me.durationSec);
  const headline = personal ? formatDurationHeadline(period.me.durationSec) : formatCount(period.peak);
  const momentText = period.peak > 0 && period.peakMoment ? period.peakMoment : '暂无峰值';
  const caption = personal
    ? `${period.label} · 实际听歌时长`
    : `${period.label}同时收听峰值  /  ${momentText}`;
  const songTitle = personal ? '我听得最多的歌' : '房间播放最多的歌';
  const topSong = personal ? period.me.topSong : period.room.topSong;
  const songLine1 = topSong?.name || '暂无播放记录';
  const songLine2 = topSong ? `${topSong.artist}  ·  ${formatCount(topSong.count)} 次` : '一起来听第一首歌';

  const isSingleDay = period.id === 'today' || period.id === 'yesterday';
  const entries: Array<[string, string, string]> = personal
    ? [
      [formatCount(period.me.listenCount), '次', '听歌次数'],
      [formatCount(period.me.uniqueSongCount), '首', '不同歌曲'],
      isSingleDay
        ? [formatCount(period.me.requestedCount), '首', '我点的歌']
        : [formatCount(period.me.activeDayCount), '天', '听歌天数'],
    ]
    : [
      [roomClock, '', '实际播放时长'],
      [formatCount(period.room.playCount), '次', '播放次数'],
      [formatCount(period.room.listenerCount), '人', '累计听众'],
    ];

  const brand = (color: string) => {
    [20, 42, 28, 47, 19].forEach((h, i) => stroke([[67 + i * 12, 80 - h / 2], [67 + i * 12, 80 + h / 2]], color, 7));
    label('OpenMusic', 135, 95, 42, 700, color, 'left', -1.5);
    label(period.dateLabel, 1010, 94, 34, 500, color, 'right', 1);
  };

  const centered = (y: number, color: string, size: number) => {
    fit(personal ? headline : `${headline} 人`, 540, y, personal ? size * 0.65 : size, 845, color, 'center', 850);
    label(caption, 540, y + 65, 37, 600, color, 'center', 1);
  };

  const row = (y: number, color: string, secondary: string) => {
    const left = personal ? [74, 420, 752] : [74, 470, 757];
    const width = personal ? [282, 266, 232] : [350, 235, 230];
    entries.forEach(([value, unit, desc], i) => {
      const x = left[i] + (id === 4 && i === 0 ? 15 : 0);
      if (i) rect(x - 43, y - 23, 2, 111, `${secondary}60`);
      label(desc, x, y, 34, 500, secondary);
      if (unit === '') {
        duration(x - 3, y + 85, value, 67, 29, color, width[i] - (id === 4 ? 30 : 0));
      } else {
        fit(`${value} ${unit}`, x, y + 85, 61, width[i], color);
      }
    });
  };

  const songBlock = (x: number, y: number, color: string, secondary: string, width: number) => {
    label(songTitle, x, y, 32, 600, secondary);
    fit(songLine1, x - 2, y + 72, 56, width, color);
    fit(songLine2, x, y + 128, 34, width, color, 'left', 500);
  };

  const invite = (x: number, y: number, color: string, size = 198, pad = 6) => {
    if (qrImage && qrImage.naturalWidth > 0) {
      rounded(x - pad, y - pad, size + pad * 2, size + pad * 2, 14, '#ffffff');
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(qrImage, x, y, size, size);
      ctx.imageSmoothingEnabled = true;
    }
    const labelSize = size < 180 ? 26 : 28;
    const labelGap = size < 180 ? 34 : 36;
    label('扫码一起听', x + size / 2, y + size + labelGap, labelSize, 650, color, 'center', 1.5);
  };

  if (id === 0) {
    brand(paper);
    const w = label(displayRoom, 68, 211, Math.min(64, Math.floor(512 / Math.max(1, Array.from(displayRoom).length))), 700, paper, 'left', 1);
    rect(w + 101, 169, 2, 42, '#fff4eb75');
    label(title, w + 131, 205, 37, 500, paper);
    if (personal) {
      duration(57, 403, meClock, 192, 46, paper, 625);
      label(caption, 74, 479, 38, 500, paper);
    } else {
      const size = label(headline, 57, 418, 225, 750, paper, 'left', -12);
      label('人', size + 90, 347, 50, 600, paper);
      label('同时在听', size + 90, 413, 49, 650, paper, 'left', 2);
      label(`${period.id === 'total' ? '历史峰值' : `${period.label}峰值`}   /   ${momentText}`, 74, 490, 36, 500, paper);
    }
    row(972, paper, '#c6b4b1');
    rounded(54, 1131, 972, 258, 26, '#f4e8d5');
    for (let i = 0; i < 15; i += 1) rect(768, 1143 + i * 16, 2, 9, '#45344357');
    disk(769, 1131, 15, '#1b151f');
    disk(769, 1389, 15, '#1b151f');
    vinyl(184, 1257, 90, '#ef7049');
    songBlock(305, 1208, '#321f26', '#8c4d37', 427);
    invite(805, 1152, ink, 184, 6);
  } else if (id === 1) {
    brand('#c9f7ff');
    fit(`${displayRoom}  ·  ${title}`, 540, 191, 41, 945, paper, 'center', 600);
    centered(359, paper, 169);
    row(975, '#eeffff', '#9ad3e6');
    rect(72, 1111, 931, 2, '#9ad3e655');
    for (let j = 0; j < 38; j += 1) rect(76 + j * 15, 1164, 7, 15 + Math.sin(j * 0.75) * 9, '#9df2ee');
    songBlock(75, 1243, paper, '#9ad3e6', 642);
    invite(808, 1149, '#9ad3e6');
  } else if (id === 2) {
    brand(ink);
    fit(displayRoom, 60, 304, 74, 464, paper);
    label(title, 65, 370, 37, 600, paper, 'left', 4);
    if (personal) {
      const [hPart, mPart] = meClock.split(':');
      fit(`${hPart} 小时`, 57, 508, 118, 430, paper);
      fit(`${mPart} 分`, 57, 640, 118, 430, paper);
    } else {
      fit(headline, 45, 643, 307, 462, paper, 'left', 900);
    }
    label(personal ? `${period.label}实际听歌时长` : '人同时在听', 67, 725, 44, 650, paper);
    label(personal ? '我的听歌统计' : caption, 66, 865, 40, 700, ink);
    rect(66, 902, 945, 4, ink);
    row(967, ink, '#645747');
    songBlock(70, 1174, ink, '#c93520', 657);
    invite(810, 1122, ink);
  } else if (id === 3) {
    brand(jade);
    const serif = '"STKaiti","KaiTi","Songti SC","SimSun",serif';
    const chars = Array.from(displayRoom);
    const step = Math.min(73, Math.floor(363 / Math.max(1, chars.length)));
    chars.forEach((char, i) => fit(char, 953, 205 + i * step, step - 6, 74, jade, 'center', 600, serif));
    rounded(929, 530, 52, 94, 7, '#b73522');
    label('听', 955, 569, 33, 600, paper, 'center');
    label('歌', 955, 609, 33, 600, paper, 'center');
    label(title, 74, 206, 39, 500, jade, 'left', 9);
    fit(personal ? headline : `${headline} 人`, 65, 355, personal ? 103 : 159, 769, jade, 'left', 600, serif);
    label(caption, 75, 426, 37, 500, jade);
    row(1042, jade, '#537169');
    songBlock(72, 1234, jade, '#9c4934', 650);
    invite(811, 1186, jade);
  } else {
    ctx.save();
    ctx.translate(536, 649);
    ctx.rotate(-0.09);
    ctx.scale(0.938, 0.938);
    fit(displayRoom, 0, -78, 54, 562, purple, 'center', 800);
    ctx.restore();
    brand(purple);
    label(title, 540, 173, 36, 700, purple, 'center', 3);
    ctx.save();
    ctx.translate(540, 339);
    ctx.rotate(-0.054);
    const value = personal ? headline : `${headline} 人`;
    fit(value, 7, 10, personal ? 112 : 181, 725, purple, 'center', 900);
    fit(value, 0, 0, personal ? 112 : 181, 725, '#fff7d6', 'center', 900);
    ctx.restore();
    label(caption, 540, 405, 36, 700, purple, 'center');
    row(970, purple, '#74465f');
    rect(84, 1084, 900, 3, purple);
    songBlock(85, 1154, purple, '#9c3467', 672);
    invite(800, 1109, purple, 172, 7);
  }

  ctx.restore();
}

export type MusicAccountPlatform = 'netease' | 'tencent' | 'kugou' | 'qishui';
export type KugouEdition = 'lite' | 'standard';

export const MUSIC_VERIFICATION_SANDBOX =
  'allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-same-origin';

export const KUGOU_EDITION_META: Record<KugouEdition, {
  label: string;
  shortLabel: string;
  hint: string;
  waiting: string;
  qrInstruction: string;
}> = {
  lite: {
    label: '酷狗概念版',
    shortLabel: '概念版',
    hint: '可每日自动领概念 VIP',
    waiting: '打开酷狗概念版 / 酷狗音乐 App 扫码',
    qrInstruction: '使用酷狗概念版 / 酷狗音乐 App 扫码',
  },
  standard: {
    label: '酷狗正版',
    shortLabel: '正版',
    hint: '支持正版 VIP / 超级 VIP',
    waiting: '打开酷狗音乐 App 扫码',
    qrInstruction: '使用酷狗音乐 App 扫码',
  },
};

export function normalizeKugouEdition(value: unknown): KugouEdition | undefined {
  const raw = textValue(value).toLowerCase();
  if (raw === 'lite' || raw === 'concept' || raw === 'youth') return 'lite';
  if (raw === 'standard' || raw === 'default' || raw === 'normal' || raw === 'official') return 'standard';
  return undefined;
}

export function isAlreadySharedCode(code?: string): boolean {
  return typeof code === 'string' && code.startsWith('MUSIC_ACCOUNT_ALREADY_SHARED');
}

export interface MusicAccountQrSession {
  platform: MusicAccountPlatform;
  kugouPlatform?: KugouEdition;
  sessionId?: string;
  qrimg?: string;
  message?: string;
}

export function textValue(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  return '';
}

export function unwrapQrPayload(data: unknown): Record<string, unknown> {
  let current = data && typeof data === 'object' && !Array.isArray(data)
    ? data as Record<string, unknown>
    : {};
  for (let i = 0; i < 2; i += 1) {
    const nested = current.data || current.result;
    if (!nested || typeof nested !== 'object' || Array.isArray(nested)) break;
    current = nested as Record<string, unknown>;
  }
  return current;
}

export function normalizeQrStatus(value: unknown): string {
  const raw = textValue(value).toLowerCase();
  if (raw === '0' || raw === 'waiting' || raw === 'wait' || raw === 'pending') return 'waiting';
  if (raw === '1' || raw === 'scanned' || raw === 'scan' || raw === '已扫码') return 'scanned';
  if (raw === '2' || raw === 'confirmed' || raw === 'confirm' || raw === 'success' || raw === 'authorized') return 'confirmed';
  if (raw === '3' || raw === 'expired' || raw === 'expire' || raw === 'timeout') return 'expired';
  if (raw === 'error' || raw === 'failed' || raw === 'fail') return 'error';
  return raw;
}

export function normalizeQrImage(value: unknown): string {
  const raw = textValue(value);
  if (!raw) return '';
  if (raw.startsWith('data:image/')) return raw;
  if (/^[a-z\d+/]+=*$/i.test(raw) && raw.length > 100) return `data:image/png;base64,${raw}`;
  return raw;
}

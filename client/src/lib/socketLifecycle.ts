export type SocketHealthTrigger =
  | 'foreground'
  | 'online'
  | 'background_tick'
  | 'media_action'
  | 'track_ended';

export type SocketHealthAction = 'none' | 'reconnect_now' | 'probe';

/** 切回前台/联网后若距离上次收包超过该时长，主动探活识别半开僵尸连接 */
export const FOREGROUND_PROBE_SILENCE_MS = 3_500;
/** 切回前台时即使底层 Engine.IO 心跳仍在线，超过该时长未收到房间事件也要核对房间状态 */
export const FOREGROUND_ROOM_AUDIT_MS = 15_000;
/** 后台播放期间服务端 pingInterval=10s，超过 32s 无任何入站包（含 pong）即主动探活 */
export const BACKGROUND_PROBE_SILENCE_MS = 32_000;
/** 后台挂机期间即使传输层 ping 正常，也每隔该时长用 client_ping 核对房间/曲目是否脱节 */
export const BACKGROUND_ROOM_AUDIT_MS = 45_000;
/** 锁屏按键前，超过 1.5s 无入站包先探活 */
export const ACTION_PROBE_SILENCE_MS = 1_500;
/** client_ping 探活超时（毫秒）；超时即判定半开僵尸连接 */
export const SOCKET_PING_TIMEOUT_MS = 2_800;
/** 同窗口内防抖（visibilitychange + pageshow + focus 常同时触发） */
export const SOCKET_PROBE_COOLDOWN_MS = 2_500;
/** 后台 Worker 守护巡检周期（毫秒） */
export const SOCKET_WATCHDOG_INTERVAL_MS = 12_000;

export interface ClientPingReply {
  ok?: boolean;
  serverNowMs?: number;
  inRoom?: boolean;
  trackId?: string | null;
  isPlaying?: boolean;
  playbackVersion?: number;
}

export function decideSocketHealthAction(input: {
  connected: boolean;
  lastInboundAt: number;
  lastProbeAt: number;
  now: number;
  trigger: SocketHealthTrigger;
  /** 最近一次收到真实房间/播放事件的时间；未传时保持旧行为 */
  lastRoomEventAt?: number;
}): SocketHealthAction {
  if (!input.connected) {
    return 'reconnect_now';
  }

  const silenceMs = input.lastInboundAt > 0
    ? Math.max(0, input.now - input.lastInboundAt)
    : Number.POSITIVE_INFINITY;
  const sinceProbeMs = input.lastProbeAt > 0
    ? Math.max(0, input.now - input.lastProbeAt)
    : Number.POSITIVE_INFINITY;
  const roomSilenceMs = typeof input.lastRoomEventAt === 'number' && input.lastRoomEventAt > 0
    ? Math.max(0, input.now - input.lastRoomEventAt)
    : null;

  if (input.trigger === 'track_ended') {
    // 曲末切歌异常/未推进：不受底层 Engine.IO ping 掩盖，冷却后直接核对房间状态
    return sinceProbeMs >= 1_000 ? 'probe' : 'none';
  }

  if (input.trigger === 'media_action') {
    if (sinceProbeMs < 1_000) return 'none';
    return silenceMs >= ACTION_PROBE_SILENCE_MS ? 'probe' : 'none';
  }

  if (sinceProbeMs < SOCKET_PROBE_COOLDOWN_MS) {
    return 'none';
  }

  if (input.trigger === 'foreground' || input.trigger === 'online') {
    if (silenceMs >= FOREGROUND_PROBE_SILENCE_MS) return 'probe';
    if (roomSilenceMs !== null && roomSilenceMs >= FOREGROUND_ROOM_AUDIT_MS) return 'probe';
    return 'none';
  }

  if (silenceMs >= BACKGROUND_PROBE_SILENCE_MS) {
    return 'probe';
  }
  if (
    roomSilenceMs !== null
    && roomSilenceMs >= BACKGROUND_ROOM_AUDIT_MS
    && sinceProbeMs >= BACKGROUND_ROOM_AUDIT_MS
  ) {
    return 'probe';
  }
  return 'none';
}

export function doesPingIndicateRoomDesync(
  reply: ClientPingReply | null | undefined,
  local: {
    trackId: string | null;
    isPlaying: boolean;
    playbackVersion: number;
  },
): boolean {
  if (!reply || reply.ok !== true || reply.inRoom !== true) {
    return true;
  }
  const serverTrackId = reply.trackId ?? null;
  if (serverTrackId !== local.trackId) {
    return true;
  }
  if (Boolean(reply.isPlaying) !== local.isPlaying) {
    return true;
  }
  const serverVersion = Number(reply.playbackVersion || 0);
  if (Number.isFinite(serverVersion) && serverVersion > local.playbackVersion) {
    return true;
  }
  return false;
}

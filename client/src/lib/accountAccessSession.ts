import { assertDeviceSession, createDeviceProof, reloadDeviceKeysIfChanged, reportCurrentDeviceKeyMismatch, resetDeviceKeyCache, setDeviceSession, syncDeviceClockFromServer, syncDeviceSessionFromServer } from './deviceProof';
import { assertAccountSessionResponse, createAccountSessionSupersededError, isExplicitAccountDenial, isValidSessionMetadata } from './accountSessionRecovery';
import { ACCOUNT_SESSION_REVISION_KEY, announceAccountTokenRefreshed, isAccountSessionRevisionEvent, notifyLocalAccountTokenRefreshed } from './accountSessionSignal';

export type AccountSessionMetadata = { sessionId?: string; deviceKeyId?: string | null; deviceMigrationRequired?: boolean; expiresAt: number; refreshExpiresAt: number; serverTime: number };

export const PROACTIVE_REFRESH_WINDOW_MS = 15 * 60_000;
export const MIN_REFRESH_EXTEND_MS = 60_000;
const SESSION_PRECHECK_TIMEOUT_MS = 8_000;
const REFRESH_REQUEST_TIMEOUT_MS = 25_000;
const DEVICE_MIGRATE_TIMEOUT_MS = 12_000;

let accessDeadline = 0;
let refreshDeadline = 0;
let accessExpiresAt = 0;
let refreshPromise: Promise<boolean> | null = null;
let refreshPromiseGeneration = '';
let lastRefreshedProfile: { generation: string; account: unknown } | null = null;
let generation = 0;
let refreshAllowed = false;
let anonymousAccess = false;
let sessionTask: Promise<unknown> = Promise.resolve();

/** 仅当访问凭据已过期或临期且刷新凭据仍能有效延后截止时间时，才需要主动续期 */
export function shouldProactivelyRefreshAccess(accessDeadlineMs: number, refreshDeadlineMs: number, now = Date.now()): boolean {
  if (!Number.isFinite(accessDeadlineMs) || accessDeadlineMs <= 0) return false;
  if (!Number.isFinite(refreshDeadlineMs) || refreshDeadlineMs <= now) return false;
  if (accessDeadlineMs - now > PROACTIVE_REFRESH_WINDOW_MS) return false;
  if (accessDeadlineMs <= now) return true;
  return refreshDeadlineMs - accessDeadlineMs > MIN_REFRESH_EXTEND_MS;
}

export function isSessionMetadataRefreshNeeded(session: AccountSessionMetadata): boolean {
  return shouldProactivelyRefreshAccess(session.expiresAt, session.refreshExpiresAt, session.serverTime);
}

export function canSkipSessionRefresh(session: AccountSessionMetadata): boolean {
  return session.expiresAt > session.serverTime && !isSessionMetadataRefreshNeeded(session);
}

export function didSessionExpiryAdvance(previousExpiresAt: number, nextExpiresAt: number): boolean {
  return Number.isFinite(nextExpiresAt) && nextExpiresAt > Math.max(0, previousExpiresAt);
}

export function hasAnonymousAccess(): boolean {
  return anonymousAccess;
}

export function hasVerifiedAccountSession(): boolean {
  return anonymousAccess || (accessDeadline > Date.now() + 60_000);
}

export function setAnonymousAccess(allowed: boolean): void {
  anonymousAccess = allowed;
}

export function getAccountSessionGeneration(): string {
  let revision = '';
  try { revision = localStorage.getItem(ACCOUNT_SESSION_REVISION_KEY) || ''; } catch {}
  return `${generation}:${revision}`;
}

export function runAccountSessionTask<Result>(task: () => Promise<Result>): Promise<Result> {
  const run = async (): Promise<Result> => typeof navigator !== 'undefined' && navigator.locks
    ? await navigator.locks.request('openmusic:account-session', async () => await task())
    : await task();
  const pending = sessionTask.then(run, run);
  sessionTask = pending.catch(() => undefined);
  return pending;
}

export function updateAccountAccess(session: AccountSessionMetadata | null | undefined, refreshAvailable = false): void {
  if (!session || !Number.isFinite(session.expiresAt) || !Number.isFinite(session.refreshExpiresAt) || !Number.isFinite(session.serverTime)) {
    accessDeadline = 0;
    refreshDeadline = 0;
    accessExpiresAt = 0;
    refreshAllowed = refreshAvailable;
    return;
  }
  setDeviceSession(session.sessionId || '', session.serverTime);
  anonymousAccess = false;
  accessDeadline = Date.now() + session.expiresAt - session.serverTime;
  refreshDeadline = Date.now() + session.refreshExpiresAt - session.serverTime;
  accessExpiresAt = session.expiresAt;
  refreshAllowed = true;
}

// 仅清空本地访问凭据截止时间，保留续期资格，避免并发 401/探测误伤在途续期任务
export function invalidateAccountAccess(): void {
  accessDeadline = 0;
  refreshDeadline = 0;
  accessExpiresAt = 0;
}

export function forgetAccountAccess(): void {
  generation += 1;
  lastRefreshedProfile = null;
  anonymousAccess = false;
  resetDeviceKeyCache();
  updateAccountAccess(null);
}

export async function waitForAccountRefresh(): Promise<void> {
  if (refreshPromise) await refreshPromise.catch(() => false);
}

// 调用方持有账户任务锁时也可使用，不嵌套获取同一把锁
export async function migrateAccountDevice(signal?: AbortSignal): Promise<AccountSessionMetadata> {
  const revision = getAccountSessionGeneration();
  const response = await fetch('/api/auth/device-migrate', {
    method: 'POST', credentials: 'include', cache: 'no-store', signal,
    headers: { 'X-OpenMusic-Request': '1', 'X-OpenMusic-Device': await createDeviceProof('POST', '/api/auth/device-migrate', '', true, signal) },
  });
  const data = await response.json().catch(() => ({})) as { ok?: boolean; session?: AccountSessionMetadata; code?: string; error?: string };
  if (revision !== getAccountSessionGeneration()) throw createAccountSessionSupersededError('账户已变化，请重新操作');
  if (!response.ok || !data.ok || !isValidSessionMetadata(data.session)) {
    throw Object.assign(new Error(data.error || '账户设备升级暂不可用，请稍后重试'), { code: data.code, status: response.status });
  }
  await assertDeviceSession(data.session.deviceKeyId);
  if (revision !== getAccountSessionGeneration()) throw createAccountSessionSupersededError('账户已变化，请重新操作');
  return data.session;
}

function runWithStageTimeout<Result>(timeoutMs: number, task: (signal: AbortSignal) => Promise<Result>): Promise<Result> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  return task(controller.signal).finally(() => { window.clearTimeout(timer); });
}

export function getLastRefreshedAccountProfile<T>(): T | null {
  return lastRefreshedProfile?.generation === getAccountSessionGeneration() ? lastRefreshedProfile.account as T : null;
}

export function refreshAccountAccess(): Promise<boolean> {
  const currentGeneration = getAccountSessionGeneration();
  if (refreshPromise && refreshPromiseGeneration === currentGeneration) return refreshPromise;
  if (!refreshAllowed) return Promise.resolve(false);
  const assertCurrent = () => {
    if (currentGeneration !== getAccountSessionGeneration()) throw createAccountSessionSupersededError('账户已变化，请重新验证');
  };
  const request = async () => {
    assertCurrent();
    if (!refreshAllowed) return false;
    lastRefreshedProfile = null;
    const previousExpiresAt = accessExpiresAt;
    if (typeof navigator !== 'undefined' && navigator.locks) {
      const { response: current, state } = await runWithStageTimeout(SESSION_PRECHECK_TIMEOUT_MS, async (signal) => {
        const response = await fetch('/api/auth/session', {
          credentials: 'include', cache: 'no-store', signal,
        });
        const parsed = await response.json().catch(() => ({})) as {
          authenticated?: boolean;
          session?: AccountSessionMetadata;
          deviceSessionId?: string;
          serverTime?: number;
          code?: string;
        };
        return { response, state: parsed };
      });
      if (current.ok) assertAccountSessionResponse(state);
      assertCurrent();
      if (current.ok && !state.authenticated && state.deviceSessionId) {
        setDeviceSession(state.deviceSessionId, state.serverTime);
      } else if (current.ok && state.authenticated && state.session) {
        // 临期主动续期前同样同步最新服务端时间，防止休眠唤醒后时钟漂移触发设备证明失效
        setDeviceSession(state.session.sessionId || '', state.session.serverTime);
      }
      if (current.ok && state.authenticated && state.session?.deviceMigrationRequired) {
        state.session = await runWithStageTimeout(DEVICE_MIGRATE_TIMEOUT_MS, (signal) => migrateAccountDevice(signal));
        assertCurrent();
      }
      if (current.ok && state.authenticated && state.session && canSkipSessionRefresh(state.session)) {
        await assertDeviceSession(state.session.deviceKeyId);
        assertCurrent();
        updateAccountAccess(state.session);
        if (didSessionExpiryAdvance(previousExpiresAt, state.session.expiresAt)) {
          notifyLocalAccountTokenRefreshed();
        }
        return true;
      }
      if (!current.ok && !(current.status === 401 && isExplicitAccountDenial(state))) throw new Error('账户状态读取失败，请稍后重试');
    }
    const renew = async () => {
      const proof = await createDeviceProof('POST', '/api/auth/refresh');
      return runWithStageTimeout(REFRESH_REQUEST_TIMEOUT_MS, async (signal) => {
        const response = await fetch('/api/auth/refresh', {
          method: 'POST', credentials: 'include', cache: 'no-store',
          headers: { 'X-OpenMusic-Request': '1', 'X-OpenMusic-Device': proof }, signal,
        });
        const data = await response.json().catch(() => ({})) as { ok?: boolean; session?: AccountSessionMetadata; account?: unknown; error?: string; code?: string };
        return { response, data };
      });
    };
    let { response, data } = await renew();
    assertCurrent();
    if (response.status === 401 && data.code === 'ACCOUNT_DEVICE_CLOCK_SKEW' && await syncDeviceClockFromServer()) {
      assertCurrent();
      ({ response, data } = await renew());
      assertCurrent();
    }
    if (response.status === 401 && data.code === 'ACCOUNT_DEVICE_SESSION_MISMATCH' && await syncDeviceSessionFromServer()) {
      assertCurrent();
      ({ response, data } = await renew());
      assertCurrent();
    }
    if (response.status === 401 && data.code === 'ACCOUNT_DEVICE_PROOF_REPLAY') {
      ({ response, data } = await renew());
      assertCurrent();
    }
    if (response.status === 401 && data.code === 'ACCOUNT_DEVICE_PROOF_REQUIRED' && await reloadDeviceKeysIfChanged()) {
      assertCurrent();
      ({ response, data } = await renew());
      assertCurrent();
    }
    if (response.status === 401 && data.code === 'ACCOUNT_DEVICE_PROOF_REQUIRED') {
      // 旧访问令牌过期时，仍可用当前有效的刷新凭据完成绑定和续期
      let session: AccountSessionMetadata;
      try {
        session = await runWithStageTimeout(DEVICE_MIGRATE_TIMEOUT_MS, (signal) => migrateAccountDevice(signal));
      } catch (migrateError) {
        if (
          migrateError
          && typeof migrateError === 'object'
          && 'code' in migrateError
          && (migrateError as { code?: string }).code === 'ACCOUNT_DEVICE_PROOF_REQUIRED'
        ) {
          void reportCurrentDeviceKeyMismatch('refresh', 'refresh');
        }
        throw migrateError;
      }
      assertCurrent();
      updateAccountAccess(session);
      announceAccountTokenRefreshed();
      return true;
    }
    if ((response.status === 401 || response.status === 403) && isExplicitAccountDenial(data)) {
      updateAccountAccess(null);
      return false;
    }
    if (!response.ok || !data.ok || !isValidSessionMetadata(data.session)) throw new Error(data.error || '账户续期暂不可用，请稍后重试');
    await assertDeviceSession(data.session.deviceKeyId);
    assertCurrent();
    updateAccountAccess(data.session);
    if (data.account) lastRefreshedProfile = { generation: currentGeneration, account: data.account };
    if (didSessionExpiryAdvance(previousExpiresAt, data.session.expiresAt)) {
      announceAccountTokenRefreshed();
    }
    return true;
  };
  const pending = runAccountSessionTask(request).finally(() => {
    if (refreshPromise === pending) refreshPromise = null;
  });
  refreshPromiseGeneration = currentGeneration;
  refreshPromise = pending;
  return pending;
}

export function ensureFreshAccountAccess(): Promise<boolean> {
  if (anonymousAccess) return Promise.resolve(true);
  if (refreshPromise && refreshPromiseGeneration === getAccountSessionGeneration()) return refreshPromise;
  if (!accessDeadline) return refreshAccountAccess();
  const now = Date.now();
  if (shouldProactivelyRefreshAccess(accessDeadline, refreshDeadline, now)) {
    return refreshAccountAccess();
  }
  return Promise.resolve(accessDeadline > now);
}

if (typeof window !== 'undefined') {
  window.addEventListener('openmusic:account-session-changed', forgetAccountAccess);
  window.addEventListener('storage', (event) => {
    if (isAccountSessionRevisionEvent(event)) forgetAccountAccess();
  });
}

import RiskHumanVerificationGate from './RiskHumanVerificationGate';
import { accountSessionRetryDelay, isAccountSessionSupersededError, isExplicitAccountDenial } from '../lib/accountSessionRecovery';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Disc3 } from 'lucide-react';
import { Link } from 'react-router-dom';
import AccountAccess from './AccountAccess';
import MusicLoading from './MusicLoading';
import ErrorReportSolutionGate from './ErrorReportSolutionGate';
import PermanentDecisionGate from './PermanentDecisionGate';
import { fetchAccountSession, logoutAccount } from '../lib/accountAuth';
import { isAccountSessionRevisionEvent } from '../lib/accountSessionSignal';
import { stopSharedAudio } from '../lib/audioElement';
import { hasAnonymousAccess, hasVerifiedAccountSession } from '../lib/accountAccessSession';
import { isHostPageHidden, subscribeHostVisibility } from '../hooks/useVisualRenderPolicy';

export default function AccountGate({ children, onReady, allowPreview = false }: { children: ReactNode; onReady?: () => void; allowPreview?: boolean }) {
  const [authenticated, setAuthenticated] = useState<boolean | null>(() => (
    hasVerifiedAccountSession() ? true : null
  ));
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  useEffect(() => {
    let active = true;
    let generation = 0;
    let inFlight = false;
    let queued = false;
    let attempt = 0;
    let retryTimer: number | undefined;
    let lastVerifiedAt = 0;
    let explicitlyDenied = false;
    const PASSIVE_REFRESH_MIN_INTERVAL_MS = 5_000;
    const clearRetry = () => { if (retryTimer) window.clearTimeout(retryTimer); retryTimer = undefined; };
    const refresh = async (force = true) => {
      if (!active) return;
      if (inFlight) {
        if (force) queued = true;
        return;
      }
      if (force) explicitlyDenied = false;
      if (!force && (explicitlyDenied || (lastVerifiedAt > 0 && Date.now() - lastVerifiedAt < PASSIVE_REFRESH_MIN_INTERVAL_MS))) return;
      clearRetry();
      inFlight = true;
      const current = ++generation;
      try {
        const account = await fetchAccountSession();
        if (!active || current !== generation) return;
        const allowed = Boolean(account) || hasAnonymousAccess();
        explicitlyDenied = false;
        setAuthenticated(allowed);
        lastVerifiedAt = Date.now();
        setError(''); setRetrying(false); attempt = 0;
        if (!allowed) { stopSharedAudio(); onReadyRef.current?.(); }
      } catch (reason) {
        if (!active || current !== generation) return;
        if (isAccountSessionSupersededError(reason)) {
          queued = true;
          return;
        }
        lastVerifiedAt = 0;
        if (isExplicitAccountDenial(reason)) {
          explicitlyDenied = true;
          setAuthenticated(false); setRetrying(false);
          setError(reason instanceof Error ? reason.message : '账户会话已失效');
          stopSharedAudio();
        } else {
          // 暂时无法核验不等于未登录，保留已核验页面，不授予新的服务端访问权限
          setError('服务连接暂时中断，正在等待恢复');
          const delay = accountSessionRetryDelay(attempt++);
          setRetrying(true);
          retryTimer = window.setTimeout(() => { retryTimer = undefined; void refresh(); }, delay + Math.floor(Math.random() * 1000));
        }
        onReadyRef.current?.();
      } finally {
        inFlight = false;
        if (active && queued) { queued = false; void refresh(); }
      }
    };
    const onChange = () => { if (!retryTimer) void refresh(true); };
    const onPassiveChange = () => { if (!retryTimer) void refresh(false); };
    const onOnline = () => {
      if (!explicitlyDenied) {
        clearRetry();
        void refresh(true);
      }
    };
    const onIdentityChange = () => {
      generation++; attempt = 0; lastVerifiedAt = 0; explicitlyDenied = false; clearRetry();
      setAuthenticated(null); setError(''); stopSharedAudio();
      void refresh(true);
    };
    const onStorage = (event: StorageEvent) => { if (isAccountSessionRevisionEvent(event)) onIdentityChange(); };
    const onRestart = () => {
      generation++;
      queued = false;
      attempt = 0; lastVerifiedAt = 0; explicitlyDenied = false; clearRetry(); setError('服务正在更新，正在自动恢复连接'); setRetrying(true);
      retryTimer = window.setTimeout(() => { retryTimer = undefined; void refresh(true); }, 1500 + Math.floor(Math.random() * 1000));
    };
    void refresh(true);
    window.addEventListener('openmusic:account-session-changed', onIdentityChange);
    window.addEventListener('openmusic:account-auth-required', onChange);
    window.addEventListener('openmusic:server-restarting', onRestart);
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onPassiveChange);
    window.addEventListener('online', onOnline);
    const onScheduledRefresh = () => {
      if (isHostPageHidden()) return;
      onPassiveChange();
    };
    const unsubscribeVisibility = subscribeHostVisibility(() => {
      if (!isHostPageHidden()) onPassiveChange();
    });
    const timer = window.setInterval(onScheduledRefresh, 60_000);
    return () => {
      active = false; clearRetry();
      window.clearInterval(timer);
      unsubscribeVisibility();
      window.removeEventListener('openmusic:account-session-changed', onIdentityChange);
      window.removeEventListener('openmusic:account-auth-required', onChange);
      window.removeEventListener('openmusic:server-restarting', onRestart);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onPassiveChange);
      window.removeEventListener('online', onOnline);
    };
  }, [revision]);

  const connectionNotice = error && <div role="status" aria-live="polite" className="om-glass-popover fixed bottom-5 left-1/2 z-[180] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-xl border px-4 py-3 text-sm text-white">
    <span>{retrying ? error : '服务暂不可用，可稍后重试连接'}</span>
    <button type="button" className="ml-3 rounded px-2 py-1 text-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white" onClick={() => setRevision(value => value + 1)}>重试连接</button>
  </div>;

  // 预览与登录状态复用相同页面位置，避免登录后卸载首页并再次触发加载
  if (authenticated || allowPreview) return <>
    {authenticated && <ErrorReportSolutionGate />}
    {authenticated && <PermanentDecisionGate />}
    {authenticated && <RiskHumanVerificationGate />}
    {children}
    {authenticated && connectionNotice}
  </>;
  if (authenticated === null) {
    const path = typeof window !== 'undefined' ? window.location.pathname : '';
    const loadingLabel = error
      ? '正在等待账户服务恢复'
      : (path.startsWith('/room/') || path.startsWith('/tv/'))
        ? '正在连接房间'
        : '正在连接音乐空间';
    return <><MusicLoading label={loadingLabel} />{connectionNotice}</>;
  }
  return (
    <main className="flex min-h-dvh items-center justify-center bg-netease-dark px-6 text-white">
      <div className="max-w-sm text-center">
        <Disc3 className="mx-auto mb-5 h-12 w-12 text-netease-red" aria-hidden />
        <h1 className="text-xl font-semibold">登录，回到你的音乐空间</h1>
        <p className="mt-3 text-sm leading-6 text-netease-muted">登录后加入房间，与朋友分享此刻的旋律</p>
        <Link to="/" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm text-netease-muted transition hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"><ArrowLeft className="h-4 w-4" aria-hidden />先逛逛首页</Link>
        {error ? (
          <div role="alert" className="mt-5 space-y-3">
            <p className="text-sm text-amber-200">{error}</p>
            <button type="button" className="rounded-lg border border-white/20 px-4 py-2 text-sm" onClick={() => setRevision((value) => value + 1)}>重新验证</button>
            <button type="button" className="ml-3 text-sm underline" onClick={() => { void logoutAccount().then(() => setRevision((value) => value + 1)).catch(() => setError('退出未完成，请稍后重试')); }}>退出当前账户</button>
          </div>
        ) : null}
        <AccountAccess required />
      </div>
    </main>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Toast from './Toast';
import {
  exchangeClientOAuthCallback,
  parseClientOAuthCallbackPayload,
  type ClientOAuthCallbackPayload,
} from '../lib/clientOAuth';
import { getAccountAuthResultMessage } from '../lib/accountAuth';
import { getGithubResultMessage } from '../lib/githubAuth';
import { getLinuxdoResultMessage } from '../lib/linuxdoAuth';
import { announceAccountSessionChanged } from '../lib/accountSessionSignal';
import { resetSessionBootstrap } from '../lib/sessionBootstrap';
import { refreshSocketSession } from '../hooks/useSocket';

export default function ClientOAuthBridge() {
  const navigate = useNavigate();
  const location = useLocation();
  const locationPathRef = useRef(location.pathname);
  locationPathRef.current = location.pathname;
  const handledTicketsRef = useRef<Set<string>>(new Set());
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const handleCallbackPayload = useCallback(async (raw: unknown) => {
    const payload = parseClientOAuthCallbackPayload(raw);
    if (!payload) return;
    const dedupeKey = `${payload.provider}:${payload.ticket}`;
    if (handledTicketsRef.current.has(dedupeKey)) return;
    handledTicketsRef.current.add(dedupeKey);
    if (handledTicketsRef.current.size > 32) {
      const oldest = handledTicketsRef.current.values().next().value;
      if (oldest) handledTicketsRef.current.delete(oldest);
    }

    try {
      const res = await exchangeClientOAuthCallback(payload);
      const isAccountFlow = res.purpose === 'account-login' || res.purpose === 'account-bind';
      const returnPath = res.returnPath && res.returnPath.startsWith('/') ? res.returnPath : '/';

      if (isAccountFlow) {
        const messageInfo = getAccountAuthResultMessage(res.result)
          || { message: res.error || (res.ok ? '账户操作已完成' : '授权登录失败，请稍后重试'), type: res.ok ? 'success' as const : 'error' as const };
        if (res.ok) {
          resetSessionBootstrap();
          announceAccountSessionChanged();
          void refreshSocketSession();
          window.dispatchEvent(new CustomEvent('openmusic:account-oauth-result', {
            detail: { ok: true, purpose: res.purpose, result: res.result },
          }));
        }
        setToast(messageInfo);
        if (res.ok && locationPathRef.current !== returnPath) {
          navigate(returnPath, { replace: true });
        }
        return;
      }

      const roomMessage = (payload.provider === 'github'
        ? getGithubResultMessage(res.result)
        : getLinuxdoResultMessage(res.result))
        || { message: res.error || (res.ok ? '操作已完成' : '授权失败，请重试'), type: res.ok ? 'success' as const : 'error' as const };
      if (res.ok) {
        if (res.purpose === 'recover') {
          resetSessionBootstrap();
          void refreshSocketSession();
        }
        window.dispatchEvent(new Event('openmusic:room-oauth-updated'));
      }
      setToast(roomMessage);
      if (res.ok && locationPathRef.current !== returnPath) {
        navigate(returnPath, { replace: true });
      }
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : '客户端授权回传失败，请重试',
        type: 'error',
      });
    }
  }, [navigate]);

  useEffect(() => {
    const consumeWindowPending = () => {
      const pending = window.__OPENMUSIC_PENDING_OAUTH_CALLBACK__;
      if (!pending) return;
      delete window.__OPENMUSIC_PENDING_OAUTH_CALLBACK__;
      void handleCallbackPayload(pending);
    };
    consumeWindowPending();

    const onNativeCallback = (event: Event) => {
      const detail = (event as CustomEvent<ClientOAuthCallbackPayload>).detail;
      if (window.__OPENMUSIC_PENDING_OAUTH_CALLBACK__?.ticket === detail?.ticket) {
        delete window.__OPENMUSIC_PENDING_OAUTH_CALLBACK__;
      }
      void handleCallbackPayload(detail);
    };
    window.addEventListener('omNativeOAuthCallback', onNativeCallback);

    const unsubscribeElectron = window.electronAPI?.onOAuthCallback?.((payload) => {
      void handleCallbackPayload(payload);
    });
    void window.electronAPI?.consumePendingOAuthCallback?.().then((pending) => {
      if (pending) void handleCallbackPayload(pending);
    }).catch(() => undefined);

    return () => {
      window.removeEventListener('omNativeOAuthCallback', onNativeCallback);
      unsubscribeElectron?.();
    };
  }, [handleCallbackPayload]);

  if (!toast) return null;
  return <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />;
}

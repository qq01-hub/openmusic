import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getMusicVerificationSandbox } from '../lib/harmonyMediaSession';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Gem,
  Heart,
  KeyRound,
  PenLine,
  QrCode,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  bindContributionAccount,
  checkContributionQr,
  createContributionQr,
  fetchSharedContributions,
  revokeContribution,
  type SharedContribution,
} from '../api/musicContribution';
import {
  KUGOU_EDITION_META,
  isAlreadySharedCode,
  normalizeKugouEdition,
  normalizeQrImage,
  normalizeQrStatus,
  textValue,
  unwrapQrPayload,
  type KugouEdition,
  type MusicAccountPlatform,
  type MusicAccountQrSession,
} from '../lib/musicAccountQr';
import Tooltip from './Tooltip';
import MusicLoading from './MusicLoading';
import { isHostPageHidden, subscribeHostVisibility } from '../hooks/useVisualRenderPolicy';
import './MusicContributionModal.css';

interface Props {
  open: boolean;
  onClose: () => void;
  defaultProvider?: string;
  enabledPlatforms?: MusicAccountPlatform[];
}

type QrPhase = 'loading' | 'waiting' | 'scanned' | 'second_verify' | 'verifying' | 'confirmed' | 'expired' | 'error';

interface PlatformMeta {
  label: string;
  shortLabel: string;
  fullName: string;
  waiting: string;
  rgb1: [number, number, number];
  rgb2: [number, number, number];
  rgbCss: string;
}

const PLATFORM_META: Record<MusicAccountPlatform, PlatformMeta> = {
  netease: {
    label: '网易云',
    shortLabel: '网易',
    fullName: '网易云音乐',
    waiting: '打开网易云音乐 App 扫码',
    rgb1: [244, 63, 94],
    rgb2: [249, 115, 22],
    rgbCss: '244 63 94',
  },
  tencent: {
    label: 'QQ 音乐',
    shortLabel: 'QQ',
    fullName: 'QQ 音乐',
    waiting: '打开 QQ 音乐 App 扫码',
    rgb1: [16, 185, 129],
    rgb2: [20, 184, 166],
    rgbCss: '16 185 129',
  },
  kugou: {
    label: '酷狗音乐',
    shortLabel: '酷狗',
    fullName: '酷狗音乐',
    waiting: '打开酷狗音乐 App 扫码',
    rgb1: [59, 130, 246],
    rgb2: [99, 102, 241],
    rgbCss: '59 130 246',
  },
  qishui: {
    label: '汽水音乐',
    shortLabel: '汽水',
    fullName: '汽水音乐',
    waiting: '打开汽水音乐 App 扫码',
    rgb1: [245, 197, 66],
    rgb2: [249, 115, 22],
    rgbCss: '245 197 66',
  },
};

interface BokehOrb {
  x: number;
  y: number;
  r: number;
  speedY: number;
  phase: number;
  alpha: number;
  depth: number;
}

interface BloomWave {
  x: number;
  y: number;
  age: number;
  duration: number;
  maxRadius: number;
  rgb: [number, number, number];
}

function rgba(rgb: [number, number, number], alpha: number): string {
  return `rgba(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])},${Math.max(0, alpha).toFixed(3)})`;
}

function createBokeh(count: number): BokehOrb[] {
  return Array.from({ length: count }, (_, i) => {
    const depth = 0.3 + ((i * 37) % 100) / 140;
    return {
      x: ((i * 61.7 + 9) % 100) / 100,
      y: ((i * 43.3 + 13) % 100) / 100,
      r: 1.4 + depth * 2.8,
      speedY: 0.005 + depth * 0.009,
      phase: i * 1.47,
      alpha: 0.14 + depth * 0.24,
      depth,
    };
  });
}

export default function MusicContributionModal({ open, onClose, defaultProvider = '', enabledPlatforms }: Props) {
  const platforms = useMemo(
    () => (Object.keys(PLATFORM_META) as MusicAccountPlatform[]).filter((item) => !enabledPlatforms || enabledPlatforms.includes(item)),
    [enabledPlatforms],
  );
  const [platform, setPlatform] = useState<MusicAccountPlatform>('netease');
  const [kugouEdition, setKugouEdition] = useState<KugouEdition>('lite');
  const [session, setSession] = useState<MusicAccountQrSession | null>(null);
  const [qrPhase, setQrPhase] = useState<QrPhase>('loading');
  const [statusText, setStatusText] = useState('');
  const [secondVerifyUrl, setSecondVerifyUrl] = useState('');
  const [error, setError] = useState('');
  const [warmNotice, setWarmNotice] = useState('');
  const [revokeError, setRevokeError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [providerName, setProviderName] = useState(defaultProvider.trim().slice(0, 40));
  const [contributions, setContributions] = useState<SharedContribution[]>([]);
  const [contributionsLoaded, setContributionsLoaded] = useState(false);
  const [revokeToken, setRevokeToken] = useState(() => {
    try { return localStorage.getItem('openmusic:contribution-revoke-id') || ''; } catch { return ''; }
  });
  const [revokeInput, setRevokeInput] = useState(() => {
    try { return localStorage.getItem('openmusic:contribution-revoke-id') || ''; } catch { return ''; }
  });
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [cardPulse, setCardPulse] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const canvasRedrawRef = useRef<(() => void) | null>(null);
  const closeTimerRef = useRef<number>(0);
  const pulseTimerRef = useRef<number>(0);
  const copyTimerRef = useRef<number>(0);
  const leavingRef = useRef(false);
  const providerRef = useRef(providerName);
  const kugouEditionRef = useRef<KugouEdition>(kugouEdition);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const visibilityUnsubRef = useRef<(() => void) | null>(null);
  const runIdRef = useRef(0);
  const secondVerifySubmittedRef = useRef(false);
  const secondVerifyFrameRef = useRef<HTMLIFrameElement | null>(null);

  const canvasStateRef = useRef({
    t: 0,
    curRgb1: [...PLATFORM_META.netease.rgb1] as [number, number, number],
    curRgb2: [...PLATFORM_META.netease.rgb2] as [number, number, number],
    targetRgb1: [...PLATFORM_META.netease.rgb1] as [number, number, number],
    targetRgb2: [...PLATFORM_META.netease.rgb2] as [number, number, number],
    mx: 0,
    my: 0,
    tx: 0,
    ty: 0,
    W: 0,
    H: 0,
    dpr: 1,
    bokeh: createBokeh(22),
    waves: [] as BloomWave[],
  });

  const tiltStateRef = useRef({
    rx: 0,
    ry: 0,
    trx: 0,
    try: 0,
    gx: 50,
    gy: 30,
    tgx: 50,
    tgy: 30,
    go: 0,
    tgo: 0,
    active: false,
    rafId: 0,
  });

  useEffect(() => {
    providerRef.current = providerName;
  }, [providerName]);

  const emitBloom = useCallback((rgb: [number, number, number], clientX?: number, clientY?: number) => {
    const S = canvasStateRef.current;
    S.waves.push({
      x: clientX ?? (S.W ? S.W * 0.5 : window.innerWidth * 0.5),
      y: clientY ?? (S.H ? S.H * 0.48 : window.innerHeight * 0.48),
      age: 0,
      duration: 1.4,
      maxRadius: Math.max(180, Math.min(S.W || 1200, S.H || 800) * 0.4),
      rgb: [...rgb],
    });
    if (S.waves.length > 5) S.waves.shift();
  }, []);

  const triggerCardSweep = useCallback(() => {
    window.clearTimeout(pulseTimerRef.current);
    setCardPulse(false);
    window.requestAnimationFrame(() => {
      setCardPulse(true);
      pulseTimerRef.current = window.setTimeout(() => setCardPulse(false), 820);
    });
  }, []);

  useEffect(() => {
    const meta = PLATFORM_META[platform];
    canvasStateRef.current.targetRgb1 = [...meta.rgb1];
    canvasStateRef.current.targetRgb2 = [...meta.rgb2];
    emitBloom(meta.rgb1);
    triggerCardSweep();
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      canvasRedrawRef.current?.();
    }
  }, [platform, emitBloom, triggerCardSweep]);

  useEffect(() => {
    const handleVerifyMessage = (event: MessageEvent) => {
      if (event.source !== secondVerifyFrameRef.current?.contentWindow) return;
      if (event.data?.type !== 'qishui-second-verify-complete') return;
      if (textValue(event.data.key) !== textValue(session?.sessionId)) return;
      secondVerifySubmittedRef.current = true;
      setSecondVerifyUrl('');
      setSession((current) => (current ? { ...current, qrimg: '' } : current));
      setQrPhase('verifying');
      setStatusText('汽水验证中，请稍候…');
    };
    window.addEventListener('message', handleVerifyMessage);
    return () => window.removeEventListener('message', handleVerifyMessage);
  }, [session?.sessionId]);

  const loadContributions = useCallback(async () => {
    try {
      const result = await fetchSharedContributions();
      if (result.success && Array.isArray(result.data)) setContributions(result.data);
    } catch {
      // 共享列表失败不影响扫码绑定
    } finally {
      setContributionsLoaded(true);
    }
  }, []);

  const stopPoll = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (visibilityUnsubRef.current) {
      visibilityUnsubRef.current();
      visibilityUnsubRef.current = null;
    }
  }, []);

  const cancelRun = useCallback(() => {
    runIdRef.current += 1;
    stopPoll();
    setSecondVerifyUrl('');
    secondVerifySubmittedRef.current = false;
  }, [stopPoll]);

  const startQr = useCallback(async (nextPlatform: MusicAccountPlatform, nextKugouEdition?: KugouEdition) => {
    cancelRun();
    const runId = runIdRef.current;
    const requestedEdition: KugouEdition | undefined = nextPlatform === 'kugou'
      ? (nextKugouEdition || kugouEditionRef.current)
      : undefined;
    if (requestedEdition) {
      kugouEditionRef.current = requestedEdition;
      setKugouEdition(requestedEdition);
    }
    setPlatform(nextPlatform);
    setSession({ platform: nextPlatform, kugouPlatform: requestedEdition });
    setQrPhase('loading');
    secondVerifySubmittedRef.current = false;
    setBusy(true);
    setError('');
    setWarmNotice('');
    setSuccess('');
    setStatusText('正在生成二维码…');
    try {
      const created = await createContributionQr(nextPlatform, requestedEdition);
      if (runId !== runIdRef.current) return;
      if (!created.success || !created.data) {
        setError(created.error || '二维码生成失败，请重试');
        setSession(null);
        setQrPhase('error');
        setStatusText('');
        return;
      }
      const raw = unwrapQrPayload(created.data);
      const resolvedEdition = nextPlatform === 'kugou'
        ? (normalizeKugouEdition(raw.kugouPlatform) || requestedEdition || 'lite')
        : undefined;
      if (resolvedEdition) {
        kugouEditionRef.current = resolvedEdition;
        setKugouEdition(resolvedEdition);
      }
      const next: MusicAccountQrSession = {
        platform: nextPlatform,
        kugouPlatform: resolvedEdition,
        sessionId: textValue(raw.sessionId),
        qrimg: normalizeQrImage(raw.qrimg || raw.qrImage || raw.image || raw.base64),
      };
      if (!next.sessionId) {
        setError('二维码会话无效，请重试');
        setSession(null);
        setQrPhase('error');
        setStatusText('');
        return;
      }
      const waitingText = nextPlatform === 'kugou' && resolvedEdition
        ? KUGOU_EDITION_META[resolvedEdition].waiting
        : PLATFORM_META[nextPlatform].waiting;
      setSession(next);
      setQrPhase('waiting');
      setStatusText(waitingText);

      let phase: 'waiting' | 'scanned' | 'done' = 'waiting';
      let checking = false;
      const payload = { sessionId: next.sessionId };

      const check = async () => {
        let result;
        try {
          result = await checkContributionQr(payload);
        } catch (cause) {
          if (runId !== runIdRef.current || !open) return;
          setError(cause instanceof Error ? cause.message : '扫码状态查询失败，请重试');
          setStatusText('');
          setQrPhase('error');
          stopPoll();
          phase = 'done';
          setBusy(false);
          return;
        }
        if (runId !== runIdRef.current || !open) return;
        if (!result.success || !result.data) {
          setError(result.error || '扫码状态查询失败，请重试');
          setQrPhase('error');
          stopPoll();
          phase = 'done';
          setBusy(false);
          return;
        }
        const checked = unwrapQrPayload(result.data);
        const state = normalizeQrStatus(checked.status ?? checked.code ?? checked.state);
        if (state === 'expired') {
          setStatusText('二维码已过期');
          setQrPhase('expired');
          stopPoll();
          phase = 'done';
          setBusy(false);
          return;
        }
        if (state === 'scanned') {
          phase = 'scanned';
          setQrPhase('scanned');
          setStatusText(
            nextPlatform === 'tencent'
              ? '已扫码，请在 QQ 音乐 App 确认'
              : nextPlatform === 'qishui'
                ? '已扫码，请在汽水音乐 App 确认'
                : nextPlatform === 'kugou' && resolvedEdition
                  ? `已扫码，请在手机确认（${KUGOU_EDITION_META[resolvedEdition].shortLabel}）`
                  : '已扫码，请在手机上确认',
          );
          return;
        }
        if (state === 'second_verify') {
          phase = 'scanned';
          setQrPhase('second_verify');
          setStatusText(secondVerifySubmittedRef.current ? '汽水验证中，请稍候…' : '请在弹窗完成汽水安全验证');
          setSecondVerifyUrl(
            `/api/music-account-contribution/qr/verify/security_host.html?key=${encodeURIComponent(next.sessionId || '')}&bridgeRoot=${encodeURIComponent('/api/music-account-contribution/qr/verify')}`,
          );
          return;
        }
        if (state === 'error') {
          setError(textValue(checked.message || checked.msg) || '扫码失败，请刷新重试');
          setStatusText('');
          setQrPhase('error');
          stopPoll();
          phase = 'done';
          setBusy(false);
          return;
        }
        if (state === 'confirmed') {
          phase = 'done';
          stopPoll();
          setBusy(true);
          setQrPhase('verifying');
          setStatusText('正在核验会员权益…');
          try {
            const name = providerRef.current.trim();
            if (!name) {
              setError('请先填写共享署名，再刷新二维码');
              setQrPhase('error');
              setStatusText('');
              return;
            }
            const bound = await bindContributionAccount(next.sessionId || '', name);
            if (runId !== runIdRef.current || !open) return;
            if (!bound.success) {
              if (bound.alreadyShared || isAlreadySharedCode(bound.code)) {
                setWarmNotice(bound.error || '这个账号已经在全站共享啦，不用重复添加，谢谢你的暖心支持 ♪');
                setQrPhase('confirmed');
                emitBloom([251, 191, 36]);
                triggerCardSweep();
                setStatusText('');
                setSession(null);
                void loadContributions();
                return;
              }
              setError(bound.error || '该账号暂不支持共享，请换一个会员账号');
              setQrPhase('error');
              setStatusText('');
              return;
            }
            setSuccess(bound.message || '共享成功，感谢点亮全站音质 ♪');
            setQrPhase('confirmed');
            emitBloom([52, 211, 153]);
            triggerCardSweep();
            const token = textValue(bound.revokeToken || (bound.data as Record<string, unknown> | undefined)?.revokeToken);
            if (token) {
              setRevokeToken(token);
              setRevokeInput(token);
              try { localStorage.setItem('openmusic:contribution-revoke-id', token); } catch { /* ignore */ }
            }
            setStatusText('');
            setSession(null);
            void loadContributions();
          } catch (cause) {
            if (runId === runIdRef.current && open) {
              setError(cause instanceof Error ? cause.message : '会员权益核验失败，请重试');
              setQrPhase('error');
              setStatusText('');
            }
          } finally {
            if (runId === runIdRef.current) setBusy(false);
          }
          return;
        }
        if (phase === 'waiting') {
          setQrPhase('waiting');
          setStatusText(waitingText);
        }
        if (phase === 'scanned') {
          setQrPhase('scanned');
          setStatusText(
            nextPlatform === 'tencent'
              ? '已扫码，请在 QQ 音乐 App 确认'
              : nextPlatform === 'qishui'
                ? '已扫码，请在汽水音乐 App 确认'
                : nextPlatform === 'kugou' && resolvedEdition
                  ? `已扫码，请在手机确认（${KUGOU_EDITION_META[resolvedEdition].shortLabel}）`
                  : '已扫码，请在手机上确认',
          );
        }
      };

      checking = true;
      void check().finally(() => { checking = false; });
      pollRef.current = setInterval(() => {
        if (checking || phase === 'done' || isHostPageHidden()) return;
        checking = true;
        void check().finally(() => { checking = false; });
      }, nextPlatform === 'qishui' ? 5000 : 2000);
      visibilityUnsubRef.current = subscribeHostVisibility(() => {
        if (checking || phase === 'done' || isHostPageHidden() || runId !== runIdRef.current) return;
        checking = true;
        void check().finally(() => { checking = false; });
      });
    } catch (cause) {
      if (runId === runIdRef.current) {
        setError(cause instanceof Error ? cause.message : '二维码生成失败，请重试');
        setSession(null);
        setQrPhase('error');
        setStatusText('');
      }
    } finally {
      if (runId === runIdRef.current) setBusy(false);
    }
  }, [cancelRun, emitBloom, loadContributions, open, stopPoll, triggerCardSweep]);

  const requestClose = useCallback(() => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    closeTimerRef.current = window.setTimeout(() => {
      leavingRef.current = false;
      setLeaving(false);
      onClose();
    }, reduced ? 100 : 250);
  }, [onClose]);

  useEffect(() => () => {
    window.clearTimeout(closeTimerRef.current);
    window.clearTimeout(pulseTimerRef.current);
    window.clearTimeout(copyTimerRef.current);
  }, []);

  useEffect(() => {
    if (!open) {
      cancelRun();
      setSession(null);
      setQrPhase('loading');
      setError('');
      setWarmNotice('');
      setRevokeError('');
      setSuccess('');
      setStatusText('');
      setSecondVerifyUrl('');
      setRevokeOpen(false);
      setLeaving(false);
      leavingRef.current = false;
      setProviderName(defaultProvider.trim().slice(0, 40));
      return;
    }
    leavingRef.current = false;
    setLeaving(false);
    setProviderName(defaultProvider.trim().slice(0, 40));
    void loadContributions();
    if (platforms.length > 0) void startQr(platforms[0]);
    return cancelRun;
  }, [cancelRun, defaultProvider, loadContributions, open, platforms, startQr]);

  useEffect(() => {
    if (!open || platforms.length === 0 || platforms.includes(platform)) return;
    cancelRun();
    setPlatform(platforms[0]);
  }, [cancelRun, open, platform, platforms]);

  // 焦点隔离与分层 ESC 关闭
  useEffect(() => {
    if (!open) return undefined;
    const root = rootRef.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const appRoot = document.getElementById('root');
    const wasInert = appRoot?.inert ?? false;
    if (appRoot) appRoot.inert = true;
    root?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat) return;
      event.preventDefault();
      if (secondVerifyUrl) {
        setSecondVerifyUrl('');
        return;
      }
      if (revokeOpen) {
        setRevokeOpen(false);
        return;
      }
      requestClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (appRoot) appRoot.inert = wasInert;
      if (previousFocus?.isConnected && !root?.contains(previousFocus)) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [open, requestClose, revokeOpen, secondVerifyUrl]);

  // Retina 2D 柔光丝绸极光雾 + 轻盈光斑画布（无硬边光锥，顺滑随平台换色）
  useEffect(() => {
    if (!open) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return undefined;

    const S = canvasStateRef.current;
    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const MIN_FRAME_MS = 1000 / 62;
    let rafId = 0;
    let lastNow = performance.now();
    let lastDrawNow = 0;

    const resize = () => {
      S.W = window.innerWidth;
      S.H = window.innerHeight;
      S.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(S.W * S.dpr);
      canvas.height = Math.round(S.H * S.dpr);
    };
    resize();
    window.addEventListener('resize', resize);

    const drawFrame = (now: number) => {
      const isReduced = reducedQuery.matches;
      if (!isReduced && lastDrawNow > 0 && now - lastDrawNow < MIN_FRAME_MS) {
        if (!isHostPageHidden()) {
          rafId = window.requestAnimationFrame(drawFrame);
        } else {
          rafId = 0;
        }
        return;
      }
      lastDrawNow = now;
      const dt = Math.max(0, Math.min(now - lastNow, 50)) / 1000;
      lastNow = now;

      if (!document.hidden) {
        if (isReduced) {
          S.t = 2.4;
          S.curRgb1 = [...S.targetRgb1];
          S.curRgb2 = [...S.targetRgb2];
          S.waves.length = 0;
        } else {
          S.t += dt;
          const k = Math.min(1, dt * 4.4);
          for (let i = 0; i < 3; i += 1) {
            S.curRgb1[i] += (S.targetRgb1[i] - S.curRgb1[i]) * k;
            S.curRgb2[i] += (S.targetRgb2[i] - S.curRgb2[i]) * k;
          }
          S.mx += (S.tx - S.mx) * 0.045;
          S.my += (S.ty - S.my) * 0.045;
        }

        const W = S.W;
        const H = S.H;

        ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#06070c';
        ctx.fillRect(0, 0, W, H);

        ctx.globalCompositeOperation = 'lighter';

        // 1. 柔和流体漫射光团（如 Apple 流体氛围雾，无任何生硬轮廓）
        const pools: Array<{ x: number; y: number; r: number; rgb: [number, number, number]; alpha: number }> = [
          {
            x: W * (0.34 + Math.sin(S.t * 0.24) * 0.06) + S.mx * 46,
            y: H * (0.42 + Math.cos(S.t * 0.19) * 0.05) + S.my * 28,
            r: Math.max(W, H) * 0.46,
            rgb: S.curRgb1,
            alpha: 0.16,
          },
          {
            x: W * (0.68 + Math.cos(S.t * 0.21) * 0.06) - S.mx * 40,
            y: H * (0.56 + Math.sin(S.t * 0.23) * 0.05) - S.my * 24,
            r: Math.max(W, H) * 0.44,
            rgb: S.curRgb2,
            alpha: 0.14,
          },
          {
            x: W * (0.5 + Math.sin(S.t * 0.15 + 1.2) * 0.05),
            y: H * 0.16,
            r: Math.max(W, H) * 0.36,
            rgb: S.curRgb1,
            alpha: 0.09,
          },
        ];

        for (const p of pools) {
          const r = Math.max(1, p.r);
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
          grad.addColorStop(0, rgba(p.rgb, p.alpha));
          grad.addColorStop(0.45, rgba(p.rgb, p.alpha * 0.38));
          grad.addColorStop(0.78, rgba(p.rgb, p.alpha * 0.08));
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          const rx = Math.max(0, p.x - r);
          const ry = Math.max(0, p.y - r);
          const rw = Math.min(W, p.x + r) - rx;
          const rh = Math.min(H, p.y + r) - ry;
          if (rw > 0 && rh > 0) ctx.fillRect(rx, ry, rw, rh);
        }

        // 2. 两道轻柔飘动的丝绸流光曲线（优雅呼吸感，绝不喧宾夺主）
        const ribbons: Array<{
          baseY: number;
          amp: number;
          freq: number;
          speed: number;
          phase: number;
          rgb: [number, number, number];
          alpha: number;
          width: number;
        }> = [
          { baseY: H * 0.52, amp: 56, freq: 1.45, speed: 0.36, phase: 0.2, rgb: S.curRgb1, alpha: 0.16, width: 2.2 },
          { baseY: H * 0.56, amp: 44, freq: 1.85, speed: -0.28, phase: 2.1, rgb: S.curRgb2, alpha: 0.13, width: 1.5 },
        ];

        const steps = W < 640 ? 44 : 76;
        for (const rib of ribbons) {
          ctx.beginPath();
          for (let i = 0; i <= steps; i += 1) {
            const u = i / steps;
            const x = u * W;
            const taper = Math.sin(u * Math.PI);
            const y =
              rib.baseY
              + S.my * 24
              + Math.sin(u * Math.PI * rib.freq + S.t * rib.speed + rib.phase) * rib.amp * taper
              + Math.cos(u * Math.PI * (rib.freq * 1.4) - S.t * 0.22) * (rib.amp * 0.32) * taper;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          const lineGrad = ctx.createLinearGradient(0, rib.baseY, W, rib.baseY);
          lineGrad.addColorStop(0, rgba(rib.rgb, 0));
          lineGrad.addColorStop(0.24, rgba(rib.rgb, rib.alpha));
          lineGrad.addColorStop(0.5, rgba([255, 250, 252], rib.alpha * 1.15));
          lineGrad.addColorStop(0.76, rgba(rib.rgb, rib.alpha));
          lineGrad.addColorStop(1, rgba(rib.rgb, 0));
          ctx.strokeStyle = lineGrad;
          ctx.lineWidth = rib.width;
          ctx.stroke();
        }

        // 3. 轻盈失焦光尘（柔和圆点上浮）
        for (const b of S.bokeh) {
          if (!isReduced) {
            b.y -= b.speedY * dt;
            if (b.y < -0.04) b.y = 1.04;
          }
          const x = (b.x + Math.sin(S.t * 0.34 + b.phase) * 0.012) * W + S.mx * 24 * b.depth;
          const y = b.y * H + S.my * 16 * b.depth;
          const twinkle = 0.55 + 0.45 * Math.sin(S.t * 1.1 + b.phase);
          const color = b.depth > 0.72 ? [255, 248, 252] as [number, number, number] : b.depth > 0.5 ? S.curRgb1 : S.curRgb2;
          const rad = Math.max(1, b.r);
          ctx.fillStyle = rgba(color, b.alpha * twinkle);
          ctx.beginPath();
          ctx.arc(x, y, rad, 0, Math.PI * 2);
          ctx.fill();
        }

        // 4. 平台切换 / 轻触背景绽放的柔和光晕涟漪
        for (let i = S.waves.length - 1; i >= 0; i -= 1) {
          const w = S.waves[i]!;
          w.age += dt;
          const p = Math.min(1, Math.max(0, w.age / w.duration));
          if (p >= 1) {
            S.waves.splice(i, 1);
            continue;
          }
          const eased = 1 - (1 - p) ** 3;
          const fade = (1 - p) ** 1.7;
          const r = Math.max(1, 24 + eased * w.maxRadius);
          ctx.strokeStyle = rgba(w.rgb, 0.34 * fade);
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(w.x, w.y, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      if (!isReduced && !isHostPageHidden()) {
        rafId = window.requestAnimationFrame(drawFrame);
      } else {
        rafId = 0;
      }
    };

    canvasRedrawRef.current = () => {
      lastNow = performance.now();
      drawFrame(lastNow);
    };

    if (!isHostPageHidden()) {
      rafId = window.requestAnimationFrame(drawFrame);
    }

    const unsubscribeVisibility = subscribeHostVisibility(() => {
      if (isHostPageHidden()) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
        return;
      }
      if (!reducedQuery.matches && !rafId) {
        lastNow = performance.now();
        rafId = window.requestAnimationFrame(drawFrame);
      }
    });

    return () => {
      canvasRedrawRef.current = null;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      unsubscribeVisibility();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [open]);

  // 3D 阻尼弹簧倾斜物理循环
  const startTiltSpring = useCallback(() => {
    const T = tiltStateRef.current;
    if (T.rafId) return;
    const step = () => {
      const node = tiltRef.current;
      if (!node) {
        T.rafId = 0;
        return;
      }
      T.rx += (T.trx - T.rx) * 0.13;
      T.ry += (T.try - T.ry) * 0.13;
      T.gx += (T.tgx - T.gx) * 0.15;
      T.gy += (T.tgy - T.gy) * 0.15;
      T.go += (T.tgo - T.go) * 0.13;

      node.style.setProperty('--tilt-x', `${T.rx.toFixed(2)}deg`);
      node.style.setProperty('--tilt-y', `${T.ry.toFixed(2)}deg`);
      node.style.setProperty('--glare-x', `${T.gx.toFixed(1)}%`);
      node.style.setProperty('--glare-y', `${T.gy.toFixed(1)}%`);
      node.style.setProperty('--glare-o', T.go.toFixed(3));

      const settled = !T.active && Math.abs(T.rx) < 0.04 && Math.abs(T.ry) < 0.04 && Math.abs(T.go) < 0.01;
      if (settled) {
        node.style.setProperty('--tilt-x', '0deg');
        node.style.setProperty('--tilt-y', '0deg');
        node.style.setProperty('--glare-o', '0');
        T.rafId = 0;
        return;
      }
      T.rafId = window.requestAnimationFrame(step);
    };
    T.rafId = window.requestAnimationFrame(step);
  }, []);

  useEffect(() => () => {
    if (tiltStateRef.current.rafId) {
      window.cancelAnimationFrame(tiltStateRef.current.rafId);
      tiltStateRef.current.rafId = 0;
    }
  }, []);

  const handleCardPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.pointerType === 'touch') return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = (event.clientX - rect.left) / rect.width - 0.5;
      const ny = (event.clientY - rect.top) / rect.height - 0.5;
      const T = tiltStateRef.current;
      T.active = true;
      T.trx = -ny * 7.5;
      T.try = nx * 9;
      T.tgx = (nx + 0.5) * 100;
      T.tgy = (ny + 0.5) * 100;
      T.tgo = 1;
      startTiltSpring();
    },
    [startTiltSpring],
  );

  const handleCardPointerLeave = useCallback(() => {
    const T = tiltStateRef.current;
    T.active = false;
    T.trx = 0;
    T.try = 0;
    T.tgo = 0;
    startTiltSpring();
  }, [startTiltSpring]);

  const handleCopyToken = useCallback(async (token: string) => {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      setCopiedToken(true);
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }, []);

  if (!open || platforms.length === 0) return null;

  const qrDisplay = session?.qrimg || '';
  const activeMeta = PLATFORM_META[platform];
  const activeDockIndex = Math.max(0, platforms.indexOf(platform));

  return createPortal(
    <div
      ref={rootRef}
      className="om-share-hall"
      data-platform={platform}
      data-leaving={leaving ? 'true' : undefined}
      role="dialog"
      aria-modal="true"
      aria-label="共享会员页面"
      tabIndex={-1}
      onPointerMove={(event) => {
        if (event.pointerType === 'touch') return;
        canvasStateRef.current.tx = event.clientX / Math.max(1, window.innerWidth) - 0.5;
        canvasStateRef.current.ty = event.clientY / Math.max(1, window.innerHeight) - 0.5;
      }}
      onPointerLeave={() => {
        canvasStateRef.current.tx = 0;
        canvasStateRef.current.ty = 0;
      }}
      onClick={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest('button, a, input, .om-share-monolith, .om-share-dock, .om-share-drawer')) return;
        emitBloom(activeMeta.rgb1, event.clientX, event.clientY);
      }}
    >
      <canvas ref={canvasRef} className="om-share-canvas" aria-hidden="true" />
      <div className="om-share-vignette" aria-hidden="true" />

      <div
        className="om-share-scroll scrollbar-hide"
        onScroll={(event) => {
          const next = event.currentTarget.scrollTop > 16;
          if (next !== scrolled) setScrolled(next);
        }}
      >
        {/* 顶部极简栏 */}
        <header className="om-share-topbar" data-scrolled={scrolled ? 'true' : undefined}>
          <div className="mx-auto flex max-w-[1040px] items-center justify-between gap-3 px-4 py-4 sm:px-6">
            <button type="button" onClick={requestClose} className="om-share-pill-btn om-share-back-btn">
              <ArrowLeft className="h-4 w-4" />
              <span>返回大厅</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setRevokeError('');
                  setRevokeOpen(true);
                }}
                className="om-share-pill-btn"
              >
                <KeyRound className="h-3.5 w-3.5 text-amber-200" />
                <span>取消共享</span>
              </button>
              <Tooltip content="关闭页面">
                <button
                  type="button"
                  onClick={requestClose}
                  className="om-share-icon-btn om-share-icon-btn--close"
                  aria-label="关闭"
                >
                  <X className="h-4 w-4" />
                </button>
              </Tooltip>
            </div>
          </div>
        </header>

        {/* 居中极简舞台 */}
        <main className="mx-auto flex max-w-[880px] flex-col items-center px-4 pb-12 pt-2 text-center sm:px-6 sm:pt-4">
          {/* 1. 干净利落的主标题 */}
          <div className="om-share-reveal space-y-2" style={{ '--reveal-delay': '40ms' } as React.CSSProperties}>
            <h1 className="om-share-hero-title text-white">
              <span>共享会员，</span>
              <span className="om-share-hero-accent">点亮全站音质</span>
            </h1>
            <p className="text-[13px] text-white/55 sm:text-sm">
              仅用于歌曲解析，随时可一键撤销
            </p>
          </div>

          {/* 2. 四平台滑动玻璃栏 */}
          <div
            className="om-share-reveal mt-6 flex w-full justify-center"
            style={{ '--reveal-delay': '100ms' } as React.CSSProperties}
          >
            <div
              className="om-share-dock"
              role="tablist"
              aria-label="选择音乐平台"
              style={{
                gridTemplateColumns: `repeat(${platforms.length}, minmax(0, 1fr))`,
                ['--dock-count' as string]: platforms.length,
                ['--dock-index' as string]: activeDockIndex,
              }}
            >
              <span className="om-share-dock__lens" aria-hidden="true" />
              {platforms.map((item) => {
                const meta = PLATFORM_META[item];
                const selected = platform === item;
                return (
                  <button
                    key={item}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    disabled={busy}
                    onClick={() => void startQr(item)}
                    className="om-share-dock__tab"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full transition-shadow"
                      style={{
                        backgroundColor: `rgb(${meta.rgbCss})`,
                        boxShadow: selected ? `0 0 8px rgb(${meta.rgbCss})` : 'none',
                      }}
                      aria-hidden="true"
                    />
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. 居中 3D 悬浮液态晶卡（全场唯一视觉焦点） */}
          <section
            className="om-share-reveal mt-6 w-full sm:mt-7"
            style={{ '--reveal-delay': '170ms' } as React.CSSProperties}
            aria-label="扫码共享"
          >
            <div
              className="om-share-monolith-wrap"
              onPointerMove={handleCardPointerMove}
              onPointerLeave={handleCardPointerLeave}
            >
              <div className="om-share-aura" aria-hidden="true" />

              <div ref={tiltRef} className="om-share-monolith-tilt">
                <div className="om-share-monolith" data-pulse={cardPulse ? 'true' : undefined}>
                  <div className="om-share-monolith__glare" aria-hidden="true" />
                  <div className="om-share-monolith__sweep" aria-hidden="true" />

                  <div className="relative z-10 flex flex-col items-center">
                    {/* 卡片顶栏：平台名 + 唯一刷新图标 */}
                    <div className="flex w-full items-center justify-between">
                      <div className="inline-flex items-center gap-2 text-sm font-semibold text-white/92">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{
                            backgroundColor: `rgb(${activeMeta.rgbCss})`,
                            boxShadow: `0 0 10px rgb(${activeMeta.rgbCss})`,
                          }}
                          aria-hidden="true"
                        />
                        <span>{platform === 'kugou' ? KUGOU_EDITION_META[kugouEdition].label : activeMeta.fullName}</span>
                      </div>

                      {!success && !warmNotice && (
                        <Tooltip content="刷新二维码">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void startQr(platform)}
                            className="om-share-icon-btn h-8 w-8"
                            aria-label="刷新二维码"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                          </button>
                        </Tooltip>
                      )}
                    </div>

                    {/* 核心扫码区 / 暖心拦截态 / 成功态 */}
                    {warmNotice ? (
                      <div className="w-full py-6">
                        <div className="om-share-warm-orb">
                          <Heart className="h-8 w-8 fill-amber-300/25 text-amber-300" />
                        </div>
                        <p className="mt-4 text-base font-semibold text-white">已经收到过这份心意啦</p>
                        <p className="mx-auto mt-2 max-w-[280px] text-xs leading-relaxed text-amber-100/85">
                          {warmNotice}
                        </p>
                        <div className="mt-5 flex items-center justify-center gap-2.5">
                          <button type="button" onClick={() => void startQr(platform)} className="om-share-pill-btn">
                            <QrCode className="h-3.5 w-3.5" />
                            <span>换个账号</span>
                          </button>
                          <button
                            type="button"
                            onClick={requestClose}
                            className="inline-flex h-9 items-center rounded-full border border-amber-300/40 bg-amber-400/20 px-5 text-[13px] font-semibold text-amber-100 hover:bg-amber-400/30"
                          >
                            好哒
                          </button>
                        </div>
                      </div>
                    ) : success ? (
                      <div className="w-full py-6">
                        <div className="om-share-success-orb">
                          <CheckCircle2 className="h-9 w-9 text-emerald-300" />
                        </div>
                        <p className="mt-4 text-base font-semibold text-white">{success}</p>

                        {revokeToken && (
                          <div className="mt-4 flex items-center justify-between gap-2 rounded-2xl border border-amber-300/22 bg-black/35 px-3.5 py-2.5 text-left">
                            <div className="min-w-0">
                              <div className="text-xs text-white/50">撤销 ID（已保存）</div>
                              <div className="truncate font-mono text-xs text-amber-200">{revokeToken}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleCopyToken(revokeToken)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs text-white hover:bg-white/20"
                            >
                              {copiedToken ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
                              <span>{copiedToken ? '已复制' : '复制'}</span>
                            </button>
                          </div>
                        )}

                        <div className="mt-5 flex items-center justify-center gap-2.5">
                          <button type="button" onClick={() => void startQr(platform)} className="om-share-pill-btn">
                            <QrCode className="h-3.5 w-3.5" />
                            <span>再共享一个</span>
                          </button>
                          <button
                            type="button"
                            onClick={requestClose}
                            className="inline-flex h-9 items-center rounded-full border border-emerald-300/40 bg-emerald-400/20 px-5 text-[13px] font-semibold text-emerald-100 hover:bg-emerald-400/30"
                          >
                            完成
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {platform === 'kugou' && (
                          <div className="mt-3.5 w-full space-y-1.5">
                            <div
                              className="om-share-edition-switch"
                              role="group"
                              aria-label="选择酷狗客户端版本"
                              style={{ ['--edition-index' as string]: kugouEdition === 'standard' ? 1 : 0 }}
                            >
                              <span className="om-share-edition-switch__lens" aria-hidden="true" />
                              {(['lite', 'standard'] as const).map((edition) => (
                                <button
                                  key={edition}
                                  type="button"
                                  disabled={busy}
                                  aria-pressed={kugouEdition === edition}
                                  onClick={() => {
                                    if (edition !== kugouEdition) void startQr('kugou', edition);
                                  }}
                                  className="om-share-edition-switch__btn"
                                >
                                  {KUGOU_EDITION_META[edition].label}
                                </button>
                              ))}
                            </div>
                            <p className="text-[11px] text-white/52">
                              {KUGOU_EDITION_META[kugouEdition].hint}
                            </p>
                          </div>
                        )}

                        <div className={platform === 'kugou' ? 'mt-4' : 'mt-5'}>
                          <div className="om-share-qr-stage" data-phase={qrPhase}>
                            {qrDisplay ? (
                              <div key={`${platform}-${session?.sessionId || 'qr'}`} className="om-share-qr-plate">
                                <span className="om-share-corner om-share-corner--tl" aria-hidden="true" />
                                <span className="om-share-corner om-share-corner--tr" aria-hidden="true" />
                                <span className="om-share-corner om-share-corner--bl" aria-hidden="true" />
                                <span className="om-share-corner om-share-corner--br" aria-hidden="true" />
                                <img src={qrDisplay} alt="登录二维码" draggable={false} />
                              </div>
                            ) : (
                              <div className="om-share-qr-plate om-share-qr-plate--loading">
                                <MusicLoading label="加载二维码" compact className="bg-transparent" />
                              </div>
                            )}
                          </div>
                        </div>

                        {/* 单行清晰状态提示 */}
                        <div className="mt-4 flex items-center justify-center gap-2 text-sm text-white/85">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{
                              backgroundColor:
                                qrPhase === 'error' || qrPhase === 'expired'
                                  ? '#fb7185'
                                  : qrPhase === 'scanned' || qrPhase === 'verifying'
                                    ? '#34d399'
                                    : `rgb(${activeMeta.rgbCss})`,
                            }}
                            aria-hidden="true"
                          />
                          <span>{statusText || (platform === 'kugou' ? KUGOU_EDITION_META[kugouEdition].waiting : activeMeta.waiting)}</span>
                          {(qrPhase === 'expired' || qrPhase === 'error') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void startQr(platform)}
                              className="ml-1 text-xs font-semibold text-white underline decoration-white/40 underline-offset-4 hover:decoration-white"
                            >
                              刷新
                            </button>
                          )}
                        </div>

                        {error && (
                          <p className="mt-3 w-full rounded-xl border border-rose-400/25 bg-rose-500/12 px-3 py-2 text-xs text-rose-200">
                            {error}
                          </p>
                        )}

                        {/* 简洁一体化署名输入框 */}
                        <div className="om-share-name-field mt-5 w-full">
                          <PenLine className="h-4 w-4 shrink-0 text-white/38" aria-hidden="true" />
                          <input
                            id="om-share-provider-input"
                            aria-label="共享署名"
                            value={providerName}
                            onChange={(event) => setProviderName(event.target.value.slice(0, 40))}
                            maxLength={40}
                            placeholder="填写你的共享署名"
                            className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/36"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 4. 底部极简致谢晶徽条 */}
          <section
            className="om-share-reveal mt-9 w-full sm:mt-10"
            style={{ '--reveal-delay': '250ms' } as React.CSSProperties}
            aria-label="已共享用户"
          >
            <div className="flex items-center justify-center gap-2 text-sm font-medium text-white/75">
              <span>感谢共享</span>
              {contributions.length > 0 && (
                <span className="text-white/40">· {contributions.length} 位</span>
              )}
            </div>

            {!contributionsLoaded && contributions.length === 0 ? (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                {Array.from({ length: 4 }, (_, idx) => (
                  <div key={idx} className="h-9 w-28 animate-pulse rounded-full border border-white/10 bg-white/[0.04]" />
                ))}
              </div>
            ) : contributions.length > 0 ? (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                {contributions.map((item, index) => {
                  const isSvip = item.tier === 'svip';
                  const normalizedEdition = item.platform === 'kugou' ? normalizeKugouEdition(item.kugouPlatform) : undefined;
                  const platformLabel = normalizedEdition
                    ? KUGOU_EDITION_META[normalizedEdition].label
                    : (PLATFORM_META[item.platform]?.shortLabel || '网易');
                  return (
                    <Tooltip
                      key={`${item.platform}-${item.providerName}-${item.updatedAt}-${index}`}
                      content={`${item.providerName} · ${platformLabel} ${isSvip ? 'SVIP' : 'VIP'}${item.source === 'room' ? ' · 房间共享' : ''}`}
                      side="top"
                      delay={180}
                      tapToShow
                    >
                      <button
                        type="button"
                        className={`shared-contributor shared-contributor--${item.tier}`}
                        style={{ animationDelay: `${Math.min(index, 10) * 40}ms` }}
                        aria-label={`查看${item.providerName}的共享信息`}
                      >
                        <span className="shared-contributor__emblem" aria-hidden="true">
                          {isSvip ? <Crown className="h-3 w-3" /> : <Gem className="h-3 w-3" />}
                        </span>
                        <span className="shared-contributor__name">{item.providerName}</span>
                        <span className="shared-contributor__platform">· {platformLabel}</span>
                      </button>
                    </Tooltip>
                  );
                })}
              </div>
            ) : (
              <p className="mt-3 text-sm text-white/42">还没有共享记录，成为第一位点亮者 ♪</p>
            )}
          </section>
        </main>
      </div>

      {/* 汽水二次安全验证浮窗（完整保留官方沙箱策略） */}
      {secondVerifyUrl ? (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/70 p-4 backdrop-blur-md">
          <div className="flex h-[min(620px,90vh)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/15 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-black/10 px-4 py-3 text-sm font-medium text-black">
              <span>汽水安全验证</span>
              <button
                type="button"
                onClick={() => setSecondVerifyUrl('')}
                className="rounded-lg px-2.5 py-1 text-xs text-black/60 hover:bg-black/5"
                aria-label="关闭验证窗口"
              >
                关闭
              </button>
            </div>
            <iframe
              ref={secondVerifyFrameRef}
              title="汽水安全验证"
              src={secondVerifyUrl}
              sandbox={getMusicVerificationSandbox()}
              className="min-h-0 flex-1 border-0"
            />
          </div>
        </div>
      ) : null}

      {/* 右侧滑出式「取消共享」面板 */}
      {revokeOpen ? (
        <>
          <button
            type="button"
            className="om-share-drawer-scrim"
            onClick={() => setRevokeOpen(false)}
            aria-label="关闭取消共享面板"
          />
          <aside className="om-share-drawer" role="dialog" aria-modal="true" aria-label="取消共享">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
              <h3 className="text-[15px] font-semibold text-white">取消共享</h3>
              <button
                type="button"
                onClick={() => setRevokeOpen(false)}
                className="om-share-icon-btn h-8 w-8"
                aria-label="关闭"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3.5 overflow-y-auto px-5 py-4">
              {revokeToken ? (
                <div className="rounded-2xl border border-amber-300/22 bg-amber-300/[0.07] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-amber-200/90">已缓存的撤销 ID</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyToken(revokeToken)}
                      className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-xs text-amber-100 hover:bg-white/20"
                    >
                      {copiedToken ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedToken ? '已复制' : '复制'}</span>
                    </button>
                  </div>
                  <p className="mt-2 break-all font-mono text-xs text-amber-100">{revokeToken}</p>
                </div>
              ) : null}

              <input
                id="om-share-revoke-input"
                aria-label="撤销 ID"
                value={revokeInput}
                onChange={(event) => {
                  setRevokeInput(event.target.value.slice(0, 64));
                  if (revokeError) setRevokeError('');
                }}
                placeholder="输入撤销 ID"
                className="w-full rounded-2xl border border-white/12 bg-black/35 px-4 py-3 font-mono text-sm text-white outline-none placeholder:font-sans placeholder:text-white/36 focus:border-amber-300/50"
              />

              {revokeError && (
                <div className="rounded-2xl border border-rose-400/25 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200">
                  {revokeError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-white/10 px-5 py-3.5">
              <button type="button" onClick={() => setRevokeOpen(false)} className="om-share-pill-btn">
                返回
              </button>
              <button
                type="button"
                disabled={revokeBusy || !(revokeInput.trim() || revokeToken)}
                onClick={async () => {
                  const token = revokeInput.trim() || revokeToken;
                  setRevokeBusy(true);
                  setRevokeError('');
                  const result = await revokeContribution(token).catch(() => ({
                    success: false,
                    error: '取消共享失败，请稍后再试',
                    message: '',
                  }));
                  setRevokeBusy(false);
                  if (result.success) {
                    cancelRun();
                    setRevokeInput('');
                    if (token === revokeToken) {
                      setRevokeToken('');
                      try { localStorage.removeItem('openmusic:contribution-revoke-id'); } catch { /* ignore */ }
                    }
                    setRevokeOpen(false);
                    setWarmNotice('');
                    setSuccess(result.message || '共享已取消');
                    setQrPhase('confirmed');
                    void loadContributions();
                  } else {
                    setRevokeError(result.error || '取消共享失败');
                  }
                }}
                className="inline-flex h-9 items-center rounded-full border border-rose-400/40 bg-rose-500/22 px-5 text-[13px] font-semibold text-rose-100 transition-colors hover:bg-rose-500/32 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {revokeBusy ? '正在撤销…' : '确认取消'}
              </button>
            </div>
          </aside>
        </>
      ) : null}
    </div>,
    document.body,
  );
}

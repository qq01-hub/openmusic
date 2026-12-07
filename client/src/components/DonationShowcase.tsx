import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Download,
  LayoutGrid,
  Radio,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { DonationEntry } from '../lib/donations';
import { isHostPageHidden, subscribeHostVisibility } from '../hooks/useVisualRenderPolicy';
import Tooltip from './Tooltip';
import './DonationShowcase.css';

export type DonationChannel = 'wechat' | 'alipay';

interface DonationShowcaseProps {
  open: boolean;
  onClose: () => void;
  donations: DonationEntry[];
  loading?: boolean;
}

interface DustMote {
  x: number;
  y: number;
  r: number;
  speed: number;
  driftPhase: number;
  driftAmp: number;
  alpha: number;
  twinkleSpeed: number;
  depth: number;
}

interface ResonanceRipple {
  x: number;
  y: number;
  age: number;
  duration: number;
  maxRadius: number;
  color: [number, number, number];
  sparks: Array<{ angle: number; dist: number; size: number }>;
}

interface ChannelTheme {
  id: DonationChannel;
  label: string;
  src: string;
  downloadName: string;
  scanGuide: string;
  switchLabel: string;
  cornerClass: string;
  dotClass: string;
}

const CHANNELS: Record<DonationChannel, ChannelTheme> = {
  wechat: {
    id: 'wechat',
    label: '微信赞赏',
    src: '/donate-wechat.png',
    downloadName: 'OpenMusic-微信赞赏码.png',
    scanGuide: '微信扫一扫赞赏',
    switchLabel: '切至支付宝',
    cornerClass: 'text-emerald-300/75',
    dotClass: 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]',
  },
  alipay: {
    id: 'alipay',
    label: '支付宝',
    src: '/donate-alipay.png',
    downloadName: 'OpenMusic-支付宝赞赏码.png',
    scanGuide: '支付宝扫一扫赞赏',
    switchLabel: '切至微信',
    cornerClass: 'text-sky-300/75',
    dotClass: 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.9)]',
  },
};

const PILLARS = [
  { icon: Server, title: '低延迟同步' },
  { icon: Sparkles, title: '持续视觉打磨' },
  { icon: ShieldCheck, title: '纯粹无广告' },
] as const;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mixRgb(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number,
): [number, number, number] {
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t)),
  ];
}

function rgbaStr(rgb: [number, number, number], alpha: number): string {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(3)})`;
}

function createDustMotes(count: number): DustMote[] {
  const motes: DustMote[] = [];
  for (let i = 0; i < count; i += 1) {
    const depth = 0.35 + ((i * 37) % 100) / 150;
    motes.push({
      x: ((i * 73.13 + 17) % 100) / 100,
      y: ((i * 41.7 + 9) % 100) / 100,
      r: 0.9 + depth * 1.45,
      speed: (0.009 + depth * 0.015),
      driftPhase: i * 1.17,
      driftAmp: 0.008 + depth * 0.014,
      alpha: 0.16 + depth * 0.34,
      twinkleSpeed: 1.1 + (i % 7) * 0.35,
      depth,
    });
  }
  return motes;
}

function formatRank(index: number): string {
  return String(index + 1).padStart(2, '0');
}

export default function DonationShowcase({
  open,
  onClose,
  donations,
  loading = false,
}: DonationShowcaseProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number>(0);
  const pulseTimerRef = useRef<number>(0);
  const leavingRef = useRef(false);

  const [leaving, setLeaving] = useState(false);
  const [channel, setChannel] = useState<DonationChannel>('wechat');
  const [scrolled, setScrolled] = useState(false);
  const [echoCount, setEchoCount] = useState(0);
  const [cardPulse, setCardPulse] = useState(false);
  const [wallView, setWallView] = useState<'marquee' | 'grid'>('marquee');

  const canvasStateRef = useRef({
    t: 0,
    channelMix: 0,
    targetMix: 0,
    mx: 0,
    my: 0,
    tx: 0,
    ty: 0,
    waveBoost: 0,
    W: 0,
    H: 0,
    dpr: 1,
    motes: createDustMotes(42),
    ripples: [] as ResonanceRipple[],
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

  const sortedDonations = useMemo(
    () =>
      [...donations].sort((a, b) => {
        const dateDiff = String(a.date).localeCompare(String(b.date));
        if (dateDiff !== 0) return dateDiff;
        return Number(b.amount || 0) - Number(a.amount || 0);
      }),
    [donations],
  );

  const emitRipple = useCallback((clientX?: number, clientY?: number, boost = 0.65) => {
    const S = canvasStateRef.current;
    const x = clientX ?? (S.W ? S.W * 0.64 : window.innerWidth * 0.64);
    const y = clientY ?? (S.H ? S.H * 0.44 : window.innerHeight * 0.44);
    const color = mixRgb([255, 110, 146], [88, 198, 255], S.channelMix);
    const sparks = Array.from({ length: 10 }, (_, idx) => ({
      angle: (Math.PI * 2 * idx) / 10 + (idx % 2) * 0.19,
      dist: 48 + (idx % 4) * 26,
      size: 1.5 + (idx % 3) * 0.7,
    }));
    S.ripples.push({
      x,
      y,
      age: 0,
      duration: 1.25,
      maxRadius: Math.min(S.W || 1200, S.H || 800) * 0.34,
      color,
      sparks,
    });
    if (S.ripples.length > 8) S.ripples.shift();
    S.waveBoost = Math.min(1.5, S.waveBoost + boost);
  }, []);

  const triggerCardSweep = useCallback(() => {
    window.clearTimeout(pulseTimerRef.current);
    setCardPulse(false);
    window.requestAnimationFrame(() => {
      setCardPulse(true);
      pulseTimerRef.current = window.setTimeout(() => setCardPulse(false), 920);
    });
  }, []);

  const handleSelectChannel = useCallback(
    (next: DonationChannel) => {
      if (next === channel) return;
      setChannel(next);
      canvasStateRef.current.targetMix = next === 'alipay' ? 1 : 0;
      const cardRect = tiltRef.current?.getBoundingClientRect();
      if (cardRect) {
        emitRipple(cardRect.left + cardRect.width * 0.5, cardRect.top + cardRect.height * 0.5, 0.75);
      } else {
        emitRipple(undefined, undefined, 0.75);
      }
      triggerCardSweep();
    },
    [channel, emitRipple, triggerCardSweep],
  );

  const handleSendEcho = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      setEchoCount((prev) => prev + 1);
      const rect = event.currentTarget.getBoundingClientRect();
      emitRipple(rect.left + rect.width * 0.5, rect.top + rect.height * 0.5, 0.95);
      triggerCardSweep();
    },
    [emitRipple, triggerCardSweep],
  );

  const requestClose = useCallback(() => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    const reduced = typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    closeTimerRef.current = window.setTimeout(() => {
      leavingRef.current = false;
      setLeaving(false);
      onClose();
    }, reduced ? 120 : 290);
  }, [onClose]);

  useEffect(() => () => {
    window.clearTimeout(closeTimerRef.current);
    window.clearTimeout(pulseTimerRef.current);
  }, []);

  // 打开时管理背景 inert、焦点还原与 ESC 快捷关闭
  useEffect(() => {
    if (!open) return undefined;
    leavingRef.current = false;
    setLeaving(false);
    const root = rootRef.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const appRoot = document.getElementById('root');
    const wasInert = appRoot?.inert ?? false;
    if (appRoot) appRoot.inert = true;
    root?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.repeat) {
        event.preventDefault();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (appRoot) appRoot.inert = wasInert;
      if (previousFocus?.isConnected && !root?.contains(previousFocus)) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [open, requestClose]);

  const canvasRedrawRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    canvasStateRef.current.targetMix = channel === 'alipay' ? 1 : 0;
    if (
      typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      canvasRedrawRef.current?.();
    }
  }, [channel]);

  // Retina 2D 极光声波星海 Canvas 渲染循环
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
          S.t = 3.2;
          S.channelMix = S.targetMix;
          S.waveBoost = 0;
          S.ripples.length = 0;
        } else {
          S.t += dt;
          S.channelMix += (S.targetMix - S.channelMix) * Math.min(1, dt * 4.5);
          S.mx += (S.tx - S.mx) * 0.055;
          S.my += (S.ty - S.my) * 0.055;
          S.waveBoost *= Math.exp(-dt * 2.4);
        }

        const W = S.W;
        const H = S.H;
        const primaryRgb = mixRgb([255, 77, 109], [56, 189, 248], S.channelMix);
        const secondaryRgb = mixRgb([52, 211, 153], [129, 140, 248], S.channelMix);
        const accentRgb = mixRgb([251, 191, 36], [244, 114, 182], S.channelMix);

        ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#05060a';
        ctx.fillRect(0, 0, W, H);

        ctx.globalCompositeOperation = 'lighter';

        // 1. 三重游走极光星云
        const orbs: Array<{
          x: number;
          y: number;
          r: number;
          rgb: [number, number, number];
          alpha: number;
        }> = [
          {
            x: W * (0.24 + Math.sin(S.t * 0.22) * 0.04) + S.mx * 42,
            y: H * (0.28 + Math.cos(S.t * 0.18) * 0.04) + S.my * 28,
            r: Math.max(W, H) * 0.44,
            rgb: primaryRgb,
            alpha: 0.14,
          },
          {
            x: W * (0.76 + Math.cos(S.t * 0.19) * 0.04) - S.mx * 36,
            y: H * (0.44 + Math.sin(S.t * 0.24) * 0.04) - S.my * 24,
            r: Math.max(W, H) * 0.42,
            rgb: secondaryRgb,
            alpha: 0.13,
          },
          {
            x: W * (0.52 + Math.sin(S.t * 0.15 + 1.4) * 0.06) + S.mx * 24,
            y: H * (0.8 + Math.cos(S.t * 0.16) * 0.03),
            r: Math.max(W, H) * 0.36,
            rgb: accentRgb,
            alpha: 0.075,
          },
        ];

        for (const orb of orbs) {
          const grad = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.r);
          grad.addColorStop(0, rgbaStr(orb.rgb, orb.alpha));
          grad.addColorStop(0.5, rgbaStr(orb.rgb, orb.alpha * 0.32));
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          const rx = Math.max(0, orb.x - orb.r);
          const ry = Math.max(0, orb.y - orb.r);
          const rw = Math.min(W, orb.x + orb.r) - rx;
          const rh = Math.min(H, orb.y + orb.r) - ry;
          if (rw > 0 && rh > 0) ctx.fillRect(rx, ry, rw, rh);
        }

        // 2. 三条交织谐波声波带
        const waveBaseY = H * 0.66 + S.my * 16;
        const segments = W < 640 ? 48 : 88;
        const pointerNormX = 0.5 + S.mx;
        const energy = 1 + S.waveBoost * 1.15;

        const waveConfigs: Array<{
          freq: number;
          speed: number;
          amp: number;
          phase: number;
          rgb: [number, number, number];
          alpha: number;
          width: number;
        }> = [
          { freq: 2.2, speed: 0.72, amp: 24, phase: 0, rgb: primaryRgb, alpha: 0.34, width: 1.8 },
          { freq: 3.1, speed: -0.58, amp: 17, phase: 1.7, rgb: secondaryRgb, alpha: 0.28, width: 1.4 },
          { freq: 4.4, speed: 0.94, amp: 11, phase: 3.1, rgb: accentRgb, alpha: 0.2, width: 1.1 },
        ];

        for (const wave of waveConfigs) {
          ctx.beginPath();
          for (let i = 0; i <= segments; i += 1) {
            const u = i / segments;
            const x = u * W;
            const edgeFade = Math.sin(u * Math.PI);
            const pointerPull = Math.exp(-(((u - pointerNormX) * 3.8) ** 2));
            const y =
              waveBaseY
              + Math.sin(u * Math.PI * wave.freq + S.t * wave.speed + wave.phase)
                * wave.amp
                * edgeFade
                * energy
              + Math.cos(u * Math.PI * (wave.freq * 1.65) - S.t * 0.52)
                * (wave.amp * 0.34)
                * edgeFade
              - pointerPull * 20 * edgeFade;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          const strokeGrad = ctx.createLinearGradient(0, waveBaseY, W, waveBaseY);
          strokeGrad.addColorStop(0, rgbaStr(wave.rgb, 0));
          strokeGrad.addColorStop(0.22, rgbaStr(wave.rgb, wave.alpha));
          strokeGrad.addColorStop(0.5, rgbaStr([255, 242, 248], wave.alpha * 1.25));
          strokeGrad.addColorStop(0.78, rgbaStr(wave.rgb, wave.alpha));
          strokeGrad.addColorStop(1, rgbaStr(wave.rgb, 0));
          ctx.strokeStyle = strokeGrad;
          ctx.lineWidth = wave.width;
          ctx.stroke();
        }

        // 3. 轻盈上浮星尘光粒
        for (const mote of S.motes) {
          if (!isReduced) {
            mote.y -= mote.speed * dt;
            if (mote.y < -0.04) mote.y = 1.04;
          }
          const twinkle = 0.55 + 0.45 * Math.sin(S.t * mote.twinkleSpeed + mote.driftPhase);
          const x =
            (mote.x + Math.sin(S.t * 0.45 + mote.driftPhase) * mote.driftAmp) * W
            + S.mx * 26 * mote.depth;
          const y = mote.y * H + S.my * 18 * mote.depth;
          const alpha = mote.alpha * twinkle;
          const tint = mote.depth > 0.72 ? accentRgb : mote.depth > 0.52 ? primaryRgb : secondaryRgb;
          ctx.fillStyle = rgbaStr(tint, alpha);
          ctx.beginPath();
          ctx.arc(x, y, mote.r, 0, Math.PI * 2);
          ctx.fill();
        }

        // 4. 互动声波星光涟漪
        for (let i = S.ripples.length - 1; i >= 0; i -= 1) {
          const rip = S.ripples[i]!;
          rip.age += dt;
          const p = Math.min(1, Math.max(0, rip.age / rip.duration));
          if (p >= 1) {
            S.ripples.splice(i, 1);
            continue;
          }
          const eased = 1 - (1 - p) ** 3;
          const fade = (1 - p) ** 1.6;
          const radius = Math.max(1, 16 + eased * rip.maxRadius);

          ctx.strokeStyle = rgbaStr(rip.color, 0.48 * fade);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(rip.x, rip.y, radius, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = rgbaStr([255, 240, 246], 0.28 * fade);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(rip.x, rip.y, radius * 0.68, 0, Math.PI * 2);
          ctx.stroke();

          for (const sp of rip.sparks) {
            const dist = eased * sp.dist * 1.45;
            const sx = rip.x + Math.cos(sp.angle) * dist;
            const sy = rip.y + Math.sin(sp.angle) * dist - eased * 18;
            ctx.fillStyle = rgbaStr([255, 244, 248], 0.72 * fade);
            ctx.beginPath();
            ctx.arc(sx, sy, sp.size * (1 - p * 0.4), 0, Math.PI * 2);
            ctx.fill();
          }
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

  // 3D 卡片阻尼弹簧物理循环（仅操作 CSS 变量，无 React 频繁重渲染）
  const startTiltSpring = useCallback(() => {
    const T = tiltStateRef.current;
    if (T.rafId) return;
    const step = () => {
      const node = tiltRef.current;
      if (!node) {
        T.rafId = 0;
        return;
      }
      T.rx += (T.trx - T.rx) * 0.14;
      T.ry += (T.try - T.ry) * 0.14;
      T.gx += (T.tgx - T.gx) * 0.16;
      T.gy += (T.tgy - T.gy) * 0.16;
      T.go += (T.tgo - T.go) * 0.14;

      node.style.setProperty('--tilt-x', `${T.rx.toFixed(2)}deg`);
      node.style.setProperty('--tilt-y', `${T.ry.toFixed(2)}deg`);
      node.style.setProperty('--glare-x', `${T.gx.toFixed(1)}%`);
      node.style.setProperty('--glare-y', `${T.gy.toFixed(1)}%`);
      node.style.setProperty('--glare-o', T.go.toFixed(3));

      const settled =
        !T.active
        && Math.abs(T.rx) < 0.04
        && Math.abs(T.ry) < 0.04
        && Math.abs(T.go) < 0.01;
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
      T.trx = -ny * 14;
      T.try = nx * 16;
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

  const marqueeRows = useMemo(() => {
    if (sortedDonations.length < 6) return null;
    const indexed = sortedDonations.map((entry, index) => ({ entry, index }));
    const rowA = indexed.filter((_, idx) => idx % 2 === 0);
    const rowB = indexed.filter((_, idx) => idx % 2 === 1);
    return {
      rowA: [...rowA, ...rowA],
      rowB: [...rowB, ...rowB],
      durA: `${Math.max(24, rowA.length * 5.2).toFixed(1)}s`,
      durB: `${Math.max(26, rowB.length * 5.6).toFixed(1)}s`,
    };
  }, [sortedDonations]);

  if (!open) return null;

  const isAlipay = channel === 'alipay';

  const renderCardFace = (faceId: DonationChannel) => {
    const meta = CHANNELS[faceId];
    const isActiveFace = channel === faceId;
    const otherChannel: DonationChannel = faceId === 'wechat' ? 'alipay' : 'wechat';
    return (
      <div
        className={`om-donate-face om-donate-face--${faceId}`}
        data-pulse={isActiveFace && cardPulse ? 'true' : undefined}
        aria-hidden={!isActiveFace}
      >
        <div className="om-donate-face__fx" aria-hidden="true">
          <div className="om-donate-face__foil" />
          <div className="om-donate-face__glare" />
          <div className="om-donate-face__sweep" />
        </div>

        {/* 卡片顶部栏 */}
        <div className="relative z-10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} aria-hidden="true" />
            <span className="text-sm font-semibold tracking-wide text-white/95">{meta.label}</span>
          </div>
          <Tooltip content="保存二维码">
            <a
              href={meta.src}
              download={meta.downloadName}
              tabIndex={isActiveFace ? 0 : -1}
              className="om-donate-card-icon-btn"
              aria-label="保存二维码"
            >
              <Download className="h-3.5 w-3.5" />
            </a>
          </Tooltip>
        </div>

        {/* 悬浮高对比度二维码舞台 */}
        <div className="om-donate-qr-wrap">
          <div className={`om-donate-qr-plate ${meta.cornerClass}`}>
            <span className="om-donate-qr-corner om-donate-qr-corner--tl" aria-hidden="true" />
            <span className="om-donate-qr-corner om-donate-qr-corner--tr" aria-hidden="true" />
            <span className="om-donate-qr-corner om-donate-qr-corner--bl" aria-hidden="true" />
            <span className="om-donate-qr-corner om-donate-qr-corner--br" aria-hidden="true" />
            <img
              src={meta.src}
              alt={`${meta.label}赞赏二维码`}
              loading="eager"
              decoding="async"
              draggable={false}
            />
          </div>
        </div>

        {/* 扫码引导与翻面切换 */}
        <div className="relative z-10 flex items-center justify-between gap-2 pt-1">
          <span className="text-sm font-medium text-white/90">{meta.scanGuide}</span>
          <button
            type="button"
            tabIndex={isActiveFace ? 0 : -1}
            onClick={() => handleSelectChannel(otherChannel)}
            className="om-donate-card-action"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{meta.switchLabel}</span>
          </button>
        </div>
      </div>
    );
  };

  return createPortal(
    <div
      ref={rootRef}
      className="om-donate-stage"
      data-channel={channel}
      data-leaving={leaving ? 'true' : undefined}
      role="dialog"
      aria-modal="true"
      aria-label="支持 OpenMusic 赞赏页面"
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
        // 点击纯空白背景时发射一道柔和的声波星光涟漪
        const target = event.target as HTMLElement | null;
        if (target?.closest('button, a, .om-donate-card-stage, .om-donate-supporter-card, .om-donate-star-chip')) {
          return;
        }
        emitRipple(event.clientX, event.clientY, 0.45);
      }}
    >
      <canvas ref={canvasRef} className="om-donate-stage__canvas" aria-hidden="true" />
      <div className="om-donate-stage__vignette" aria-hidden="true" />

      <div
        ref={scrollRef}
        className="om-donate-stage__scroll scrollbar-hide"
        onScroll={(event) => {
          const isScrolled = event.currentTarget.scrollTop > 18;
          if (isScrolled !== scrolled) setScrolled(isScrolled);
        }}
      >
        {/* 顶部极简悬浮栏 */}
        <header className="om-donate-topbar" data-scrolled={scrolled ? 'true' : undefined}>
          <div className="mx-auto flex max-w-[1080px] items-center justify-between gap-3 px-4 py-4 sm:px-6 lg:px-8">
            <button type="button" onClick={requestClose} className="om-donate-back-btn">
              <ArrowLeft className="h-4 w-4" />
              <span>返回大厅</span>
            </button>

            <Tooltip content="关闭页面">
              <button
                type="button"
                onClick={requestClose}
                className="om-donate-close-btn"
                aria-label="关闭赞赏页面"
              >
                <X className="h-4 w-4" />
              </button>
            </Tooltip>
          </div>
        </header>

        {/* 主体舞台 */}
        <main className="mx-auto max-w-[1080px] px-4 pb-16 pt-2 sm:px-6 sm:pt-8 lg:px-8 lg:pt-12">
          <section className="grid grid-cols-1 items-center gap-8 sm:gap-10 lg:grid-cols-[minmax(0,1.08fr)_minmax(340px,380px)] lg:gap-14">
            {/* 左栏：简约大气主视觉 */}
            <div className="order-1 space-y-5 sm:space-y-7">
              <div className="om-donate-reveal space-y-4" style={{ '--reveal-delay': '60ms' } as React.CSSProperties}>
                <h1 className="om-donate-hero-title text-white">
                  <span className="block">支持 OpenMusic</span>
                  <span className="om-donate-hero-gradient mt-1.5 block">让每一首好歌都有回响</span>
                </h1>
                <p className="max-w-lg text-sm leading-relaxed text-white/60 sm:text-[15.5px]">
                  感谢每一份支持与心意，让 OpenMusic 持续保持低延迟同步与纯净无广告的听歌体验。
                </p>
              </div>

              {/* 轻量价值标识行 */}
              <div
                className="om-donate-reveal hidden flex-wrap items-center gap-5 sm:flex"
                style={{ '--reveal-delay': '140ms' } as React.CSSProperties}
              >
                {PILLARS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <span key={item.title} className="inline-flex items-center gap-2 text-sm text-white/75">
                      <Icon className="h-4 w-4 text-pink-200/80" aria-hidden="true" />
                      <span>{item.title}</span>
                    </span>
                  );
                })}
              </div>

              {/* 星光共鸣按钮 + 简洁备注说明 */}
              <div
                className="om-donate-reveal hidden flex-col items-start gap-4 pt-1 sm:flex"
                style={{ '--reveal-delay': '210ms' } as React.CSSProperties}
              >
                <button type="button" onClick={handleSendEcho} className="om-donate-echo-btn">
                  <Sparkles className="h-4 w-4 text-amber-200" />
                  <span>{echoCount > 0 ? `已点亮 ${echoCount} 道星光回响` : '点亮一道心意星光'}</span>
                </button>

                <p className="text-xs leading-relaxed text-white/46">
                  赞赏备注留下昵称，确认后将收录至下方致谢星墙（仅公开署名与日期，不展示金额）。
                </p>
              </div>
            </div>

            {/* 右栏：3D 悬浮翻面赞赏卡（柔和流光光晕托底） */}
            <div
              className="om-donate-reveal order-2 flex flex-col items-center gap-5"
              style={{ '--reveal-delay': '140ms' } as React.CSSProperties}
            >
              {/* 弹簧滑块切换器 */}
              <div
                className="om-donate-switcher"
                data-channel={channel}
                role="tablist"
                aria-label="选择赞赏方式"
              >
                <span className="om-donate-switcher__thumb" aria-hidden="true" />
                {(['wechat', 'alipay'] as const).map((id) => {
                  const meta = CHANNELS[id];
                  const selected = channel === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => handleSelectChannel(id)}
                      className="om-donate-switcher__btn"
                    >
                      <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} aria-hidden="true" />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* 3D 悬浮卡片 + 柔和呼吸光晕 */}
              <div
                className="om-donate-card-stage"
                onPointerMove={handleCardPointerMove}
                onPointerLeave={handleCardPointerLeave}
              >
                <div className="om-donate-card-aura" aria-hidden="true" />

                <div ref={tiltRef} className="om-donate-tilt">
                  <div className="om-donate-flipper" data-flipped={isAlipay ? 'true' : 'false'}>
                    {renderCardFace('wechat')}
                    {renderCardFace('alipay')}
                  </div>
                </div>
              </div>

              {/* 移动端底部补充共鸣按钮与备注提示 */}
              <div className="flex w-full flex-col items-center gap-3 text-center sm:hidden">
                <button type="button" onClick={handleSendEcho} className="om-donate-echo-btn">
                  <Sparkles className="h-4 w-4 text-amber-200" />
                  <span>{echoCount > 0 ? `已点亮 ${echoCount} 道星光回响` : '点亮一道心意星光'}</span>
                </button>
                <p className="max-w-xs text-xs leading-relaxed text-white/46">
                  赞赏备注留下昵称，确认后收录至致谢星墙（不展示金额）。
                </p>
              </div>
            </div>
          </section>

          {/* 光线分割 */}
          <div className="om-donate-reveal my-10 sm:my-14" style={{ '--reveal-delay': '260ms' } as React.CSSProperties}>
            <div className="om-donate-divider" aria-hidden="true" />
          </div>

          {/* 致谢星墙 */}
          <section
            className="om-donate-reveal space-y-5"
            style={{ '--reveal-delay': '320ms' } as React.CSSProperties}
            aria-label="致谢星墙"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-baseline gap-2.5">
                <h2 className="text-lg font-semibold tracking-tight text-white">致谢星墙</h2>
                {sortedDonations.length > 0 && (
                  <span className="text-xs tabular-nums text-white/45">· {sortedDonations.length} 位</span>
                )}
              </div>

              {marqueeRows && (
                <div className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.05] p-1">
                  <button
                    type="button"
                    onClick={() => setWallView('marquee')}
                    className={`om-press-sm inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      wallView === 'marquee' ? 'bg-white/14 text-white' : 'text-white/55 hover:text-white/85'
                    }`}
                  >
                    <Radio className="h-3.5 w-3.5" />
                    <span>星轨</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWallView('grid')}
                    className={`om-press-sm inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      wallView === 'grid' ? 'bg-white/14 text-white' : 'text-white/55 hover:text-white/85'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span>全部</span>
                  </button>
                </div>
              )}
            </div>

            {loading && sortedDonations.length === 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 3 }, (_, idx) => (
                  <div
                    key={idx}
                    className="h-[54px] animate-pulse rounded-[18px] border border-white/10 bg-white/[0.04]"
                  />
                ))}
              </div>
            ) : sortedDonations.length > 0 ? (
              marqueeRows && wallView === 'marquee' ? (
                <div className="space-y-3">
                  <div className="om-donate-marquee-wrap py-1">
                    <div
                      className="om-donate-marquee-track"
                      style={{ '--marquee-dur': marqueeRows.durA } as React.CSSProperties}
                    >
                      {marqueeRows.rowA.map(({ entry, index }, idx) => (
                        <div key={`a-${entry.id}-${idx}`} className="om-donate-star-chip">
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-pink-300/25 bg-pink-400/15 font-mono text-[11px] font-semibold tabular-nums text-pink-100">
                            {formatRank(index)}
                          </span>
                          <span className="max-w-[180px] truncate text-sm font-medium text-white/92">
                            {entry.name}
                          </span>
                          <span className="font-mono text-xs text-white/40">{entry.date}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="om-donate-marquee-wrap py-1">
                    <div
                      className="om-donate-marquee-track om-donate-marquee-track--reverse"
                      style={{ '--marquee-dur': marqueeRows.durB } as React.CSSProperties}
                    >
                      {marqueeRows.rowB.map(({ entry, index }, idx) => (
                        <div key={`b-${entry.id}-${idx}`} className="om-donate-star-chip">
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-sky-300/25 bg-sky-400/15 font-mono text-[11px] font-semibold tabular-nums text-sky-100">
                            {formatRank(index)}
                          </span>
                          <span className="max-w-[180px] truncate text-sm font-medium text-white/92">
                            {entry.name}
                          </span>
                          <span className="font-mono text-xs text-white/40">{entry.date}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {sortedDonations.map((entry, index) => (
                    <div key={entry.id} className="om-donate-supporter-card">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-pink-300/25 bg-pink-400/14 font-mono text-[11px] font-semibold tabular-nums text-pink-100">
                          {formatRank(index)}
                        </span>
                        <span className="truncate text-sm font-medium text-white/92">{entry.name}</span>
                      </span>
                      <span className="shrink-0 font-mono text-xs text-white/42">{entry.date}</span>
                    </div>
                  ))}
                </div>
              )
            ) : (
              <p className="py-6 text-center text-sm text-white/45">
                星幕已点亮，等待第一位同行支持者 ♪
              </p>
            )}
          </section>
        </main>
      </div>
    </div>,
    document.body,
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  HelpCircle,
  Maximize2,
  Minimize2,
  RefreshCw,
  Share2,
  X,
} from 'lucide-react';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  LISTENING_CARD_THEMES,
  buildCardFilename,
  renderListeningCard,
  type ListeningCardPeriodStats,
  type ListeningCardStatsResponse,
} from '../lib/listeningCardRenderer';
import { copyToClipboard } from '../lib/copyToClipboard';
import { isNativeAppWebView, saveImageWithNative } from '../lib/nativeWebView';
import Tooltip from './Tooltip';
import MusicLoading from './MusicLoading';

interface ListeningCardModalProps {
  open: boolean;
  roomId: string;
  roomName: string;
  shareUrl: string;
  shareText: string;
  onClose: () => void;
  onToast?: (message: string, type?: 'success' | 'error') => void;
}

const DEFAULT_THEME_ID = 2; // 黑胶画报

export default function ListeningCardModal({
  open,
  roomId,
  roomName,
  shareUrl,
  shareText,
  onClose,
  onToast,
}: ListeningCardModalProps) {
  const [stats, setStats] = useState<ListeningCardStatsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [personal, setPersonal] = useState(false);
  const [periodIndex, setPeriodIndex] = useState(0);
  const [themeId, setThemeId] = useState(DEFAULT_THEME_ID);
  const [cleanPreview, setCleanPreview] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [fullImageUrl, setFullImageUrl] = useState('');
  const [copiedText, setCopiedText] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusTip, setStatusTip] = useState('1080 × 1440 高清竖图 · 可点击卡片进入纯图截图');

  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const thumbCanvasRefs = useRef<Array<HTMLCanvasElement | null>>([]);
  const qrImageRef = useRef<HTMLImageElement | null>(null);
  const [qrVersion, setQrVersion] = useState(0);
  const shareFileRef = useRef<File | null>(null);
  const renderVersionRef = useRef(0);
  const savingRef = useRef(false);

  const inNativeApp = isNativeAppWebView();
  const activeTheme = LISTENING_CARD_THEMES[themeId] ?? LISTENING_CARD_THEMES[0];

  const loadStats = useCallback(async () => {
    if (!roomId) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/listening-card`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || '获取听歌统计失败');
      }
      const data = (await res.json()) as ListeningCardStatsResponse;
      setStats(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : '获取听歌统计失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    if (!open) {
      setCleanPreview(false);
      setRulesOpen(false);
      setFullImageUrl('');
      setCopiedText(false);
      return;
    }
    void loadStats();
  }, [open, loadStats]);

  useEffect(() => {
    if (!open || !shareUrl) return;
    let cancelled = false;
    void QRCode.toDataURL(shareUrl, { width: 320, margin: 1, errorCorrectionLevel: 'M' })
      .then((dataUrl) => {
        if (cancelled) return;
        const img = new Image();
        img.onload = () => {
          if (cancelled) return;
          qrImageRef.current = img;
          setQrVersion((v) => v + 1);
        };
        img.onerror = () => {
          if (cancelled) return;
          qrImageRef.current = null;
          setQrVersion((v) => v + 1);
        };
        img.src = dataUrl;
      })
      .catch(() => {
        if (!cancelled) {
          qrImageRef.current = null;
          setQrVersion((v) => v + 1);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, shareUrl]);

  const currentPeriod: ListeningCardPeriodStats | null = useMemo(() => {
    if (!stats?.periods?.length) return null;
    return stats.periods[periodIndex] ?? stats.periods[0];
  }, [stats, periodIndex]);

  const effectiveRoomName = stats?.roomName || roomName || roomId;

  // 绘制主卡与 5 个主题缩略图
  useEffect(() => {
    if (!open || !currentPeriod || !mainCanvasRef.current) return;
    const canvas = mainCanvasRef.current;

    if (!cleanPreview) {
      // 先绘制缩略图（复用主画布再缩放至 216x288）
      LISTENING_CARD_THEMES.forEach((t, idx) => {
        const thumb = thumbCanvasRefs.current[idx];
        if (!thumb) return;
        renderListeningCard({
          canvas,
          themeId: t.id,
          personal,
          roomName: effectiveRoomName,
          period: currentPeriod,
          qrImage: qrImageRef.current,
        });
        const mini = thumb.getContext('2d');
        if (mini) {
          mini.clearRect(0, 0, thumb.width, thumb.height);
          mini.imageSmoothingQuality = 'high';
          mini.drawImage(canvas, 0, 0, thumb.width, thumb.height);
        }
      });
    }

    // 绘制当前选中主卡
    renderListeningCard({
      canvas,
      themeId,
      personal,
      roomName: effectiveRoomName,
      period: currentPeriod,
      qrImage: qrImageRef.current,
    });

    const rev = ++renderVersionRef.current;
    shareFileRef.current = null;
    if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function') {
      const fname = buildCardFilename(personal, currentPeriod.label, activeTheme.name);
      canvas.toBlob((blob) => {
        if (renderVersionRef.current !== rev || !blob) return;
        shareFileRef.current = new File([blob], fname, { type: 'image/png' });
      }, 'image/png');
    }
  }, [open, cleanPreview, currentPeriod, personal, themeId, effectiveRoomName, qrVersion, activeTheme.name]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      if (fullImageUrl) setFullImageUrl('');
      else if (rulesOpen) setRulesOpen(false);
      else if (cleanPreview) setCleanPreview(false);
      else onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, fullImageUrl, rulesOpen, cleanPreview, onClose]);

  const handleSave = async () => {
    if (savingRef.current) return;
    const canvas = mainCanvasRef.current;
    if (!canvas || !currentPeriod) return;
    const filename = buildCardFilename(personal, currentPeriod.label, activeTheme.name);
    savingRef.current = true;
    setSaving(true);
    try {
      if (isNativeAppWebView()) {
        setStatusTip('正在保存到系统相册…');
        const dataUrl = canvas.toDataURL('image/png');
        const result = await saveImageWithNative({ dataUrl, filename });
        if (result.ok) {
          const albumHint = result.album && result.album !== 'Photos'
            ? `（${result.album} 相册）`
            : '';
          setStatusTip(`已保存到系统相册${albumHint}`);
          onToast?.(`听歌卡已保存到系统相册${albumHint}`, 'success');
          return;
        }
        if (result.error === 'PERMISSION_DENIED') {
          setStatusTip('未授予相册权限，请在系统设置中开启后重试');
          onToast?.('未授予相册保存权限，请在系统设置中开启后重试', 'error');
          return;
        }
        if (result.error === 'UNSUPPORTED') {
          setStatusTip('当前 App 版本暂不支持直接存图，请更新 App 或使用「纯图截图」');
          onToast?.('当前 App 版本暂不支持直接保存到相册，请更新 App 或使用「纯图截图」', 'error');
          return;
        }
        if (result.error === 'SAVE_IN_PROGRESS') {
          setStatusTip('正在等待相册权限确认，请稍后再试');
          onToast?.('正在等待相册权限确认，请稍后再试', 'error');
          return;
        }
        setStatusTip('保存失败，请重试或点击「纯图截图」手动截屏');
        onToast?.(result.message || '保存听歌卡失败，请稍后重试', 'error');
        return;
      }

      const blob = await new Promise<Blob | null>((resolve) => {
        try {
          canvas.toBlob(resolve, 'image/png');
        } catch {
          resolve(null);
        }
      });
      const objectUrl = blob ? URL.createObjectURL(blob) : null;
      const link = document.createElement('a');
      link.href = objectUrl || canvas.toDataURL('image/png');
      link.download = filename;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      if (objectUrl) {
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      }
      setStatusTip('已开始保存 1080 × 1440 高清 PNG');
      onToast?.('听歌卡图片已开始下载', 'success');
    } catch {
      setStatusTip('保存失败，请稍后重试');
      onToast?.('保存听歌卡失败，请稍后重试', 'error');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const openFullImage = () => {
    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    setFullImageUrl(canvas.toDataURL('image/png'));
  };

  const handleShare = async () => {
    const canvas = mainCanvasRef.current;
    if (!canvas || !currentPeriod) return;
    const fname = buildCardFilename(personal, currentPeriod.label, activeTheme.name);
    try {
      if (!shareFileRef.current && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function') {
        const dataUrl = canvas.toDataURL('image/png');
        const bytes = atob(dataUrl.split(',')[1] || '');
        const image = Uint8Array.from(bytes, (b) => b.charCodeAt(0));
        shareFileRef.current = new File([image], fname, { type: 'image/png' });
      }
      if (shareFileRef.current && navigator.canShare?.({ files: [shareFileRef.current] })) {
        await navigator.share({
          files: [shareFileRef.current],
          title: `${effectiveRoomName} · OpenMusic 听歌卡`,
          text: shareText,
        });
        return;
      }
      openFullImage();
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      openFullImage();
    }
  };

  const handleCopyInvite = async () => {
    if (!shareText) return;
    const ok = await copyToClipboard(shareText);
    if (!ok) {
      onToast?.('复制失败，请手动复制', 'error');
      return;
    }
    setCopiedText(true);
    onToast?.('邀请文案与房间链接已复制', 'success');
    window.setTimeout(() => setCopiedText(false), 2000);
  };

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="房间听歌卡"
    >
      <button
        type="button"
        className="room-feature-scrim absolute inset-0"
        onClick={() => {
          if (cleanPreview) setCleanPreview(false);
          else onClose();
        }}
        aria-label="关闭听歌卡"
      />

      {cleanPreview ? (
        <div
          className="relative z-10 flex max-h-[96dvh] flex-col items-center gap-3"
          onClick={() => setCleanPreview(false)}
        >
          <canvas
            ref={mainCanvasRef}
            width={CARD_WIDTH}
            height={CARD_HEIGHT}
            className="max-h-[88dvh] w-auto max-w-[94vw] cursor-zoom-out rounded-xl shadow-2xl"
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCleanPreview(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/70 px-4 py-1.5 text-xs text-white/90 hover:bg-black/85"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            退出纯图模式（Esc）
          </button>
        </div>
      ) : (
        <section
          className="room-feature-dialog overflow-y-auto relative z-10 flex max-h-[94dvh] w-full max-w-[820px] flex-col rounded-[26px] border border-white/15 p-4 text-white shadow-2xl sm:p-6"
          style={{
            background: `radial-gradient(ellipse at 25% 18%, ${activeTheme.glow}55, transparent 62%), linear-gradient(168deg, rgba(24, 25, 34, 0.94), rgba(14, 15, 21, 0.96))`,
          }}
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h2 className="text-lg font-semibold tracking-tight text-white">听歌卡</h2>
              <span className="rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-0.5 text-[11px] text-white/70">
                {effectiveRoomName}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Tooltip content="刷新实时统计">
                <button
                  type="button"
                  onClick={() => void loadStats()}
                  disabled={loading}
                  className="rounded-xl p-1.5 text-white/60 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
                  aria-label="刷新实时统计"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </Tooltip>
              <button
                type="button"
                onClick={onClose}
                className="om-modal-close rounded-xl p-1.5 text-white/60 hover:bg-white/10 hover:text-white"
                aria-label="关闭"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {error ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <p className="text-sm text-rose-300">{error}</p>
              <button
                type="button"
                onClick={() => void loadStats()}
                className="rounded-xl bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/15"
              >
                重新加载
              </button>
            </div>
          ) : loading && !stats ? (
            <div className="py-16">
              <MusicLoading label="正在汇总房间与个人听歌数据…" compact className="bg-transparent" />
            </div>
          ) : (
            <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-[minmax(0,1fr)_336px]">
              {/* 左侧主卡片预览 */}
              <div className="flex flex-col items-center">
                <button
                  type="button"
                  onClick={() => setCleanPreview(true)}
                  className="group relative block w-full max-w-[390px] cursor-zoom-in overflow-hidden rounded-[18px] shadow-[0_20px_44px_-14px_rgba(0,0,0,0.7)] ring-1 ring-white/15 transition hover:ring-white/30"
                  aria-label="点击进入纯图截图模式"
                >
                  <canvas
                    ref={mainCanvasRef}
                    width={CARD_WIDTH}
                    height={CARD_HEIGHT}
                    className="block h-auto w-full"
                  />
                </button>
              </div>

              {/* 右侧控制区 */}
              <div className="flex flex-col gap-3.5">
                {/* 房间 / 我的 切换 */}
                <div className="grid grid-cols-2 rounded-xl bg-white/[0.06] p-1 ring-1 ring-white/10" role="tablist" aria-label="统计对象">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!personal}
                    onClick={() => setPersonal(false)}
                    className={`rounded-lg py-2 text-xs font-semibold transition ${
                      !personal ? 'text-[#1c1315] shadow-sm' : 'text-white/70 hover:text-white'
                    }`}
                    style={!personal ? { background: activeTheme.accent } : undefined}
                  >
                    房间听歌卡
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={personal}
                    onClick={() => setPersonal(true)}
                    className={`rounded-lg py-2 text-xs font-semibold transition ${
                      personal ? 'text-[#1c1315] shadow-sm' : 'text-white/70 hover:text-white'
                    }`}
                    style={personal ? { background: activeTheme.accent } : undefined}
                  >
                    我的听歌卡
                  </button>
                </div>

                {/* 5 个统计时段 */}
                <div className="grid grid-cols-5 rounded-xl bg-white/[0.06] p-1 ring-1 ring-white/10" role="tablist" aria-label="统计时段">
                  {(stats?.periods || []).map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      role="tab"
                      aria-selected={periodIndex === idx}
                      onClick={() => setPeriodIndex(idx)}
                      className={`whitespace-nowrap rounded-lg py-1.5 text-[12px] font-medium transition ${
                        periodIndex === idx
                          ? 'bg-white/18 text-white shadow-sm'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                {/* 5 款卡片主题缩略图 */}
                <div>
                  <p className="mb-2 text-xs text-white/60">选择卡片样式</p>
                  <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="卡片主题">
                    {LISTENING_CARD_THEMES.map((t, idx) => {
                      const active = themeId === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setThemeId(t.id)}
                          className="flex min-w-0 flex-col items-center gap-1.5 text-[11px] transition"
                          style={{ color: active ? t.accent : 'rgba(255,255,255,0.68)' }}
                        >
                          <canvas
                            ref={(el) => {
                              thumbCanvasRefs.current[idx] = el;
                            }}
                            width={216}
                            height={288}
                            aria-hidden="true"
                            className={`h-auto w-full rounded-lg transition ${
                              active ? 'ring-2 ring-current ring-offset-2 ring-offset-[#15161f]' : 'ring-1 ring-white/15 opacity-85 hover:opacity-100'
                            }`}
                          />
                          <span className="truncate">{t.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 操作按钮 */}
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setCleanPreview(true)}
                    className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-white/10 px-2 text-xs font-medium text-white ring-1 ring-white/10 transition hover:bg-white/15"
                  >
                    <Maximize2 className="h-3.5 w-3.5 shrink-0" />
                    纯图截图
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving}
                    className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-white/10 px-2 text-xs font-medium text-white ring-1 ring-white/10 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" />
                    {saving ? '保存中…' : '保存图片'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleShare()}
                    className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold text-[#231416] shadow-md transition hover:brightness-110"
                    style={{ background: `linear-gradient(135deg, ${activeTheme.accent}, ${activeTheme.tint})` }}
                  >
                    <Share2 className="h-3.5 w-3.5 shrink-0" />
                    一键分享
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyInvite()}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 text-xs text-white/80 transition hover:bg-white/10 hover:text-white"
                >
                  {copiedText ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedText ? '已复制房间邀请文案' : '顺手复制房间邀请文案'}
                </button>

                <div className="flex items-start justify-between gap-2 pt-0.5 text-[11px] text-white/55">
                  <span className="leading-5">{statusTip}</span>
                  <button
                    type="button"
                    onClick={() => setRulesOpen(true)}
                    className="inline-flex shrink-0 items-center gap-1 font-medium transition hover:brightness-125"
                    style={{ color: activeTheme.accent }}
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    统计说明
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* 统计说明弹窗 */}
      {rulesOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4" onClick={() => setRulesOpen(false)}>
          <div className="absolute inset-0 bg-black/65" />
          <div
            className="relative z-10 max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#1b1c24] p-5 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold">听歌数据怎么算</h3>
              <button
                type="button"
                onClick={() => setRulesOpen(false)}
                className="rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white"
                aria-label="关闭说明"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs leading-6 text-white/75">
              <p>
                <strong className="block font-semibold" style={{ color: activeTheme.accent }}>房间播放时长</strong>
                至少一人实际播放房间音乐才计时，十个人同时听十分钟，房间记十分钟。
              </p>
              <p>
                <strong className="block font-semibold" style={{ color: activeTheme.accent }}>我的听歌时长</strong>
                只算我在当前房间实际播放的时间，后台正常播放也计入；暂停、缓冲、拖动跳过和单独试听均不计入，同一账号多台设备同时收听只记一份。
              </p>
              <p>
                <strong className="block font-semibold" style={{ color: activeTheme.accent }}>播放和听歌次数</strong>
                同一轮歌曲实际播放满 30 秒计一次，短于 30 秒的歌完整听完也计一次；暂停、重连和拖动不重复计次，重新点播一轮另计。
              </p>
              <p>
                <strong className="block font-semibold" style={{ color: activeTheme.accent }}>听众、歌曲与统计周期</strong>
                听众按实际播放的用户去重，峰值取同时在听人数，歌曲按曲目去重，听歌天数按有实际播放的北京时间日期统计。今日从北京时间 00:00 统计到当前时刻；近 7 天与近 30 天取截至昨天的完整日期；累计从启用统计起算并包含今日实时数据；个人卡仅展示你自己的数据。
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 桌面或不支持系统文件分享时的原图展示 */}
      {fullImageUrl && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4" onClick={() => setFullImageUrl('')}>
          <div className="absolute inset-0 bg-black/75" />
          <div
            className="relative z-10 flex max-h-[92dvh] w-full max-w-md flex-col rounded-2xl border border-white/15 bg-[#1b1c24] p-4 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">听歌卡原图（1080 × 1440）</h3>
              <button
                type="button"
                onClick={() => setFullImageUrl('')}
                className="rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white"
                aria-label="关闭原图"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-3 text-xs text-white/65">
              {inNativeApp
                ? '点击下方按钮直接保存到系统相册，或复制邀请文案分享给好友'
                : '长按或右键图片保存/复制，即可发帖拉新或分享给好友'}
            </p>
            <div className="min-h-0 flex-1 overflow-y-auto rounded-xl">
              <img src={fullImageUrl} alt="听歌卡原图" className="block h-auto w-full rounded-xl" />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white/10 text-xs font-medium text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {saving ? '保存中…' : inNativeApp ? '保存到相册' : '下载 PNG'}
              </button>
              <button
                type="button"
                onClick={() => void handleCopyInvite()}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-netease-red text-xs font-medium text-white hover:bg-netease-red/90"
              >
                <Copy className="h-3.5 w-3.5" />
                复制邀请文案
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

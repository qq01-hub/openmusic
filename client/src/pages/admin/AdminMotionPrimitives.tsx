import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, animate, motion, useReducedMotion } from 'framer-motion';
import {
  ApiOutlined,
  ArrowRightOutlined,
  CloudUploadOutlined,
  HeartOutlined,
  NotificationOutlined,
  RobotOutlined,
  SearchOutlined,
  SoundOutlined,
  StopOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { Input, Modal, Tag, Typography } from 'antd';
import type { AdminRoom, AdminTabId } from './types';
import { ADMIN_TABS } from './constants';
import './AdminPremium.css';

export type BeaconTone = 'healthy' | 'warning' | 'danger' | 'idle' | 'info';

/** 带呼吸脉冲波纹的实时状态信标 */
export function StatusBeacon({
  tone = 'healthy',
  label,
  size = 'md',
}: {
  tone?: BeaconTone;
  label?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <span className={`admin-beacon admin-beacon--${tone} admin-beacon--${size}`}>
      <span className="admin-beacon__dot" aria-hidden="true">
        {tone !== 'idle' && <span className="admin-beacon__ring" />}
      </span>
      {label ? <span className="admin-beacon__label">{label}</span> : null}
    </span>
  );
}

/** 弹簧缓动滚动计数器，数据刷新时平滑过渡 */
export function AnimatedNumber({
  value,
  decimals = 0,
  suffix = '',
  prefix = '',
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  prefix?: string;
}) {
  const reduced = useReducedMotion();
  const safeValue = Number.isFinite(value) ? value : 0;
  const prevRef = useRef(safeValue);
  const [display, setDisplay] = useState(safeValue);

  useEffect(() => {
    const from = prevRef.current;
    prevRef.current = safeValue;
    if (reduced || from === safeValue) {
      setDisplay(safeValue);
      return;
    }
    const controls = animate(from, safeValue, {
      duration: 0.55,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => setDisplay(latest),
    });
    return () => controls.stop();
  }, [safeValue, reduced]);

  const formatted = decimals > 0
    ? display.toFixed(decimals)
    : Math.round(display).toLocaleString('zh-CN');

  return (
    <span className="admin-animated-num">
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

export type CardAccent = 'none' | 'blue' | 'emerald' | 'amber' | 'rose' | 'violet';

/** 带错峰入场与悬浮光感的旗舰卡片容器 */
export function MotionCard({
  children,
  className = '',
  accent = 'none',
  delay = 0,
  id,
}: {
  children: ReactNode;
  className?: string;
  accent?: CardAccent;
  delay?: number;
  id?: string;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.section
      id={id}
      className={`admin-motion-card admin-motion-card--${accent} ${className}`.trim()}
      initial={reduced ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.34, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.section>
  );
}

/** 丝滑 Tab 内容切换动画 */
export function AdminTabTransition({
  tabKey,
  className,
  children,
}: {
  tabKey: string;
  className?: string;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={tabKey}
        className={className}
        initial={reduced ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduced ? undefined : { opacity: 0, y: -6 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/** 高精度动效 SVG 环形健康仪表 */
export function HealthRing({
  percent,
  label,
  sublabel,
  valueText,
  tone = 'healthy',
  size = 104,
}: {
  percent: number | null;
  label: string;
  sublabel?: string;
  valueText: string;
  tone?: 'healthy' | 'warning' | 'danger' | 'info' | 'idle';
  size?: number;
}) {
  const reduced = useReducedMotion();
  const stroke = 9;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const offset = circumference * (1 - clamped / 100);

  return (
    <div className={`admin-health-ring admin-health-ring--${tone}`}>
      <div className="admin-health-ring__visual" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          <circle
            className="admin-health-ring__track"
            cx={size / 2}
            cy={size / 2}
            r={radius}
            strokeWidth={stroke}
          />
          <motion.circle
            className="admin-health-ring__fill"
            cx={size / 2}
            cy={size / 2}
            r={radius}
            strokeWidth={stroke}
            strokeDasharray={circumference}
            initial={reduced ? false : { strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: offset }}
            transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
        <div className="admin-health-ring__center">
          <strong>{valueText}</strong>
        </div>
      </div>
      <div className="admin-health-ring__meta">
        <span>{label}</span>
        {sublabel ? <small>{sublabel}</small> : null}
      </div>
    </div>
  );
}

interface CommandItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  badge?: string;
  icon: ReactNode;
  run: () => void;
}

/** 后台快捷命令与全局跳转面板（Ctrl+K / ⌘K） */
export function AdminCommandPalette({
  open,
  onClose,
  rooms,
  onSelectTab,
  onQuickJump,
  onJumpRoom,
  onRefresh,
}: {
  open: boolean;
  onClose: () => void;
  rooms: AdminRoom[];
  onSelectTab: (tab: AdminTabId) => void;
  onQuickJump?: (target: { tab: AdminTabId; subTab?: string }) => void;
  onJumpRoom: (roomId: string) => void;
  onRefresh: () => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setSelectedIndex(0);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();
    const jump = (tab: AdminTabId, subTab?: string) => {
      if (onQuickJump) onQuickJump({ tab, subTab });
      else onSelectTab(tab);
      onClose();
    };
    const list: CommandItem[] = [
      ...ADMIN_TABS.map((tab) => ({
        id: `tab:${tab.id}`,
        group: '页面导航',
        title: tab.label,
        subtitle: `切换到「${tab.label}」模块`,
        icon: tab.icon,
        run: () => jump(tab.id),
      })),
      {
        id: 'sub:bans',
        group: '快捷直达',
        title: '全站封禁管理',
        subtitle: '风控与封禁 → IP / 设备封禁记录',
        icon: <StopOutlined />,
        run: () => jump('security', 'bans'),
      },
      {
        id: 'sub:broadcast',
        group: '快捷直达',
        title: '发送房间广播',
        subtitle: '内容运营 → 全站或指定房间广播通知',
        icon: <NotificationOutlined />,
        run: () => jump('operations', 'broadcast'),
      },
      {
        id: 'sub:donations',
        group: '快捷直达',
        title: '捐赠名单维护',
        subtitle: '内容运营 → 录入与编辑捐赠署名记录',
        icon: <HeartOutlined />,
        run: () => jump('operations', 'donations'),
      },
      {
        id: 'sub:settings-ai',
        group: '快捷直达',
        title: 'AI 厂商与模型池配置',
        subtitle: '系统设置 → 聊天室 AI 模型与思考参数',
        icon: <RobotOutlined />,
        run: () => jump('settings', 'ai'),
      },
      {
        id: 'sub:settings-music',
        group: '快捷直达',
        title: 'Meting 与自定义音源配置',
        subtitle: '系统设置 → 音源平台与自定义接口',
        icon: <ApiOutlined />,
        run: () => jump('settings', 'music'),
      },
      {
        id: 'sub:settings-upgrade',
        group: '快捷直达',
        title: '系统在线升级',
        subtitle: '系统设置 → 版本检测与一键发布更新',
        icon: <CloudUploadOutlined />,
        run: () => jump('settings', 'upgrade'),
      },
      {
        id: 'action:refresh',
        group: '快捷操作',
        title: '立即刷新全站数据',
        subtitle: '重新拉取概览、房间、封禁与错误上报',
        icon: <SyncOutlined />,
        run: () => {
          onRefresh();
          onClose();
        },
      },
      ...rooms.slice(0, 12).map((room) => ({
        id: `room:${room.id}`,
        group: '活跃房间',
        title: room.name || room.id,
        subtitle: `房间号 ${room.id} · ${room.userCount} 人在线 · ${room.queueLength} 首待播`,
        badge: room.isPlaying ? '播放中' : undefined,
        icon: <SoundOutlined />,
        run: () => {
          onJumpRoom(room.id);
          onClose();
        },
      })),
    ];

    if (!q) return list.slice(0, 14);
    return list.filter((item) => (
      item.title.toLowerCase().includes(q)
      || (item.subtitle || '').toLowerCase().includes(q)
      || item.group.toLowerCase().includes(q)
    )).slice(0, 16);
  }, [query, rooms, onSelectTab, onQuickJump, onJumpRoom, onRefresh, onClose]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[selectedIndex]) {
      e.preventDefault();
      items[selectedIndex].run();
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      closable={false}
      width={560}
      className="admin-cmd-modal"
      styles={{ body: { padding: 0 } }}
      destroyOnHidden
    >
      <div className="admin-cmd">
        <div className="admin-cmd__search">
          <SearchOutlined className="admin-cmd__search-icon" />
          <Input
            variant="borderless"
            autoFocus
            placeholder="搜索功能页面、房间名或房间号…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <kbd className="admin-kbd">ESC</kbd>
        </div>
        <div className="admin-cmd__list" role="listbox" aria-label="快捷跳转列表">
          {items.length === 0 ? (
            <div className="admin-cmd__empty">
              <Typography.Text type="secondary">未找到匹配的功能或房间</Typography.Text>
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === selectedIndex}
                className={`admin-cmd__item ${idx === selectedIndex ? 'is-selected' : ''}`}
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={item.run}
              >
                <span className="admin-cmd__item-icon">{item.icon}</span>
                <span className="admin-cmd__item-body">
                  <strong>{item.title}</strong>
                  {item.subtitle ? <small>{item.subtitle}</small> : null}
                </span>
                <span className="admin-cmd__item-meta">
                  {item.badge ? <Tag color="success" style={{ margin: 0 }}>{item.badge}</Tag> : null}
                  <span className="admin-cmd__item-group">{item.group}</span>
                  <ArrowRightOutlined className="admin-cmd__item-arrow" />
                </span>
              </button>
            ))
          )}
        </div>
        <div className="admin-cmd__footer">
          <span><kbd className="admin-kbd">↑</kbd><kbd className="admin-kbd">↓</kbd> 选择</span>
          <span><kbd className="admin-kbd">Enter</kbd> 直达</span>
          <span><kbd className="admin-kbd">Ctrl</kbd>+<kbd className="admin-kbd">K</kbd> 随时唤起</span>
        </div>
      </div>
    </Modal>
  );
}

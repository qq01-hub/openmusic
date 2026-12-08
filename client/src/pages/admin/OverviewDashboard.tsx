import { useMemo } from 'react';
import {
  ApiOutlined,
  ArrowRightOutlined,
  BugOutlined,
  ClockCircleOutlined,
  CloudServerOutlined,
  DatabaseOutlined,
  PlayCircleOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  SoundOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Alert, Badge, Button, Card, Space, Table, Tag, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { EChartsCoreOption } from 'echarts/core';
import type { AdminOverview, AdminRoom, MetingUpstreamRecentError, MetingUpstreamStatus } from './types';
import AdminChart from './AdminChart';
import AdminLoading from './AdminLoading';
import { AnimatedNumber, HealthRing, MotionCard, StatusBeacon } from './AdminMotionPrimitives';
import { formatUptime } from './utils';
import './OverviewDashboard.css';

type Props = {
  overview: AdminOverview | null;
  rooms: AdminRoom[];
  openReportCount: number;
  pendingPermanentCount: number;
  upstreamBusyUrl: string | null;
  onResetCooldown: (url: string) => void;
  onToggleDisabled: (up: MetingUpstreamStatus) => void;
  onGoReports: () => void;
  onGoRooms: () => void;
  onGoRisk?: () => void;
  onGoMusic?: () => void;
  onGoHealth?: () => void;
  onGoSettings?: () => void;
};

const number = (value: number) => value.toLocaleString('zh-CN');

const axis = {
  type: 'value' as const,
  minInterval: 1,
  axisLabel: { color: '#64748b', fontSize: 11 },
  splitLine: { lineStyle: { color: '#eef2f6', type: 'dashed' as const } },
};

const blueBarGradient = {
  type: 'linear',
  x: 0,
  y: 0,
  x2: 1,
  y2: 0,
  colorStops: [{ offset: 0, color: '#60a5fa' }, { offset: 1, color: '#2563eb' }],
};

const violetBarGradient = {
  type: 'linear',
  x: 0,
  y: 0,
  x2: 1,
  y2: 0,
  colorStops: [{ offset: 0, color: '#a78bfa' }, { offset: 1, color: '#6366f1' }],
};

function horizontalBars(
  names: string[],
  values: number[],
  seriesName: string,
  gradient: Record<string, unknown>,
): EChartsCoreOption {
  return {
    grid: { left: 108, right: 44, top: 10, bottom: 24 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: { ...axis, splitNumber: 3 },
    yAxis: {
      type: 'category',
      inverse: true,
      data: names,
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { color: '#334155', width: 92, overflow: 'truncate', fontSize: 12, fontWeight: 500 },
    },
    series: [{
      type: 'bar',
      name: seriesName,
      data: values,
      barMaxWidth: 16,
      showBackground: true,
      backgroundStyle: { color: '#f1f5f9', borderRadius: 8 },
      itemStyle: { color: gradient, borderRadius: 8 },
      label: { show: true, position: 'right', color: '#1e293b', fontSize: 12, fontWeight: 600 },
    }],
  };
}

export default function OverviewDashboard({
  overview,
  rooms,
  openReportCount,
  pendingPermanentCount,
  upstreamBusyUrl,
  onResetCooldown,
  onToggleDisabled,
  onGoReports,
  onGoRooms,
  onGoRisk,
  onGoMusic,
  onGoHealth,
  onGoSettings,
}: Props) {
  const topRooms = useMemo(() => [...rooms]
    .filter((room) => room.userCount > 0)
    .sort((a, b) => b.userCount - a.userCount || a.id.localeCompare(b.id))
    .slice(0, 5), [rooms]);

  const upstreams = overview?.metingUpstreams || [];

  const topQueues = useMemo(() => [...rooms]
    .filter((room) => room.queueLength > 0)
    .sort((a, b) => b.queueLength - a.queueLength || a.id.localeCompare(b.id))
    .slice(0, 5), [rooms]);

  const roomStates = useMemo(() => [
    { name: '正在播放', value: rooms.filter((r) => r.isPlaying).length, color: '#10b981' },
    { name: '已选曲暂停', value: rooms.filter((r) => !r.isPlaying && r.currentSong).length, color: '#f59e0b' },
    { name: '尚未选曲', value: rooms.filter((r) => !r.isPlaying && !r.currentSong).length, color: '#cbd5e1' },
  ], [rooms]);

  const roomOption = useMemo(() => horizontalBars(
    topRooms.map((r) => r.name),
    topRooms.map((r) => r.userCount),
    '在线人数',
    blueBarGradient,
  ), [topRooms]);

  const queueOption = useMemo(() => horizontalBars(
    topQueues.map((r) => r.name),
    topQueues.map((r) => r.queueLength),
    '待播歌曲',
    violetBarGradient,
  ), [topQueues]);

  const stateDonutOption = useMemo<EChartsCoreOption>(() => ({
    tooltip: { trigger: 'item', formatter: '{b}: {c} 间 ({d}%)' },
    legend: {
      orient: 'vertical',
      right: 12,
      top: 'middle',
      itemWidth: 10,
      itemHeight: 10,
      itemGap: 14,
      textStyle: { color: '#475569', fontSize: 12 },
    },
    series: [{
      name: '房间状态',
      type: 'pie',
      radius: ['54%', '78%'],
      center: ['33%', '50%'],
      avoidLabelOverlap: true,
      padAngle: 3,
      itemStyle: { borderRadius: 6, borderColor: '#ffffff', borderWidth: 2 },
      label: {
        show: true,
        position: 'center',
        formatter: `{total|${rooms.length}}\n{sub|总房间}`,
        rich: {
          total: { fontSize: 24, fontWeight: 700, color: '#0f172a', lineHeight: 28 },
          sub: { fontSize: 11, color: '#64748b', lineHeight: 16 },
        },
      },
      labelLine: { show: false },
      data: roomStates.map((item) => ({
        name: item.name,
        value: item.value,
        itemStyle: { color: item.color },
      })),
    }],
  }), [roomStates, rooms.length]);

  const upstreamOption = useMemo<EChartsCoreOption>(() => ({
    grid: { left: 68, right: 18, top: 10, bottom: 24 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: { ...axis, splitNumber: 3 },
    yAxis: {
      type: 'category',
      inverse: true,
      data: upstreams.map((_, i) => `上游 ${i + 1}`),
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { color: '#334155', fontSize: 12, fontWeight: 500 },
    },
    series: [
      {
        name: '成功',
        color: { type: 'linear', x: 0, y: 0, x2: 1, y2: 0, colorStops: [{ offset: 0, color: '#34d399' }, { offset: 1, color: '#10b981' }] },
        values: upstreams.map((u) => u.okCount),
      },
      {
        name: '硬失败',
        color: { type: 'linear', x: 0, y: 0, x2: 1, y2: 0, colorStops: [{ offset: 0, color: '#fb7185' }, { offset: 1, color: '#ef4444' }] },
        values: upstreams.map((u) => u.failCount),
      },
      {
        name: '软失败',
        color: { type: 'linear', x: 0, y: 0, x2: 1, y2: 0, colorStops: [{ offset: 0, color: '#fcd34d' }, { offset: 1, color: '#f59e0b' }] },
        values: upstreams.map((u) => u.softFailCount || 0),
      },
    ].map((s) => ({
      name: s.name,
      type: 'bar',
      stack: 'requests',
      barMaxWidth: 16,
      data: s.values,
      itemStyle: { color: s.color, borderRadius: 6, borderColor: '#ffffff', borderWidth: 1.5 },
    })),
  }), [upstreams]);

  if (!overview) return <Card><AdminLoading tip="加载全站运行态势…" minHeight={260} /></Card>;

  const healthyCount = upstreams.filter((u) => u.healthy && !u.disabled).length;
  const unhealthyCount = upstreams.filter((u) => !u.healthy && !u.disabled).length;
  const disabledCount = upstreams.filter((u) => u.disabled).length;
  const totalOk = upstreams.reduce((sum, u) => sum + (u.okCount || 0), 0);
  const totalHardFail = upstreams.reduce((sum, u) => sum + (u.failCount || 0), 0);
  const totalSoftFail = upstreams.reduce((sum, u) => sum + (u.softFailCount || 0), 0);
  const hardTotal = totalOk + totalHardFail;
  const successRateNum = hardTotal ? (totalOk / hardTotal) * 100 : null;
  const successRate = successRateNum !== null ? `${successRateNum.toFixed(1)}%` : '—';

  const emptyRooms = rooms.filter((r) => r.userCount === 0).length;
  const activeRooms = rooms.length - emptyRooms;
  const queueTotal = rooms.reduce((sum, r) => sum + r.queueLength, 0);
  const playRatio = overview.roomCount ? Math.round((overview.playingRooms / overview.roomCount) * 100) : 0;

  const ai = overview.aiStatus;
  const aiCoolingCount = ai?.coolingPools || 0;
  const redisInfo = overview.redisInfo;
  const redisHighMem = Boolean(redisInfo?.usagePercent !== null && redisInfo?.usagePercent !== undefined && redisInfo.usagePercent >= 80);
  const riskSummary = overview.riskSummary;
  const riskAttentionCount = (riskSummary?.watchCount || 0) + (riskSummary?.blockedCount || 0);

  const criticalAlerts = (!overview.redisEnabled ? 1 : 0) + unhealthyCount + aiCoolingCount + (redisHighMem ? 1 : 0);
  const attentionCount = openReportCount + pendingPermanentCount + unhealthyCount + aiCoolingCount;
  const heroTone = criticalAlerts > 0 ? 'danger' : attentionCount > 0 ? 'warning' : 'healthy';

  const upstreamColumns: ColumnsType<MetingUpstreamStatus> = [
    {
      title: '状态',
      width: 110,
      render: (_, up) => (
        <StatusBeacon
          size="sm"
          tone={up.disabled ? 'idle' : up.healthy ? 'healthy' : 'danger'}
          label={up.disabled ? '已禁用' : up.healthy ? '健康可用' : '冷却中'}
        />
      ),
    },
    {
      title: '上游地址',
      dataIndex: 'url',
      ellipsis: true,
      render: (url: string, _, index) => (
        <Space size={8} wrap>
          <Tag color="blue" style={{ margin: 0 }}>上游 {index + 1}</Tag>
          <Typography.Text code style={{ fontSize: 12 }}>{url}</Typography.Text>
        </Space>
      ),
    },
    {
      title: '成功 / 失败',
      width: 165,
      align: 'right',
      render: (_, up) => (
        <Typography.Text style={{ fontSize: 13 }}>
          <span style={{ color: '#059669', fontWeight: 600 }}>{number(up.okCount)}</span>
          <Typography.Text type="secondary"> / </Typography.Text>
          <span style={{ color: up.failCount ? '#dc2626' : '#64748b', fontWeight: up.failCount ? 600 : 400 }}>
            {number(up.failCount)}
          </span>
          {up.softFailCount ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {' '}(+{up.softFailCount} 软)
            </Typography.Text>
          ) : null}
        </Typography.Text>
      ),
    },
    {
      title: '冷却',
      width: 94,
      render: (_, up) => (
        !up.disabled && !up.healthy && up.cooldownRemainingSec > 0
          ? <Tag color="error" style={{ margin: 0 }}>{up.cooldownRemainingSec}s</Tag>
          : <Typography.Text type="secondary">—</Typography.Text>
      ),
    },
    {
      title: '操作',
      width: 210,
      fixed: 'right' as const,
      render: (_, up) => (
        <Space size="small">
          <Button
            size="small"
            disabled={upstreamBusyUrl === up.url || up.disabled || up.cooldownRemainingSec <= 0}
            loading={upstreamBusyUrl === up.url}
            onClick={() => onResetCooldown(up.url)}
          >
            重置冷却
          </Button>
          <Button
            size="small"
            type={up.disabled ? 'primary' : 'default'}
            danger={!up.disabled}
            disabled={upstreamBusyUrl === up.url}
            loading={upstreamBusyUrl === up.url}
            onClick={() => onToggleDisabled(up)}
          >
            {up.disabled ? '启用' : '临时禁用'}
          </Button>
        </Space>
      ),
    },
  ];

  const kpiCards = [
    {
      label: '活跃房间',
      icon: <SoundOutlined />,
      accent: 'blue' as const,
      iconTone: 'blue',
      value: overview.roomCount,
      hint: `${activeRooms} 间有人 · ${emptyRooms} 间空闲`,
      progress: overview.roomCount ? Math.round((activeRooms / overview.roomCount) * 100) : 0,
    },
    {
      label: '在线成员',
      icon: <TeamOutlined />,
      accent: 'violet' as const,
      iconTone: 'violet',
      value: overview.onlineUsers,
      hint: activeRooms ? `人均 ${(overview.onlineUsers / activeRooms).toFixed(1)} 人 / 活跃房` : '当前暂无在线听众',
      progress: Math.min(100, overview.onlineUsers * 4),
    },
    {
      label: '正在播放',
      icon: <PlayCircleOutlined />,
      accent: 'emerald' as const,
      iconTone: 'emerald',
      value: overview.playingRooms,
      hint: overview.roomCount ? `占全部房间 ${playRatio}% · 待播 ${number(queueTotal)} 首` : '暂无房间',
      progress: playRatio,
    },
    {
      label: '实时长连接',
      icon: <ApiOutlined />,
      accent: 'amber' as const,
      iconTone: 'amber',
      value: overview.connectedSockets,
      hint: `进程 RSS ${number(overview.memoryRssMb)} MB · 写队列 ${overview.redisWriteQueue?.pendingRooms || 0}`,
      progress: Math.min(100, overview.connectedSockets * 2),
    },
  ];

  return (
    <div className="admin-overview">
      {/* 1. 旗舰指挥态势横幅 */}
      <MotionCard className={`overview-hero overview-hero--${heroTone}`} delay={0}>
        <div className="overview-hero__glow" aria-hidden="true" />
        <div className="overview-hero__main">
          <div className="overview-hero__status-row">
            <StatusBeacon
              tone={heroTone}
              label={
                criticalAlerts > 0
                  ? `${criticalAlerts} 项系统异常需立即关注`
                  : attentionCount > 0
                    ? `${attentionCount} 项运营待办待处理`
                    : '全站核心服务健康运行'
              }
            />
            {overview.deployTag ? (
              <span className="overview-hero__chip">{overview.deployTag}</span>
            ) : null}
            <span className="overview-hero__chip">
              <ClockCircleOutlined /> 运行 {formatUptime(overview.uptimeSec)}
            </span>
          </div>
          <h1>OpenMusic 实时运维指挥台</h1>
          <p>
            {attentionCount > 0
              ? `当前有 ${openReportCount} 条待处理上报、${pendingPermanentCount} 条待审常驻申请、${unhealthyCount} 个冷却中音源、${aiCoolingCount} 个退避中 AI 模型池。`
              : 'Redis 持久化、Meting 音源与房间 AI 均处于健康态，页面可见时每 10 秒自动同步实时快照。'}
          </p>
        </div>
        <div className="overview-hero__actions">
          <Button type="primary" size="middle" onClick={onGoRooms} icon={<SoundOutlined />}>
            管理房间
          </Button>
          {openReportCount > 0 ? (
            <Button danger size="middle" onClick={onGoReports} icon={<BugOutlined />}>
              处理上报 ({openReportCount})
            </Button>
          ) : null}
          {onGoSettings ? (
            <Button size="middle" className="overview-hero__ghost-btn" onClick={onGoSettings} icon={<SettingOutlined />}>
              系统设置
            </Button>
          ) : null}
        </div>
      </MotionCard>

      {!overview.redisEnabled && (
        <Alert
          type="error"
          showIcon
          banner
          style={{ borderRadius: 12 }}
          title="存储依赖未就绪：Redis 未连接，房间状态、收藏与审计均无法持久化，请立即排查！"
        />
      )}

      {/* 2. 四张旗舰 KPI 动效卡 */}
      <div className="overview-metrics">
        {kpiCards.map((m, idx) => (
          <MotionCard
            key={m.label}
            accent={m.accent}
            delay={0.04 * (idx + 1)}
            className="overview-metric"
          >
            <div className="overview-metric-label">
              <span>{m.label}</span>
              <span className={`overview-metric-icon overview-metric-icon--${m.iconTone}`}>
                {m.icon}
              </span>
            </div>
            <strong className="overview-metric-value">
              <AnimatedNumber value={m.value} />
            </strong>
            <div className="overview-metric-bar" aria-hidden="true">
              <span
                className={`overview-metric-bar__fill overview-metric-bar__fill--${m.iconTone}`}
                style={{ width: `${Math.max(4, Math.min(100, m.progress))}%` }}
              />
            </div>
            <small>{m.hint}</small>
          </MotionCard>
        ))}
      </div>

      {/* 3. 六格智能巡检与待办高亮条 */}
      <div className="overview-signals" aria-label="核心告警与运营待办">
        <button
          type="button"
          className={`overview-signal ${openReportCount > 0 ? 'is-warn' : ''}`}
          onClick={onGoReports}
        >
          <span className="overview-signal__top">
            <span className="overview-signal__name"><BugOutlined /> 待处理上报</span>
            <StatusBeacon size="sm" tone={openReportCount > 0 ? 'warning' : 'healthy'} />
          </span>
          <strong><AnimatedNumber value={openReportCount} /></strong>
          <small>{openReportCount > 0 ? '点击进入排查反馈' : '全部上报已清零'}</small>
        </button>

        <button
          type="button"
          className={`overview-signal ${pendingPermanentCount > 0 ? 'is-warn' : ''}`}
          onClick={onGoRooms}
        >
          <span className="overview-signal__top">
            <span className="overview-signal__name"><ThunderboltOutlined /> 待审常驻申请</span>
            <StatusBeacon size="sm" tone={pendingPermanentCount > 0 ? 'warning' : 'healthy'} />
          </span>
          <strong><AnimatedNumber value={pendingPermanentCount} /></strong>
          <small>{pendingPermanentCount > 0 ? '存在房主待审批请求' : '暂无积压申请'}</small>
        </button>

        <a
          href="#overview-upstreams"
          className={`overview-signal ${unhealthyCount > 0 ? 'is-danger' : ''}`}
        >
          <span className="overview-signal__top">
            <span className="overview-signal__name"><CloudServerOutlined /> 冷却中音源</span>
            <StatusBeacon size="sm" tone={unhealthyCount > 0 ? 'danger' : 'healthy'} />
          </span>
          <strong><AnimatedNumber value={unhealthyCount} /></strong>
          <small>{healthyCount}/{upstreams.length} 个上游健康</small>
        </a>

        <button
          type="button"
          className={`overview-signal ${aiCoolingCount > 0 ? 'is-danger' : !ai?.enabled ? 'is-muted' : ''}`}
          onClick={onGoSettings}
        >
          <span className="overview-signal__top">
            <span className="overview-signal__name"><RobotOutlined /> AI 模型池</span>
            <StatusBeacon
              size="sm"
              tone={!ai?.enabled ? 'idle' : aiCoolingCount > 0 ? 'danger' : 'healthy'}
            />
          </span>
          <strong>
            {ai ? `${ai.healthyPools}/${ai.enabledPools}` : '—'}
          </strong>
          <small>
            {!ai?.enabled
              ? '房间 AI 未开启'
              : aiCoolingCount > 0
                ? `${aiCoolingCount} 个池冷却退避中`
                : `活跃请求 ${ai.activeRequests}/${ai.concurrencyLimit}`}
          </small>
        </button>

        <button
          type="button"
          className={`overview-signal ${riskAttentionCount > 0 ? 'is-warn' : ''}`}
          onClick={onGoRisk}
        >
          <span className="overview-signal__top">
            <span className="overview-signal__name"><SafetyCertificateOutlined /> 风控关注/封禁</span>
            <StatusBeacon size="sm" tone={riskSummary?.blockedCount ? 'danger' : riskSummary?.watchCount ? 'warning' : 'healthy'} />
          </span>
          <strong><AnimatedNumber value={riskAttentionCount} /></strong>
          <small>
            {riskSummary
              ? `观察 ${riskSummary.watchCount} · 封禁 ${riskSummary.blockedCount} · 总计 ${number(riskSummary.totalAccounts)}`
              : '风控索引统计暂不可用'}
          </small>
        </button>

        <div className={`overview-signal ${!overview.redisEnabled || redisHighMem ? 'is-danger' : ''}`}>
          <span className="overview-signal__top">
            <span className="overview-signal__name"><DatabaseOutlined /> Redis 内存</span>
            <StatusBeacon size="sm" tone={!overview.redisEnabled || redisHighMem ? 'danger' : 'healthy'} />
          </span>
          <strong>
            {redisInfo?.usedMemoryMb ? `${redisInfo.usedMemoryMb} MB` : '—'}
          </strong>
          <small>
            {redisInfo?.maxMemoryMb
              ? `上限 ${redisInfo.maxMemoryMb} MB (${redisInfo.usagePercent ?? 0}%) · ${number(redisInfo.dbSize)} 键`
              : `${number(redisInfo?.dbSize || 0)} 键`}
          </small>
        </div>
      </div>

      {/* 4. 新增：AI 模型池实时态 + 基础设施健康环 */}
      <div className="overview-infra-grid">
        <MotionCard className="overview-panel" delay={0.14}>
          <div className="overview-panel-heading">
            <div>
              <h2>AI 模型池实时态</h2>
              <p>
                {ai?.enabled
                  ? `默认助手「${ai.botName}」 · 当前并发 ${ai.activeRequests}/${ai.concurrencyLimit} · 排队 ${ai.queuedRequests}`
                  : '房间 AI 功能当前已关闭，可在系统设置中开启'}
              </p>
            </div>
            {onGoSettings ? (
              <Button type="link" size="small" onClick={onGoSettings} icon={<ArrowRightOutlined />} iconPlacement="end">
                配置模型池
              </Button>
            ) : null}
          </div>
          <div className="overview-ai-list">
            {ai?.pools?.length ? (
              ai.pools.slice(0, 6).map((pool) => (
                <div
                  key={pool.id}
                  className={`overview-ai-item ${!pool.enabled ? 'is-disabled' : pool.cooldownRemainingSec > 0 ? 'is-cooling' : ''}`}
                >
                  <div className="overview-ai-item__head">
                    <StatusBeacon
                      size="sm"
                      tone={!pool.enabled ? 'idle' : pool.cooldownRemainingSec > 0 ? 'danger' : 'healthy'}
                    />
                    <strong>{pool.name}</strong>
                    <Tag color={pool.type === 'vision' ? 'purple' : 'blue'} style={{ margin: 0 }}>
                      {pool.type === 'vision' ? '视觉' : '文本'}
                    </Tag>
                    {pool.enableThinking ? (
                      <Tag color="geekblue" style={{ margin: 0 }}>
                        思考:{pool.thinkingEffort}
                      </Tag>
                    ) : null}
                    {pool.cooldownRemainingSec > 0 ? (
                      <Tag color="error" style={{ margin: 0 }}>
                        冷却 {pool.cooldownRemainingSec}s
                      </Tag>
                    ) : null}
                  </div>
                  <div className="overview-ai-item__sub">
                    <code>{pool.model}</code>
                    {pool.activeRequests > 0 ? <span>处理中 {pool.activeRequests}</span> : null}
                    {pool.lastError ? (
                      <Tooltip title={pool.lastError}>
                        <span className="overview-ai-item__err">
                          <WarningOutlined /> {pool.lastError}
                        </span>
                      </Tooltip>
                    ) : null}
                  </div>
                </div>
              ))
            ) : (
              <div className="overview-chart-empty" style={{ height: 120 }}>
                尚未配置 AI 模型池，可在「系统设置 → AI 模型」中添加
              </div>
            )}
          </div>
        </MotionCard>

        <MotionCard className="overview-panel" delay={0.18}>
          <div className="overview-panel-heading">
            <div>
              <h2>基础设施健康仪表</h2>
              <p>音源综合可用率与 Redis 内存水位实时监测</p>
            </div>
            <Tag color={overview.redisEnabled ? 'success' : 'error'} style={{ margin: 0 }}>
              {overview.redisEnabled ? 'Redis 已连接' : 'Redis 断开'}
            </Tag>
          </div>
          <div className="overview-rings">
            <HealthRing
              percent={successRateNum}
              valueText={successRate}
              label="音源请求成功率"
              sublabel={`成功 ${number(totalOk)} / 硬失败 ${number(totalHardFail)}`}
              tone={
                successRateNum === null
                  ? 'idle'
                  : successRateNum >= 95
                    ? 'healthy'
                    : successRateNum >= 80
                      ? 'warning'
                      : 'danger'
              }
            />
            <HealthRing
              percent={redisInfo?.usagePercent ?? null}
              valueText={redisInfo?.usagePercent !== null && redisInfo?.usagePercent !== undefined ? `${redisInfo.usagePercent}%` : `${redisInfo?.usedMemoryMb || 0}M`}
              label="Redis 内存水位"
              sublabel={redisInfo?.maxMemoryMb ? `${redisInfo.usedMemoryMb} / ${redisInfo.maxMemoryMb} MB` : `共 ${number(redisInfo?.dbSize || 0)} 键`}
              tone={
                !overview.redisEnabled
                  ? 'danger'
                  : (redisInfo?.usagePercent || 0) >= 85
                    ? 'danger'
                    : (redisInfo?.usagePercent || 0) >= 65
                      ? 'warning'
                      : 'info'
              }
            />
            <HealthRing
              percent={playRatio}
              valueText={`${playRatio}%`}
              label="房间播放活跃度"
              sublabel={`${overview.playingRooms} / ${overview.roomCount} 间播放中`}
              tone={playRatio > 0 ? 'healthy' : 'idle'}
            />
          </div>
          <div className="overview-chart-footer">
            <span>Redis 键总数 <b>{number(redisInfo?.dbSize || 0)}</b></span>
            <span>待刷写房间 <b>{overview.redisWriteQueue?.pendingRooms || 0}</b></span>
            <span>自定义音源 <b>{overview.customMusicApis?.configured ? `${overview.customMusicApis.routes.filter((r) => r.healthy).length}/${overview.customMusicApis.routes.length}` : '未启用'}</b></span>
          </div>
        </MotionCard>
      </div>

      {/* 5. 升级版动效图表矩阵 */}
      <div className="overview-charts">
        <MotionCard className="overview-panel" delay={0.2}>
          <div className="overview-panel-heading">
            <div>
              <h2>房间播放状态分布</h2>
              <p>实时快照 · 播放中、已选曲暂停与尚未选曲</p>
            </div>
            <span className="overview-unit">环形分布</span>
          </div>
          {rooms.length ? (
            <AdminChart
              option={stateDonutOption}
              label={roomStates.map((s) => `${s.name} ${s.value} 间`).join('；')}
            />
          ) : (
            <div className="overview-chart-empty">还没有房间，创建后显示播放状态分布</div>
          )}
          <div className="overview-chart-footer">
            <span>全站房间 <b>{number(rooms.length)}</b> 间</span>
            <span>正在播放 <b>{number(overview.playingRooms)}</b> 间</span>
          </div>
        </MotionCard>

        <MotionCard className="overview-panel" delay={0.24}>
          <div className="overview-panel-heading">
            <div>
              <h2>音源请求质量</h2>
              <p>当前进程累计 · 成功、硬失败与软失败对比</p>
            </div>
            <Tag color={successRateNum !== null && successRateNum < 90 ? 'warning' : 'success'} style={{ margin: 0 }}>
              成功率 {successRate}
            </Tag>
          </div>
          <div className="overview-chart-legend">
            <span><i className="legend-ok" />成功 {number(totalOk)}</span>
            <span><i className="legend-error" />硬失败 {number(totalHardFail)}</span>
            <span><i className="legend-soft" />软失败 {number(totalSoftFail)}</span>
          </div>
          {upstreams.length && (hardTotal + totalSoftFail) > 0 ? (
            <AdminChart
              height={170}
              option={upstreamOption}
              label={`音源请求成功 ${totalOk} 次，硬失败 ${totalHardFail} 次，软失败 ${totalSoftFail} 次`}
            />
          ) : (
            <div className="overview-chart-empty" style={{ height: 170 }}>
              {upstreams.length ? '尚无音源请求样本' : '尚未配置 Meting 音源上游'}
            </div>
          )}
          <div className="overview-chart-footer">
            <span>可用上游 <b>{healthyCount}/{upstreams.length}</b></span>
            <span>口径：成功 /（成功 + 硬失败）</span>
          </div>
        </MotionCard>
      </div>

      <div className="overview-charts">
        <MotionCard className="overview-panel" delay={0.28}>
          <div className="overview-panel-heading">
            <div>
              <h2>房间在线排行 Top 5</h2>
              <p>当前在线人数最多的活跃房间</p>
            </div>
            <span className="overview-unit">人</span>
          </div>
          {topRooms.length ? (
            <AdminChart
              option={roomOption}
              label={topRooms.map((r) => `${r.name}：${r.userCount} 人`).join('；')}
            />
          ) : (
            <div className="overview-chart-empty">当前没有在线成员，房间有人加入后显示分布</div>
          )}
          <div className="overview-chart-footer">
            <span>全站待播队列 <b>{number(queueTotal)}</b> 首</span>
            <span>有成员房间 <b>{number(activeRooms)}</b> 间</span>
          </div>
        </MotionCard>

        <MotionCard className="overview-panel" delay={0.32}>
          <div className="overview-panel-heading">
            <div>
              <h2>待播队列排行 Top 5</h2>
              <p>待播歌曲最多的房间 · 不含当前正在播放曲目</p>
            </div>
            <Button type="link" size="small" onClick={onGoRooms} icon={<ArrowRightOutlined />} iconPlacement="end">
              全部房间
            </Button>
          </div>
          {topQueues.length ? (
            <AdminChart
              option={queueOption}
              label={topQueues.map((r) => `${r.name}：${r.queueLength} 首待播`).join('；')}
            />
          ) : (
            <div className="overview-chart-empty">所有房间的待播队列均为空</div>
          )}
          <div className="overview-chart-footer">
            <span>有待播房间 <b>{number(rooms.filter((r) => r.queueLength > 0).length)}</b> 间</span>
            <span>队列总计 <b>{number(queueTotal)}</b> 首</span>
          </div>
        </MotionCard>
      </div>

      {/* 6. Meting 音源上游实时状态表 */}
      <MotionCard className="overview-panel overview-upstreams" id="overview-upstreams" delay={0.35}>
        <div className="overview-panel-heading">
          <div>
            <h2>Meting 音源上游监控</h2>
            <p>按实时请求反馈追踪健康状态，有失败记录的行可展开查看完整上下文</p>
          </div>
          <Space size={8} wrap>
            <Tag color="success" style={{ margin: 0 }}>{healthyCount} 可用</Tag>
            {unhealthyCount > 0 ? <Tag color="error" style={{ margin: 0 }}>{unhealthyCount} 冷却</Tag> : null}
            {disabledCount > 0 ? <Tag style={{ margin: 0 }}>{disabledCount} 禁用</Tag> : null}
            {onGoMusic ? (
              <Button type="link" size="small" onClick={onGoMusic} icon={<ArrowRightOutlined />} iconPlacement="end">
                音源与 AI 调度台
              </Button>
            ) : null}
            {onGoHealth ? (
              <Button type="link" size="small" onClick={onGoHealth} icon={<ArrowRightOutlined />} iconPlacement="end">
                运维诊断
              </Button>
            ) : null}
          </Space>
        </div>
        <Table
          rowKey="url"
          size="middle"
          columns={upstreamColumns}
          dataSource={upstreams}
          locale={{ emptyText: '尚未配置音源上游，可在系统设置中维护' }}
          pagination={upstreams.length > 10 ? { pageSize: 10, showSizeChanger: false } : false}
          scroll={{ x: 780 }}
          expandable={{
            expandedRowRender: (up) => {
              const errors: MetingUpstreamRecentError[] = up.recentErrors?.length
                ? up.recentErrors
                : (up.lastError
                  ? [{ at: up.lastErrorAt || 0, message: up.lastError, type: '', id: '', server: '' }]
                  : []);
              if (errors.length === 0) return null;
              return (
                <div className="overview-upstream-errors">
                  <div className="overview-upstream-errors__title">
                    最近失败记录（最多 {errors.length} 条）
                  </div>
                  {errors.map((err, index) => (
                    <div key={`${err.at}-${index}`} className="overview-upstream-errors__row">
                      {err.at ? <span className="overview-upstream-errors__time">{new Date(err.at).toLocaleString()}</span> : null}
                      {err.roomId || err.roomName
                        ? <span>房间 {err.roomName || err.roomId}{err.roomId && err.roomName ? ` (${err.roomId})` : ''}</span>
                        : null}
                      {err.userNickname || err.userId ? <span>用户 {err.userNickname || err.userId}</span> : null}
                      {err.server || err.type ? <code>{[err.server, err.type, err.id].filter(Boolean).join(' / ')}</code> : null}
                      <span className="overview-upstream-errors__msg">{err.message}</span>
                    </div>
                  ))}
                </div>
              );
            },
            rowExpandable: (up) => Boolean(up.lastError || up.recentErrors?.length),
          }}
        />
      </MotionCard>

      <div className="overview-runtime">
        <span><Badge status="processing" /> 服务持续运行 {formatUptime(overview.uptimeSec)}</span>
        <span>进程内存 {number(overview.memoryRssMb)} MB RSS</span>
        {overview.deployTag ? <span>当前版本 {overview.deployTag}</span> : null}
        <span>图表展示实时快照与进程累计统计</span>
      </div>
    </div>
  );
}

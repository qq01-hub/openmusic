import { useMemo } from 'react';
import {
  ApiOutlined,
  CheckCircleOutlined,
  EnvironmentOutlined,
  FireOutlined,
  HomeOutlined,
  IdcardOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Button, Space, Tag, Tooltip } from 'antd';
import type { EChartsCoreOption } from 'echarts/core';
import AdminChart from './AdminChart';
import { AnimatedNumber, MotionCard } from './AdminMotionPrimitives';
import { count, hasDailyActivity, riskColor, time, type AccountDetail, type Factor } from './riskControlShared';
import { formatRelativeTime } from './utils';

const OPERATIONS: Record<string, string> = {
  search: '音乐搜索',
  url: '播放地址',
  lrc: '歌词',
  pic: '封面',
  playlist: '歌单',
  search_playlist: '歌单搜索',
  fm: '推荐电台',
  source: '音源',
  media: '媒体代理',
  qr: '二维码',
  queue: '队列',
  api: '其他接口',
  socket: '实时操作',
  music: '其他音乐',
};

const OP_COLORS = ['#2563eb', '#7c3aed', '#0891b2', '#059669', '#d97706', '#ec4899', '#6366f1', '#64748b'];

function factorProgressPercent(factor: Factor): number {
  if (['musicWithoutContext', 'roomHopping', 'highErrorRate', 'musicOnlyBurst', 'toolClientBurst', 'urlHarvesting'].includes(factor.id)) {
    return factor.value ? 100 : 0;
  }
  const threshold = Number(factor.threshold || 0);
  const val = Number(factor.value || 0);
  if (threshold <= 0) return factor.points > 0 ? 100 : Math.min(100, val > 0 ? 35 : 0);
  return Math.max(0, Math.min(100, Math.round((val / threshold) * 100)));
}

export default function RiskProfileOverview({
  detail,
  onInspect,
  onOpenRoom,
  onOpenIp,
}: {
  detail: AccountDetail;
  onInspect: (tab: string, operation?: string) => void;
  onOpenRoom: (id: string) => void;
  onOpenIp: (ip: string) => void;
}) {
  const daily = detail.daily || {};
  const factors = useMemo(
    () => [...(detail.factors || [])].filter((row) => row.points > 0).sort((a, b) => b.points - a.points),
    [detail.factors],
  );
  const ip = detail.lastRequestIp || detail.lastLoginIp;

  const totalReq = Number(daily.requests || 0);
  const musicReq = Number(daily.music || 0);
  const socketReq = Number(daily.socketRequests || 0);
  const aiReq = Number(daily.aiRequests || 0);
  const deniedReq = Number(daily.denied || 0);
  const errorReq = Number(daily.errors || 0);
  const urlOk = Number(daily.response_url_ok || 0);
  const urlPeak = Number(daily.urlIpMinutePeak || 0);
  const urlMinuteLimit = Number(detail.policy?.urlMinuteLimit || 30);
  const peakPercent = Math.min(100, Math.round((urlPeak / Math.max(1, urlMinuteLimit)) * 100));

  const reqSum = Math.max(1, musicReq + socketReq + aiReq);
  const musicPct = Math.round((musicReq / reqSum) * 100);
  const socketPct = Math.round((socketReq / reqSum) * 100);
  const aiPct = Math.max(0, 100 - musicPct - socketPct);

  const activeDays = useMemo(
    () => [...(detail.days || [])].filter(hasDailyActivity).sort((a, b) => a.date.localeCompare(b.date)),
    [detail.days],
  );

  const trendOption = useMemo<EChartsCoreOption>(() => {
    const labels = activeDays.map((d) => d.date.slice(5));
    const reqSeries = activeDays.map((d) => Number(d.requests || 0));
    const musicSeries = activeDays.map((d) => Number(d.music || 0));
    const anomalySeries = activeDays.map((d) => Number(d.denied || 0) + Number(d.errors || 0));
    return {
      grid: { left: 42, right: 16, top: 34, bottom: 26 },
      tooltip: { trigger: 'axis' },
      legend: {
        top: 0,
        right: 0,
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { color: '#64748b', fontSize: 12 },
      },
      xAxis: {
        type: 'category',
        data: labels,
        boundaryGap: false,
        axisLine: { lineStyle: { color: '#e2e8f0' } },
        axisTick: { show: false },
        axisLabel: { color: '#64748b', fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        axisLabel: { color: '#64748b', fontSize: 11 },
        splitLine: { lineStyle: { color: '#f1f5f9', type: 'dashed' } },
      },
      series: [
        {
          name: '总请求',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          data: reqSeries,
          lineStyle: { width: 2.5, color: '#2563eb' },
          itemStyle: { color: '#2563eb' },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(37, 99, 235, 0.24)' },
                { offset: 1, color: 'rgba(37, 99, 235, 0.01)' },
              ],
            },
          },
        },
        {
          name: '音乐请求',
          type: 'line',
          smooth: true,
          symbolSize: 5,
          data: musicSeries,
          lineStyle: { width: 2, color: '#7c3aed' },
          itemStyle: { color: '#7c3aed' },
        },
        {
          name: '拒绝/错误',
          type: 'bar',
          barMaxWidth: 12,
          data: anomalySeries,
          itemStyle: { color: 'rgba(239, 68, 68, 0.72)', borderRadius: [4, 4, 0, 0] },
        },
      ],
    };
  }, [activeDays]);

  const operations = useMemo(() => {
    const entries = Object.entries(daily)
      .filter(([key, val]) => key.startsWith('operation_') && Number(val) > 0)
      .map(([key, val]) => ({
        op: key.slice(10),
        label: OPERATIONS[key.slice(10)] || key.slice(10),
        value: Number(val || 0),
      }))
      .sort((a, b) => b.value - a.value);
    const total = entries.reduce((sum, item) => sum + item.value, 0);
    return { items: entries.slice(0, 7), total };
  }, [daily]);

  return (
    <div className="risk-dossier-overview">
      {/* 1. 4 张动效情报 KPI 卡 */}
      <div className="rd-kpi-grid">
        <MotionCard className="rd-kpi-card" delay={0}>
          <div className="rd-kpi-card__head">
            <span>今日总请求</span>
            <span className="rd-kpi-icon is-blue"><ApiOutlined /></span>
          </div>
          <div className="rd-kpi-card__val"><AnimatedNumber value={totalReq} /></div>
          <div className="rd-mini-stack-bar" aria-hidden="true">
            <span style={{ width: `${totalReq ? musicPct : 0}%`, background: '#7c3aed' }} />
            <span style={{ width: `${totalReq ? socketPct : 0}%`, background: '#2563eb' }} />
            <span style={{ width: `${totalReq ? aiPct : 0}%`, background: '#06b6d4' }} />
          </div>
          <div className="rd-kpi-card__foot">
            音乐 {count(musicReq)} · 实时 {count(socketReq)} · AI {count(aiReq)}
          </div>
        </MotionCard>

        <MotionCard className="rd-kpi-card" delay={0.04}>
          <div className="rd-kpi-card__head">
            <span>成功取链 / 60s 峰值</span>
            <span className={`rd-kpi-icon ${peakPercent >= 80 ? 'is-danger' : 'is-violet'}`}><FireOutlined /></span>
          </div>
          <div className="rd-kpi-card__val">
            <AnimatedNumber value={urlOk} />
            <small>/ 峰值 {count(urlPeak)}</small>
          </div>
          <div className="rd-progress-track">
            <span
              style={{
                width: `${peakPercent}%`,
                background: peakPercent >= 80 ? '#ef4444' : peakPercent >= 50 ? '#f59e0b' : '#7c3aed',
              }}
            />
          </div>
          <div className="rd-kpi-card__foot">
            单分钟取链限额 {count(urlMinuteLimit)}（峰值占 {peakPercent}%）
          </div>
        </MotionCard>

        <MotionCard className="rd-kpi-card" delay={0.08}>
          <div className="rd-kpi-card__head">
            <span>入房与网络跨度</span>
            <span className="rd-kpi-icon is-cyan"><ThunderboltOutlined /></span>
          </div>
          <div className="rd-kpi-card__val">
            <AnimatedNumber value={Number(daily.roomJoins || 0)} />
            <small>次入房</small>
          </div>
          <div className="rd-kpi-card__foot">
            今日 {count(detail.roomCount)} 房 · 近 24h {count(detail.ipCount)} IP · {count(detail.clientCount)} 客户端
          </div>
        </MotionCard>

        <MotionCard className={`rd-kpi-card ${deniedReq > 0 || errorReq > 0 ? 'is-warn' : ''}`} delay={0.12}>
          <div className="rd-kpi-card__head">
            <span>拒绝与异常拦截</span>
            <span className={`rd-kpi-icon ${deniedReq > 0 ? 'is-danger' : errorReq > 0 ? 'is-amber' : 'is-green'}`}>
              {deniedReq > 0 || errorReq > 0 ? <WarningOutlined /> : <CheckCircleOutlined />}
            </span>
          </div>
          <div className="rd-kpi-card__val">
            <AnimatedNumber value={deniedReq} />
            <small>/ 错误 {count(errorReq)}</small>
          </div>
          <div className="rd-kpi-card__foot">
            {deniedReq === 0 && errorReq === 0
              ? '今日无拦截与业务错误'
              : `凭据失败 ${count(daily.authFailures)} · 忽略转发 ${count(daily.untrustedForwarded)}`}
          </div>
        </MotionCard>
      </div>

      {/* 2. 双图表情报分析：近 14 天趋势 + 今日操作占比 */}
      <div className="rd-visual-grid">
        <MotionCard className="rd-glass-card" delay={0.15}>
          <div className="rd-card-header">
            <div>
              <h3>近 14 天活动轨迹</h3>
              <p>北京时间自然日 · 活跃期总请求、音乐请求与异常拦截趋势</p>
            </div>
            <Tag color="blue" style={{ margin: 0 }}>{activeDays.length} 个活跃日</Tag>
          </div>
          {activeDays.length > 0 ? (
            <AdminChart
              height={216}
              option={trendOption}
              label={`近 14 天活动趋势，共 ${activeDays.length} 个活跃日`}
            />
          ) : (
            <div className="rd-chart-empty">
              <CheckCircleOutlined />
              <span>最近 14 天暂无活动采样</span>
            </div>
          )}
        </MotionCard>

        <MotionCard className="rd-glass-card" delay={0.19}>
          <div className="rd-card-header">
            <div>
              <h3>今日操作构成</h3>
              <p>点击任意操作条可直接下钻下方证据流</p>
            </div>
            <Tag color="purple" style={{ margin: 0 }}>共 {count(operations.total)} 次</Tag>
          </div>
          {operations.items.length > 0 ? (
            <div className="rd-op-bars">
              {operations.items.map((item, idx) => {
                const pct = Math.max(4, Math.round((item.value / Math.max(1, operations.total)) * 100));
                const color = OP_COLORS[idx % OP_COLORS.length];
                return (
                  <button
                    key={item.op}
                    type="button"
                    className="rd-op-bar-row"
                    onClick={() => onInspect('overview', item.op)}
                  >
                    <span className="rd-op-bar-row__name">{item.label}</span>
                    <span className="rd-op-bar-row__track">
                      <span style={{ width: `${pct}%`, background: color }} />
                    </span>
                    <span className="rd-op-bar-row__val">
                      <strong>{count(item.value)}</strong>
                      <small>{pct}%</small>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rd-chart-empty">
              <ApiOutlined />
              <span>今日尚无操作分布数据</span>
            </div>
          )}
        </MotionCard>
      </div>

      {/* 3. 风险依据可视化证据条 */}
      <MotionCard className="rd-glass-card" delay={0.22}>
        <div className="rd-card-header">
          <div>
            <h3>风险依据与评分拆解</h3>
            <p>风险分为人工复核线索，不直接等同机器人概率；进度条直观呈现观测值相对触发阈值的占比</p>
          </div>
          <Space size={8} wrap>
            <Button size="small" icon={<IdcardOutlined />} onClick={() => onInspect('identity')}>
              全部规则矩阵
            </Button>
            {detail.lastRoomId ? (
              <Button size="small" icon={<HomeOutlined />} onClick={() => onOpenRoom(detail.lastRoomId)}>
                房间 {detail.lastRoomId}
              </Button>
            ) : null}
            {ip && ip !== 'unknown' ? (
              <Button size="small" icon={<EnvironmentOutlined />} onClick={() => onOpenIp(ip)}>
                {ip}
              </Button>
            ) : null}
          </Space>
        </div>

        {factors.length > 0 ? (
          <div className="rd-factor-grid">
            {factors.map((factor) => {
              const pct = factorProgressPercent(factor);
              const severe = factor.points >= 25;
              return (
                <div key={factor.id} className={`rd-factor-card ${severe ? 'is-severe' : 'is-warn'}`}>
                  <div className="rd-factor-card__top">
                    <div className="rd-factor-card__title">
                      {factor.category ? <Tag color="geekblue">{factor.category}</Tag> : null}
                      <strong>{factor.label}</strong>
                    </div>
                    <Tag color={riskColor(factor.points >= 25 ? 65 : 35)} className="rd-factor-score">
                      +{factor.points} 分
                    </Tag>
                  </div>
                  <div className="rd-factor-card__bar">
                    <span style={{ width: `${pct}%` }} />
                  </div>
                  <div className="rd-factor-card__meta">
                    <span>窗口：{factor.window || '近期'}</span>
                    <span>
                      观测 <b>{count(factor.value)}</b>
                      {factor.threshold !== undefined ? <> / 阈值 <b>≥ {count(factor.threshold)}</b></> : null}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rd-safe-banner">
            <SafetyCertificateOutlined />
            <div>
              <strong>各项风控指标正常，当前无命中加分规则</strong>
              <span>
                最近活动于{' '}
                <Tooltip title={time(detail.lastSeenAt)}>
                  <u>{formatRelativeTime(detail.lastSeenAt)}</u>
                </Tooltip>
                ，可点击右上角「全部规则矩阵」查看完整基线观测值
              </span>
            </div>
          </div>
        )}
      </MotionCard>
    </div>
  );
}

import { useMemo, useState } from 'react';
import {
  ApiOutlined,
  CheckCircleOutlined,
  CloudServerOutlined,
  ReloadOutlined,
  RobotOutlined,
  SettingOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { App, Button, Card, Empty, Progress, Space, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type {
  AdminAiPoolRuntimeItem,
  AdminOverview,
  AdminSettingsSubTab,
  CustomMusicApiRouteStatus,
  MetingUpstreamRecentError,
  MetingUpstreamStatus,
} from './types';
import AdminLoading from './AdminLoading';
import { AnimatedNumber, MotionCard, StatusBeacon } from './AdminMotionPrimitives';
import { adminFetch, formatAuditTime, formatRelativeTime } from './utils';
import './MusicAiMonitorPanel.css';

type Props = {
  overview: AdminOverview | null;
  upstreamBusyUrl: string | null;
  onResetMetingCooldown: (url: string) => void;
  onToggleMetingDisabled: (up: MetingUpstreamStatus) => void;
  onRefresh: () => void;
  onGoSettings: (subTab: AdminSettingsSubTab) => void;
};

const PLATFORM_LABELS: Record<string, { label: string; color: string }> = {
  netease: { label: '网易云', color: 'red' },
  tencent: { label: 'QQ 音乐', color: 'green' },
  kugou: { label: '酷狗', color: 'blue' },
  qishui: { label: '汽水', color: 'cyan' },
};

const OP_LABELS: Record<string, string> = {
  search: '搜索',
  song: '详情',
  url: '播放链',
  lrc: '歌词',
  pic: '封面',
  playlist: '歌单',
  search_playlist: '搜歌单',
};

export default function MusicAiMonitorPanel({
  overview,
  upstreamBusyUrl,
  onResetMetingCooldown,
  onToggleMetingDisabled,
  onRefresh,
  onGoSettings,
}: Props) {
  const { message } = App.useApp();
  const [aiResetBusyId, setAiResetBusyId] = useState<string | null>(null);
  const [customResetBusyId, setCustomResetBusyId] = useState<string | null>(null);

  const upstreams = overview?.metingUpstreams || [];
  const customRoutes = overview?.customMusicApis?.routes || [];
  const aiStatus = overview?.aiStatus;

  const metingStats = useMemo(() => {
    const enabled = upstreams.filter((u) => !u.disabled);
    const healthy = enabled.filter((u) => u.healthy);
    const okTotal = upstreams.reduce((sum, u) => sum + (u.okCount || 0), 0);
    const failTotal = upstreams.reduce((sum, u) => sum + (u.failCount || 0), 0);
    const rate = okTotal + failTotal > 0 ? Math.round((okTotal / (okTotal + failTotal)) * 100) : 100;
    return {
      total: upstreams.length,
      enabled: enabled.length,
      healthy: healthy.length,
      unhealthy: enabled.length - healthy.length,
      rate,
      okTotal,
      failTotal,
    };
  }, [upstreams]);

  const customStats = useMemo(() => {
    const enabled = customRoutes.filter((r) => r.enabled);
    const open = enabled.filter((r) => r.circuitState === 'open');
    const halfOpen = enabled.filter((r) => r.circuitState === 'half-open');
    return {
      total: customRoutes.length,
      enabled: enabled.length,
      open: open.length,
      halfOpen: halfOpen.length,
    };
  }, [customRoutes]);

  const resetAiCooldown = async (poolId = '*') => {
    setAiResetBusyId(poolId);
    try {
      const res = await adminFetch<{ ok: boolean; clearedCount: number }>('/api/admin/ai/pools/reset-cooldown', {
        method: 'POST',
        body: JSON.stringify({ id: poolId }),
      });
      message.success(
        res.clearedCount > 0
          ? `已重置 ${res.clearedCount} 个模型池冷却状态`
          : '当前模型池已处于可用状态',
      );
      onRefresh();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '重置冷却失败');
    } finally {
      setAiResetBusyId(null);
    }
  };

  const resetCustomCircuit = async (endpointId = '') => {
    const busyKey = endpointId || '*';
    setCustomResetBusyId(busyKey);
    try {
      await adminFetch('/api/admin/runtime-config/music-api-circuit/reset', {
        method: 'POST',
        body: JSON.stringify({ id: endpointId }),
      });
      message.success(endpointId ? '已重置该自定义音源熔断器' : '已重置全部自定义音源熔断器');
      onRefresh();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '重置熔断器失败');
    } finally {
      setCustomResetBusyId(null);
    }
  };

  if (!overview) {
    return <AdminLoading minHeight={360} tip="正在加载音源与 AI 监控…" />;
  }

  const metingColumns: ColumnsType<MetingUpstreamStatus> = [
    {
      title: '上游节点',
      dataIndex: 'url',
      ellipsis: true,
      render: (url: string, row) => (
        <div className="mai-upstream-cell">
          <StatusBeacon
            size="sm"
            tone={row.disabled ? 'idle' : row.healthy ? 'healthy' : 'danger'}
          />
          <Tooltip title={url}>
            <Typography.Text code className="mai-upstream-url" ellipsis>
              {url}
            </Typography.Text>
          </Tooltip>
        </div>
      ),
    },
    {
      title: '状态',
      width: 118,
      render: (_, row) => {
        if (row.disabled) return <Tag>已禁用</Tag>;
        if (row.healthy) return <Tag color="success">健康</Tag>;
        return (
          <Tag color="error">
            冷却 {row.cooldownRemainingSec}s
          </Tag>
        );
      },
    },
    {
      title: '成功率',
      width: 156,
      render: (_, row) => {
        const total = row.okCount + row.failCount;
        const rate = typeof row.successRate === 'number'
          ? row.successRate
          : (total > 0 ? Math.round((row.okCount / total) * 100) : 100);
        const status = rate >= 95 ? 'success' : rate >= 80 ? 'normal' : 'exception';
        return (
          <div className="mai-rate-cell">
            <Progress percent={rate} size="small" status={status} showInfo={false} style={{ width: 78, marginBottom: 0 }} />
            <span className="mai-rate-text">{total > 0 ? `${rate}%` : '—'}</span>
          </div>
        );
      },
    },
    {
      title: '请求统计',
      width: 180,
      render: (_, row) => (
        <Space size={6} wrap>
          <Tooltip title="成功请求数">
            <Tag color="green">成功 {row.okCount}</Tag>
          </Tooltip>
          <Tooltip title="触发熔断/重试的硬失败数">
            <Tag color={row.failCount > 0 ? 'red' : 'default'}>失败 {row.failCount}</Tag>
          </Tooltip>
          {row.softFailCount ? (
            <Tooltip title="版权/空结果等业务软失败（不触发上游冷却）">
              <Tag color="gold">软失败 {row.softFailCount}</Tag>
            </Tooltip>
          ) : null}
        </Space>
      ),
    },
    {
      title: '最近错误',
      ellipsis: true,
      render: (_, row) => (
        row.lastError ? (
          <Tooltip title={row.lastError}>
            <Typography.Text type="danger" ellipsis style={{ maxWidth: 260, display: 'inline-block', fontSize: 12 }}>
              {row.lastError}
            </Typography.Text>
          </Tooltip>
        ) : (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>无异常</Typography.Text>
        )
      ),
    },
    {
      title: '操作',
      width: 168,
      align: 'right',
      render: (_, row) => (
        <Space size={8}>
          <Tooltip title={row.disabled ? '重新启用该上游' : '暂停使用该上游'}>
            <Switch
              size="small"
              checked={!row.disabled}
              loading={upstreamBusyUrl === row.url}
              onChange={() => onToggleMetingDisabled(row)}
              aria-label={`切换上游 ${row.url}`}
            />
          </Tooltip>
          <Button
            size="small"
            disabled={row.disabled || row.cooldownRemainingSec <= 0}
            loading={upstreamBusyUrl === row.url}
            onClick={() => onResetMetingCooldown(row.url)}
          >
            重置冷却
          </Button>
        </Space>
      ),
    },
  ];

  const recentErrorColumns: ColumnsType<MetingUpstreamRecentError> = [
    {
      title: '时间',
      width: 150,
      render: (_, e) => (
        <Tooltip title={formatAuditTime(e.at)}>
          <span>{formatRelativeTime(e.at)}</span>
        </Tooltip>
      ),
    },
    {
      title: '平台 / 类型',
      width: 130,
      render: (_, e) => (
        <Space size={4}>
          {e.server ? <Tag>{e.server}</Tag> : null}
          {e.type ? <Tag color="blue">{e.type}</Tag> : null}
        </Space>
      ),
    },
    {
      title: '归因房间 / 用户',
      width: 180,
      render: (_, e) => (
        <span style={{ fontSize: 12 }}>
          {e.roomId ? `${e.roomName || e.roomId} (${e.roomId})` : '全局'}
          {e.userNickname ? ` · ${e.userNickname}` : ''}
        </span>
      ),
    },
    {
      title: '错误信息',
      dataIndex: 'message',
      ellipsis: true,
    },
  ];

  const customColumns: ColumnsType<CustomMusicApiRouteStatus> = [
    {
      title: '接口名称',
      render: (_, row) => (
        <div>
          <Typography.Text strong>{row.name}</Typography.Text>
          {row.remark ? (
            <div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>{row.remark}</Typography.Text>
            </div>
          ) : null}
        </div>
      ),
    },
    {
      title: '平台 / 能力',
      width: 150,
      render: (_, row) => {
        const plat = PLATFORM_LABELS[row.platform] || { label: row.platform, color: 'default' };
        return (
          <Space size={4}>
            <Tag color={plat.color}>{plat.label}</Tag>
            <Tag>{OP_LABELS[row.operation] || row.operation}</Tag>
          </Space>
        );
      },
    },
    {
      title: '熔断状态',
      width: 130,
      render: (_, row) => {
        if (!row.enabled || row.circuitState === 'disabled') return <Tag>已停用</Tag>;
        if (row.circuitState === 'open') return <Tag color="error">熔断 {row.cooldownRemainingSec}s</Tag>;
        if (row.circuitState === 'half-open') return <Tag color="warning">半开探测</Tag>;
        return <Tag color="success">正常闭合</Tag>;
      },
    },
    {
      title: '成功 / 失败',
      width: 130,
      render: (_, row) => (
        <span className="mai-mono-num">
          <Typography.Text type="success">{row.okCount}</Typography.Text>
          {' / '}
          <Typography.Text type={row.failCount > 0 ? 'danger' : 'secondary'}>{row.failCount}</Typography.Text>
        </span>
      ),
    },
    {
      title: '最近错误',
      ellipsis: true,
      render: (_, row) => (
        row.lastError ? (
          <Tooltip title={row.lastError}>
            <Typography.Text type="danger" ellipsis style={{ maxWidth: 220, display: 'inline-block', fontSize: 12 }}>
              {row.lastError}
            </Typography.Text>
          </Tooltip>
        ) : (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>—</Typography.Text>
        )
      ),
    },
    {
      title: '操作',
      width: 108,
      align: 'right',
      render: (_, row) => (
        <Button
          size="small"
          disabled={row.circuitState === 'closed' && row.consecutiveFailures === 0}
          loading={customResetBusyId === row.id}
          onClick={() => void resetCustomCircuit(row.id)}
        >
          重置熔断
        </Button>
      ),
    },
  ];

  return (
    <div className="mai-panel">
      {/* KPI 概览条 */}
      <div className="mai-kpi-grid">
        <MotionCard className="mai-kpi" delay={0}>
          <div className="mai-kpi__head">
            <span className="mai-kpi__label">Meting 上游可用</span>
            <span className={`mai-kpi__icon ${metingStats.unhealthy > 0 ? 'is-warn' : 'is-green'}`}>
              <CloudServerOutlined />
            </span>
          </div>
          <div className="mai-kpi__value">
            <AnimatedNumber value={metingStats.healthy} />
            <span className="mai-kpi__sub">/ {metingStats.enabled} 启用</span>
          </div>
          <div className="mai-kpi__foot">
            累计成功率 <strong>{metingStats.rate}%</strong> · 成功 {metingStats.okTotal.toLocaleString('zh-CN')}
          </div>
        </MotionCard>

        <MotionCard className="mai-kpi" delay={0.04}>
          <div className="mai-kpi__head">
            <span className="mai-kpi__label">自定义音源路由</span>
            <span className={`mai-kpi__icon ${customStats.open > 0 ? 'is-danger' : 'is-blue'}`}>
              <ApiOutlined />
            </span>
          </div>
          <div className="mai-kpi__value">
            <AnimatedNumber value={customStats.enabled} />
            <span className="mai-kpi__sub">条路由</span>
          </div>
          <div className="mai-kpi__foot">
            {customStats.open > 0
              ? <span className="mai-text-danger">{customStats.open} 条熔断中</span>
              : customStats.enabled > 0 ? '全部路由闭合健康' : '当前使用默认 Meting'}
          </div>
        </MotionCard>

        <MotionCard className="mai-kpi" delay={0.08}>
          <div className="mai-kpi__head">
            <span className="mai-kpi__label">AI 模型池健康</span>
            <span className={`mai-kpi__icon ${(aiStatus?.coolingPools ?? 0) > 0 ? 'is-danger' : 'is-violet'}`}>
              <RobotOutlined />
            </span>
          </div>
          <div className="mai-kpi__value">
            <AnimatedNumber value={aiStatus?.healthyPools ?? 0} />
            <span className="mai-kpi__sub">/ {aiStatus?.enabledPools ?? 0} 启用</span>
          </div>
          <div className="mai-kpi__foot">
            {!aiStatus?.enabled
              ? '房间 AI 未开启'
              : (aiStatus.coolingPools > 0
                ? <span className="mai-text-danger">{aiStatus.coolingPools} 个池冷却退避中</span>
                : `全部池在线 · 助手「${aiStatus.botName}」`)}
          </div>
        </MotionCard>

        <MotionCard className="mai-kpi" delay={0.12}>
          <div className="mai-kpi__head">
            <Tooltip title="根据已启用模型池的 RPM / TPM 限额动态计算（默认 50,000 TPM 对应并发 4），可在「系统设置 → 聊天室 AI」调高供应商 TPM 以提升并发上限">
              <span className="mai-kpi__label" style={{ cursor: 'help' }}>AI 实时并发负载</span>
            </Tooltip>
            <span className="mai-kpi__icon is-amber">
              <ThunderboltOutlined />
            </span>
          </div>
          <div className="mai-kpi__value">
            <AnimatedNumber value={aiStatus?.activeRequests ?? 0} />
            <span className="mai-kpi__sub">/ {aiStatus?.concurrencyLimit ?? 0} 上限</span>
          </div>
          <div className="mai-kpi__foot">
            当前排队 <strong>{aiStatus?.queuedRequests ?? 0}</strong> 个请求 · 按池 TPM 核算
          </div>
        </MotionCard>
      </div>

      {/* Section A: AI 模型池实时调度 */}
      <MotionCard delay={0.16}>
        <Card
          className="mai-section-card"
          title={(
            <Space size={10}>
              <RobotOutlined style={{ color: '#6366f1' }} />
              <span>AI 模型池实时调度与健康恢复</span>
              {aiStatus?.enabled ? (
                <Tag color={aiStatus.coolingPools > 0 ? 'error' : 'success'}>
                  {aiStatus.coolingPools > 0 ? `${aiStatus.coolingPools} 池退避` : '运行正常'}
                </Tag>
              ) : (
                <Tag>已关闭</Tag>
              )}
            </Space>
          )}
          extra={(
            <Space size={8} wrap>
              {(aiStatus?.coolingPools ?? 0) > 0 ? (
                <Button
                  type="primary"
                  danger
                  size="small"
                  icon={<ReloadOutlined />}
                  loading={aiResetBusyId === '*'}
                  onClick={() => void resetAiCooldown('*')}
                >
                  全部解除冷却
                </Button>
              ) : (
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  loading={aiResetBusyId === '*'}
                  onClick={() => void resetAiCooldown('*')}
                >
                  重置失败计数
                </Button>
              )}
              <Button
                size="small"
                icon={<SettingOutlined />}
                onClick={() => onGoSettings('ai')}
              >
                配置模型池
              </Button>
            </Space>
          )}
        >
          {!aiStatus?.pools?.length ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="尚未配置 AI 模型池"
            >
              <Button type="primary" onClick={() => onGoSettings('ai')}>前往配置聊天室 AI</Button>
            </Empty>
          ) : (
            <div className="mai-ai-grid">
              {aiStatus.pools.map((pool: AdminAiPoolRuntimeItem) => {
                const isCooling = pool.cooldownRemainingSec > 0;
                const tone = !pool.enabled ? 'idle' : isCooling ? 'danger' : 'healthy';
                return (
                  <div
                    key={pool.id}
                    className={`mai-ai-card ${isCooling ? 'is-cooling' : ''} ${!pool.enabled ? 'is-disabled' : ''}`}
                  >
                    <div className="mai-ai-card__top">
                      <div className="mai-ai-card__title">
                        <StatusBeacon size="sm" tone={tone} />
                        <strong>{pool.name}</strong>
                      </div>
                      <Space size={4} wrap>
                        <Tag color={pool.type === 'vision' ? 'purple' : 'blue'}>
                          {pool.type === 'vision' ? '视觉' : '文本'}
                        </Tag>
                        {pool.enableThinking ? (
                          <Tag color="geekblue">
                            思考{pool.thinkingEffort && pool.thinkingEffort !== 'auto' ? `·${pool.thinkingEffort}` : ''}
                          </Tag>
                        ) : null}
                      </Space>
                    </div>

                    <div className="mai-ai-card__meta">
                      <span>{pool.providerName || '自定义渠道'}</span>
                      <code>{pool.model}</code>
                      <span>{pool.protocol === 'responses' ? 'Responses' : 'Chat Completions'}</span>
                    </div>

                    <div className="mai-ai-card__stats">
                      <div>
                        <small>实时并发</small>
                        <strong>{pool.activeRequests}</strong>
                      </div>
                      <div>
                        <small>连续失败</small>
                        <strong className={pool.consecutiveFailures > 0 ? 'mai-text-danger' : ''}>
                          {pool.consecutiveFailures}
                        </strong>
                      </div>
                      <div>
                        <small>冷却状态</small>
                        <strong className={isCooling ? 'mai-text-danger' : 'mai-text-ok'}>
                          {isCooling ? `${pool.cooldownRemainingSec}s` : (pool.enabled ? '就绪' : '停用')}
                        </strong>
                      </div>
                    </div>

                    {pool.lastError ? (
                      <div className="mai-ai-card__error">
                        <WarningOutlined />
                        <Tooltip title={pool.lastError}>
                          <span>{pool.lastError}</span>
                        </Tooltip>
                      </div>
                    ) : null}

                    <div className="mai-ai-card__foot">
                      <span className="mai-ai-card__id">ID: {pool.id}</span>
                      {(isCooling || pool.consecutiveFailures > 0) ? (
                        <Button
                          size="small"
                          type={isCooling ? 'primary' : 'default'}
                          danger={isCooling}
                          loading={aiResetBusyId === pool.id}
                          onClick={() => void resetAiCooldown(pool.id)}
                        >
                          解除退避冷却
                        </Button>
                      ) : (
                        <span className="mai-ai-card__ok">
                          <CheckCircleOutlined /> 调度正常
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </MotionCard>

      {/* Section B: Meting 音源上游 */}
      <MotionCard delay={0.2}>
        <Card
          className="mai-section-card"
          title={(
            <Space size={10}>
              <CloudServerOutlined style={{ color: '#2563eb' }} />
              <span>Meting 音源上游节点</span>
              <Tag color={metingStats.unhealthy > 0 ? 'warning' : 'success'}>
                {metingStats.healthy}/{metingStats.enabled} 健康
              </Tag>
            </Space>
          )}
          extra={(
            <Button size="small" icon={<SettingOutlined />} onClick={() => onGoSettings('music')}>
              编辑上游地址
            </Button>
          )}
        >
          <Table
            rowKey="url"
            size="middle"
            columns={metingColumns}
            dataSource={upstreams}
            pagination={false}
            scroll={{ x: 840 }}
            locale={{ emptyText: '暂未配置 Meting 上游' }}
            expandable={{
              rowExpandable: (row) => Boolean(row.recentErrors && row.recentErrors.length > 0),
              expandedRowRender: (row) => (
                <div className="mai-subtable-wrap">
                  <Typography.Text strong style={{ display: 'block', marginBottom: 8, fontSize: 12 }}>
                    最近错误归因（最多保留 20 条）
                  </Typography.Text>
                  <Table
                    rowKey={(item, idx) => `${item.at}-${idx}`}
                    size="small"
                    pagination={false}
                    columns={recentErrorColumns}
                    dataSource={row.recentErrors || []}
                  />
                </div>
              ),
            }}
          />
        </Card>
      </MotionCard>

      {/* Section C: 自定义音乐接口熔断监控 */}
      <MotionCard delay={0.24}>
        <Card
          className="mai-section-card"
          title={(
            <Space size={10}>
              <ApiOutlined style={{ color: '#0ea5e9' }} />
              <span>自定义音乐接口路由与熔断器</span>
              {customStats.total > 0 ? (
                <Tag color={customStats.open > 0 ? 'error' : 'blue'}>
                  {customStats.open > 0 ? `${customStats.open} 熔断` : `${customStats.enabled} 启用`}
                </Tag>
              ) : null}
            </Space>
          )}
          extra={(
            <Space size={8}>
              {customStats.total > 0 ? (
                <Button
                  size="small"
                  danger={customStats.open > 0}
                  type={customStats.open > 0 ? 'primary' : 'default'}
                  icon={<ReloadOutlined />}
                  loading={customResetBusyId === '*'}
                  onClick={() => void resetCustomCircuit('')}
                >
                  重置全部熔断
                </Button>
              ) : null}
              <Button size="small" icon={<SettingOutlined />} onClick={() => onGoSettings('music')}>
                管理自定义音源
              </Button>
            </Space>
          )}
        >
          {customRoutes.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="当前未启用自定义音乐接口，全站播放与搜索由 Meting 上游承载"
            >
              <Button onClick={() => onGoSettings('music')}>前往配置自定义接口</Button>
            </Empty>
          ) : (
            <Table
              rowKey={(row) => `${row.id}:${row.platform}:${row.operation}`}
              size="middle"
              columns={customColumns}
              dataSource={customRoutes}
              pagination={{ pageSize: 10, hideOnSinglePage: true, size: 'small' }}
              scroll={{ x: 780 }}
            />
          )}
        </Card>
      </MotionCard>
    </div>
  );
}

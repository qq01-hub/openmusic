import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircleOutlined,
  ClearOutlined,
  CloudServerOutlined,
  CopyOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SyncOutlined,
  ToolOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { App, Button, Card, Empty, Input, Popconfirm, Select, Space, Tag, Tooltip, Typography } from 'antd';
import type { AdminDiagnosticCheck, AdminDiagnosticsResponse, AdminRuntimeEvent, AdminSettingsSubTab, AdminTabId } from './types';
import AdminLoading from './AdminLoading';
import { HealthRing, MotionCard, StatusBeacon } from './AdminMotionPrimitives';
import { adminFetch, formatAuditTime, formatRelativeTime, formatUptime } from './utils';
import './DiagnosticsPanel.css';

type Props = {
  refreshSignal: number;
  onRefreshParent: () => void;
  onJump: (target: { tab: AdminTabId; subTab?: string }) => void;
  onGoSettings: (subTab: AdminSettingsSubTab) => void;
};

const SCOPE_LABELS: Record<string, { label: string; color: string }> = {
  ai: { label: 'AI 模型', color: 'purple' },
  meting: { label: 'Meting 音源', color: 'blue' },
  redis: { label: 'Redis 存储', color: 'volcano' },
  music_api: { label: '自定义音源', color: 'cyan' },
  auth: { label: '认证鉴权', color: 'gold' },
  system: { label: '系统', color: 'default' },
};

export default function DiagnosticsPanel({
  refreshSignal,
  onRefreshParent,
  onJump,
  onGoSettings,
}: Props) {
  const { message } = App.useApp();
  const [data, setData] = useState<AdminDiagnosticsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [clearingEvents, setClearingEvents] = useState(false);
  const [resettingAi, setResettingAi] = useState(false);
  const [resettingCustom, setResettingCustom] = useState(false);
  const [scopeFilter, setScopeFilter] = useState<string>('');
  const [levelFilter, setLevelFilter] = useState<string>('');
  const [keyword, setKeyword] = useState('');

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch<AdminDiagnosticsResponse>('/api/admin/diagnostics');
      setData(res);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载运维诊断数据失败');
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics, refreshSignal]);

  const handlePruneOrphans = async () => {
    setPruning(true);
    try {
      const res = await adminFetch<{ ok: boolean; prunedCount: number }>('/api/admin/diagnostics/prune-orphans', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      message.success(
        res.prunedCount > 0
          ? `已清理 ${res.prunedCount} 条孤儿常驻申请`
          : '当前没有需要清理的孤儿常驻申请',
      );
      await loadDiagnostics();
      onRefreshParent();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '清理孤儿常驻申请失败');
    } finally {
      setPruning(false);
    }
  };

  const handleClearRuntimeEvents = async () => {
    setClearingEvents(true);
    try {
      const res = await adminFetch<{ ok: boolean; cleared: number }>('/api/admin/diagnostics/runtime-events/clear', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      message.success(`已清空 ${res.cleared} 条运行告警缓存`);
      await loadDiagnostics();
      onRefreshParent();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '清空告警失败');
    } finally {
      setClearingEvents(false);
    }
  };

  const handleResetAllAi = async () => {
    setResettingAi(true);
    try {
      const res = await adminFetch<{ ok: boolean; clearedCount: number }>('/api/admin/ai/pools/reset-cooldown', {
        method: 'POST',
        body: JSON.stringify({ id: '*' }),
      });
      message.success(res.clearedCount > 0 ? `已恢复 ${res.clearedCount} 个 AI 模型池` : '全部 AI 模型池已就绪');
      await loadDiagnostics();
      onRefreshParent();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '重置失败');
    } finally {
      setResettingAi(false);
    }
  };

  const handleResetAllCustom = async () => {
    setResettingCustom(true);
    try {
      await adminFetch('/api/admin/runtime-config/music-api-circuit/reset', {
        method: 'POST',
        body: JSON.stringify({ id: '' }),
      });
      message.success('已重置全部自定义音乐接口熔断器');
      await loadDiagnostics();
      onRefreshParent();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '重置失败');
    } finally {
      setResettingCustom(false);
    }
  };

  const handleCopyReport = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
      message.success('脱敏诊断报告 JSON 已复制到剪贴板');
    } catch {
      message.error('复制失败，请检查浏览器剪贴板权限');
    }
  };

  const filteredEvents = useMemo<AdminRuntimeEvent[]>(() => {
    const list = data?.runtimeEvents || [];
    const q = keyword.trim().toLowerCase();
    return list.filter((ev) => {
      if (scopeFilter && ev.scope !== scopeFilter) return false;
      if (levelFilter && ev.level !== levelFilter) return false;
      if (!q) return true;
      return (
        ev.message.toLowerCase().includes(q)
        || ev.detail.toLowerCase().includes(q)
        || ev.code.toLowerCase().includes(q)
        || ev.scope.toLowerCase().includes(q)
      );
    });
  }, [data?.runtimeEvents, scopeFilter, levelFilter, keyword]);

  if (!data) {
    return <AdminLoading minHeight={380} tip="正在执行全站系统体检…" />;
  }

  const heapPercent = data.process.heapTotalMb > 0
    ? Math.min(100, Math.round((data.process.heapUsedMb / data.process.heapTotalMb) * 100))
    : 0;
  const redisMemPercent = data.redis.info?.usagePercent ?? (data.redis.enabled ? 12 : 100);
  const loopHealthPercent = Math.max(0, Math.min(100, Math.round(100 - Math.min(100, data.process.eventLoopLagMs / 2))));
  const scoreTone = data.healthLevel === 'healthy' ? 'healthy' : data.healthLevel === 'warning' ? 'warning' : 'danger';

  const renderCheckAction = (check: AdminDiagnosticCheck) => {
    if (check.action === 'prune_orphans') {
      return (
        <Button size="small" type="primary" loading={pruning} onClick={() => void handlePruneOrphans()}>
          立即清理
        </Button>
      );
    }
    if (check.id === 'meting' || check.id === 'ai') {
      return (
        <Button size="small" onClick={() => onJump({ tab: 'music' })}>
          前往调度台
        </Button>
      );
    }
    if (check.id === 'security') {
      return (
        <Button size="small" onClick={() => onGoSettings('security')}>
          安全设置
        </Button>
      );
    }
    if (check.id === 'risk') {
      return (
        <Button size="small" onClick={() => onJump({ tab: 'security', subTab: 'risk' })}>
          查看风控
        </Button>
      );
    }
    return null;
  };

  return (
    <div className="diag-panel">
      {/* Row 1: 健康评分 Hero + 自动化体检矩阵 */}
      <div className="diag-hero-grid">
        <MotionCard className="diag-score-card" delay={0}>
          <div className="diag-score-card__ring">
            <HealthRing
              percent={data.healthScore}
              size={116}
              tone={scoreTone}
              valueText={`${data.healthScore}`}
              label="健康评分"
              sublabel={data.healthLevel === 'healthy' ? '状态优秀' : data.healthLevel === 'warning' ? '存在提醒' : '需关注'}
            />
          </div>
          <div className="diag-score-card__body">
            <div className="diag-score-card__title-row">
              <StatusBeacon
                tone={data.healthLevel === 'healthy' ? 'healthy' : data.healthLevel === 'warning' ? 'warning' : 'danger'}
                label={data.healthLevel === 'healthy' ? '全站体检通过' : data.healthLevel === 'warning' ? '部分指标需关注' : '检测到高危异常'}
              />
              <span className="diag-score-card__time">
                检测于 {formatRelativeTime(data.checkedAt)}
              </span>
            </div>
            <div className="diag-score-card__env">
              <span>Node {data.process.nodeVersion}</span>
              <span>{data.process.platform}</span>
              <span>PID {data.process.pid}</span>
              <span>运行 {formatUptime(data.process.uptimeSec)}</span>
            </div>
            <Space size={8} wrap>
              <Button
                type="primary"
                size="small"
                icon={<SyncOutlined spin={loading} />}
                loading={loading}
                onClick={() => void loadDiagnostics()}
              >
                重新体检
              </Button>
              <Button size="small" icon={<CopyOutlined />} onClick={() => void handleCopyReport()}>
                复制诊断 JSON
              </Button>
            </Space>
          </div>
        </MotionCard>

        <MotionCard delay={0.05}>
          <Card
            className="diag-card"
            size="small"
            title={(
              <Space size={8}>
                <SafetyCertificateOutlined style={{ color: '#2563eb' }} />
                <span>自动化体检清单</span>
              </Space>
            )}
          >
            <div className="diag-check-list">
              {data.checks.map((check) => (
                <div key={check.id} className={`diag-check-item is-${check.status}`}>
                  <div className="diag-check-item__main">
                    <StatusBeacon
                      size="sm"
                      tone={check.status === 'ok' ? 'healthy' : check.status === 'warn' ? 'warning' : 'danger'}
                    />
                    <div className="diag-check-item__text">
                      <strong>{check.label}</strong>
                      <span>{check.summary}</span>
                    </div>
                  </div>
                  <div className="diag-check-item__action">
                    {renderCheckAction(check)}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </MotionCard>
      </div>

      {/* Row 2: 进程与存储遥测 + 一键维护工具箱 */}
      <div className="diag-mid-grid">
        <MotionCard delay={0.1}>
          <Card
            className="diag-card"
            title={(
              <Space size={8}>
                <DatabaseOutlined style={{ color: '#0ea5e9' }} />
                <span>进程与 Redis 资源遥测</span>
              </Space>
            )}
          >
            <div className="diag-rings-row">
              <HealthRing
                percent={heapPercent}
                size={90}
                tone={heapPercent > 85 ? 'danger' : heapPercent > 65 ? 'warning' : 'info'}
                valueText={`${heapPercent}%`}
                label="V8 堆占比"
                sublabel={`${data.process.heapUsedMb}/${data.process.heapTotalMb}M`}
              />
              <HealthRing
                percent={redisMemPercent}
                size={90}
                tone={!data.redis.enabled || redisMemPercent > 85 ? 'danger' : 'healthy'}
                valueText={data.redis.enabled ? `${redisMemPercent}%` : '离线'}
                label="Redis 内存"
                sublabel={data.redis.info ? `${data.redis.info.usedMemoryMb}M` : '未连'}
              />
              <HealthRing
                percent={loopHealthPercent}
                size={90}
                tone={data.process.eventLoopLagMs > 80 ? 'danger' : data.process.eventLoopLagMs > 30 ? 'warning' : 'info'}
                valueText={`${data.process.eventLoopLagMs}ms`}
                label="事件循环"
                sublabel={data.process.eventLoopLagMs <= 30 ? '极速响应' : '轻度波动'}
              />
            </div>

            <div className="diag-kv-grid">
              <div className="diag-kv">
                <small>进程 RSS 内存</small>
                <strong>{data.process.rssMb} MB</strong>
              </div>
              <div className="diag-kv">
                <small>External 内存</small>
                <strong>{data.process.externalMb} MB</strong>
              </div>
              <div className="diag-kv">
                <small>Redis Key 总数</small>
                <strong>{data.redis.info?.dbSize?.toLocaleString('zh-CN') ?? '—'}</strong>
              </div>
              <div className="diag-kv">
                <small>写队列待落盘 / 重试</small>
                <strong>
                  {data.redis.writeQueue.pendingRooms} / {data.redis.writeQueue.retryingRooms ?? 0}
                </strong>
              </div>
            </div>
          </Card>
        </MotionCard>

        <MotionCard delay={0.14}>
          <Card
            className="diag-card"
            title={(
              <Space size={8}>
                <ToolOutlined style={{ color: '#6366f1' }} />
                <span>一键运维工具箱</span>
              </Space>
            )}
          >
            <div className="diag-tool-block">
              <div className="diag-tool-block__head">
                <div>
                  <strong>孤儿常驻申请数据清理</strong>
                  <p>
                    总计 {data.permanentApplications.total} 条 · 有效待审 {data.permanentApplications.activePending} 条 ·
                    <span className={data.permanentApplications.orphanCount > 0 ? 'diag-text-warn' : 'diag-text-ok'}>
                      {' '}孤儿残留 {data.permanentApplications.orphanCount} 条
                    </span>
                  </p>
                </div>
                <Button
                  type={data.permanentApplications.orphanCount > 0 ? 'primary' : 'default'}
                  icon={<DeleteOutlined />}
                  loading={pruning}
                  disabled={data.permanentApplications.orphanCount === 0}
                  onClick={() => void handlePruneOrphans()}
                >
                  清理孤儿
                </Button>
              </div>
              {data.permanentApplications.orphanRoomIds.length > 0 ? (
                <div className="diag-orphan-tags">
                  {data.permanentApplications.orphanRoomIds.map((rid) => (
                    <Tag key={rid} color="orange">{rid}</Tag>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="diag-tool-actions">
              <Button
                icon={<ReloadOutlined />}
                loading={resettingAi}
                onClick={() => void handleResetAllAi()}
              >
                全量重置 AI 模型池冷却
              </Button>
              <Button
                icon={<ReloadOutlined />}
                loading={resettingCustom}
                onClick={() => void handleResetAllCustom()}
              >
                全量重置自定义音源熔断
              </Button>
              <Popconfirm
                title="确认清空内存中的运行告警缓存？"
                description="仅清理后台内存环形缓冲区，不影响服务器磁盘日志与操作审计。"
                onConfirm={() => void handleClearRuntimeEvents()}
              >
                <Button
                  icon={<ClearOutlined />}
                  loading={clearingEvents}
                  disabled={data.runtimeEventStats.total === 0}
                >
                  清空告警缓存 ({data.runtimeEventStats.total})
                </Button>
              </Popconfirm>
            </div>
          </Card>
        </MotionCard>
      </div>

      {/* Row 3: 免 SSH 脱敏实时运行告警流 */}
      <MotionCard delay={0.18}>
        <Card
          className="diag-card"
          title={(
            <Space size={10} wrap>
              <CloudServerOutlined style={{ color: '#0f172a' }} />
              <span>运行期脱敏告警流（最近 80 条 · 免 SSH 排障）</span>
              {data.runtimeEventStats.errorCount > 0 ? (
                <Tag color="error">错误 {data.runtimeEventStats.errorCount}</Tag>
              ) : null}
              {data.runtimeEventStats.warnCount > 0 ? (
                <Tag color="warning">告警 {data.runtimeEventStats.warnCount}</Tag>
              ) : null}
              {data.runtimeEventStats.total === 0 ? (
                <Tag color="success">零告警</Tag>
              ) : null}
            </Space>
          )}
          extra={(
            <Space size={8} wrap>
              <Select
                size="small"
                allowClear
                placeholder="全部模块"
                value={scopeFilter || undefined}
                onChange={(v) => setScopeFilter(v || '')}
                style={{ width: 120 }}
                options={Object.entries(SCOPE_LABELS).map(([value, meta]) => ({ value, label: meta.label }))}
              />
              <Select
                size="small"
                allowClear
                placeholder="全部级别"
                value={levelFilter || undefined}
                onChange={(v) => setLevelFilter(v || '')}
                style={{ width: 108 }}
                options={[
                  { value: 'error', label: '错误 (Error)' },
                  { value: 'warn', label: '告警 (Warn)' },
                  { value: 'info', label: '信息 (Info)' },
                ]}
              />
              <Input.Search
                size="small"
                allowClear
                placeholder="过滤关键字 / 错误码…"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                style={{ width: 190 }}
              />
            </Space>
          )}
        >
          {filteredEvents.length === 0 ? (
            <div className="diag-events-empty">
              {data.runtimeEventStats.total === 0 ? (
                <Space orientation="vertical" align="center" size={6}>
                  <CheckCircleOutlined style={{ fontSize: 28, color: '#10b981' }} />
                  <Typography.Text strong>进程启动以来运行期零告警</Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    所有 AI 调用、Meting 上游与 Redis 写入异常都会自动脱敏汇入此处
                  </Typography.Text>
                </Space>
              ) : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前筛选条件下没有匹配的告警记录" />
              )}
            </div>
          ) : (
            <div className="diag-event-stream">
              {filteredEvents.map((ev) => {
                const scopeMeta = SCOPE_LABELS[ev.scope] || { label: ev.scope, color: 'default' };
                return (
                  <div key={ev.id} className={`diag-event-row is-${ev.level}`}>
                    <div className="diag-event-row__head">
                      <Space size={6} wrap>
                        {ev.level === 'error' ? (
                          <Tag color="error" icon={<WarningOutlined />}>ERROR</Tag>
                        ) : (
                          <Tag color="warning">WARN</Tag>
                        )}
                        <Tag color={scopeMeta.color}>{scopeMeta.label}</Tag>
                        {ev.code ? <code className="diag-event-code">{ev.code}</code> : null}
                      </Space>
                      <Tooltip title={formatAuditTime(ev.at)}>
                        <span className="diag-event-time">{formatRelativeTime(ev.at)}</span>
                      </Tooltip>
                    </div>
                    <div className="diag-event-row__msg">{ev.message}</div>
                    {ev.detail ? <div className="diag-event-row__detail">{ev.detail}</div> : null}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </MotionCard>
    </div>
  );
}

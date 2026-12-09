import { useEffect, useState } from 'react';
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  DisconnectOutlined,
  EnvironmentOutlined,
  KeyOutlined,
  ReloadOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Alert, App, Button, Empty, Form, Input, Space, Spin, Tag, Tooltip } from 'antd';
import { StatusBeacon } from './AdminMotionPrimitives';
import { count, time } from './riskControlShared';
import { adminFetch, formatRelativeTime } from './utils';

type Session = {
  id: string;
  createdAt: number;
  expiresAt: number;
  deviceBound: boolean;
  lastIp: string;
  lastSeenAt: number;
  ipCount: number;
  ipChanges: number;
  sharedAt: number;
};

export default function RiskSessions({ accountId }: { accountId: string }) {
  const { modal, message } = App.useApp();
  const [items, setItems] = useState<Session[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setItems([]);
    void adminFetch<{ items: Session[] }>(
      `/api/admin/risk/accounts/${encodeURIComponent(accountId)}/sessions`,
      { signal: controller.signal },
    )
      .then((data) => { if (!controller.signal.aborted) setItems(data.items); })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason.message || '会话读取失败'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [accountId, revision]);

  const revoke = (session: Session) => {
    let reason = '';
    modal.confirm({
      title: '撤销此登录会话？',
      okText: '撤销',
      cancelText: '取消',
      okButtonProps: { danger: true },
      content: (
        <Form layout="vertical">
          <Form.Item label="撤销原因" required>
            <Input maxLength={200} onChange={(event) => { reason = event.target.value; }} />
          </Form.Item>
        </Form>
      ),
      onOk: async () => {
        if (!reason.trim()) {
          message.error('请填写撤销原因');
          throw new Error('请输入原因');
        }
        try {
          await adminFetch(
            `/api/admin/risk/accounts/${encodeURIComponent(accountId)}/sessions/${encodeURIComponent(session.id)}`,
            { method: 'DELETE', body: JSON.stringify({ reason: reason.trim() }) },
          );
          message.success('会话已撤销');
          setRevision((value) => value + 1);
        } catch (err) {
          message.error(err instanceof Error ? err.message : '撤销失败');
          throw err;
        }
      },
    });
  };

  return (
    <div className="rd-glass-card">
      <div className="rd-card-header">
        <div>
          <h3><KeyOutlined /> 活跃登录会话</h3>
          <p>最多保留 32 个有效会话；10 分钟内出现 ≥3 个 IP 且切换 ≥6 次标记疑似共享，支持单会话即时吊销</p>
        </div>
        <Space size={8}>
          <Tag color="blue">{items.length} 个会话</Tag>
          <Button size="small" icon={<ReloadOutlined />} loading={loading} onClick={() => setRevision((value) => value + 1)}>
            刷新
          </Button>
        </Space>
      </div>
      {error ? <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} /> : null}
      <Spin spinning={loading}>
        {items.length > 0 ? (
          <div className="rd-session-grid">
            {items.map((row) => (
              <div key={row.id} className={`rd-session-card ${row.sharedAt ? 'is-shared' : ''}`}>
                <div className="rd-session-card__top">
                  <Space size={6} wrap>
                    <StatusBeacon
                      size="sm"
                      tone={row.sharedAt ? 'warning' : row.deviceBound ? 'healthy' : 'idle'}
                    />
                    <Tag color={row.deviceBound ? 'success' : 'warning'} icon={row.deviceBound ? <CheckCircleOutlined /> : <WarningOutlined />}>
                      {row.deviceBound ? '设备已绑定' : '需重新登录'}
                    </Tag>
                    {row.sharedAt ? <Tag color="volcano">疑似共享</Tag> : <Tag color="blue">行为正常</Tag>}
                  </Space>
                  <Button size="small" type="text" danger icon={<DisconnectOutlined />} onClick={() => revoke(row)}>
                    撤销
                  </Button>
                </div>

                <div className="rd-session-card__ip">
                  <EnvironmentOutlined />
                  <code>{row.lastIp || '暂无请求 IP'}</code>
                  <span className="rd-muted-sm">
                    IP {count(row.ipCount)} · 切换 {count(row.ipChanges)} 次
                  </span>
                </div>

                <div className="rd-session-card__foot">
                  <Tooltip title={`登录时间：${time(row.createdAt)}`}>
                    <span><ClockCircleOutlined /> 登录 {formatRelativeTime(row.createdAt)}</span>
                  </Tooltip>
                  <Tooltip title={row.lastSeenAt ? `最近请求：${time(row.lastSeenAt)}` : '尚无请求记录'}>
                    <span>活跃 {row.lastSeenAt ? formatRelativeTime(row.lastSeenAt) : '—'}</span>
                  </Tooltip>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前没有活跃登录会话" />
        )}
      </Spin>
    </div>
  );
}

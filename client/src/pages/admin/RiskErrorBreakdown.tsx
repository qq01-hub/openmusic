import { ClockCircleOutlined, WarningOutlined } from '@ant-design/icons';
import { Collapse, Empty, Space, Tag, Tooltip } from 'antd';
import { count, time, type AccountDetail, type AccountError } from './riskControlShared';
import { formatAuditIsoTime, formatExactAuditTime, formatRelativeTime } from './utils';

const OPERATIONS: Record<string, string> = {
  url: '播放地址',
  search: '音乐搜索',
  pic: '封面',
  lrc: '歌词',
  song: '歌曲信息',
  playlist: '歌单',
  search_playlist: '歌单搜索',
  fm: '推荐电台',
  source: '音源',
  media: '媒体代理',
  qr: '二维码',
  queue: '队列',
  rooms: '房间',
  favorites: '收藏',
  wechat: '微信代理',
  api: '其他接口',
};

const SOURCES: Record<string, string> = {
  netease: '网易云',
  tencent: 'QQ音乐',
  qq: 'QQ音乐',
  kugou: '酷狗',
  kuwo: '酷我',
  migu: '咪咕',
  bilibili: '哔哩哔哩',
  qishui: '汽水',
};

const renderOperation = (row: AccountError) => (
  <Space size={[4, 4]} wrap>
    {row.method && row.method !== 'OTHER' ? <Tag color="blue">{row.method}</Tag> : null}
    <Tag color="geekblue">{OPERATIONS[row.operation] || '其他接口'}</Tag>
    {row.source ? <Tag color="cyan">{SOURCES[row.source] || '其他音源'}</Tag> : null}
  </Space>
);

export default function RiskErrorBreakdown({ detail }: { detail: AccountDetail }) {
  const breakdown = detail.errorBreakdown;
  const groups = breakdown?.groups || [];
  const maxGroupCount = Math.max(1, ...groups.map((g) => g.count || 0));

  return (
    <div className="rd-glass-card">
      <div className="rd-card-header">
        <div>
          <h3><WarningOutlined style={{ color: '#ef4444' }} /> 业务错误聚合分析</h3>
          <p>仅统计已认证业务请求的 HTTP 错误，上游或配置错误不视为用户违规</p>
        </div>
        <Space size={6} wrap>
          <Tag color="error">已分类 {count(breakdown?.trackedTotal)} 次</Tag>
          <Tag>历史未分类 {count(breakdown?.legacyUnclassified ?? detail.errors)} 次</Tag>
          {breakdown?.sinceAt ? <Tag color="blue">自 {formatRelativeTime(breakdown.sinceAt)}</Tag> : null}
        </Space>
      </div>

      {groups.length > 0 ? (
        <div className="rd-err-grid">
          {groups.slice(0, 12).map((row) => {
            const pct = Math.max(6, Math.round((row.count / maxGroupCount) * 100));
            return (
              <div key={row.groupId} className="rd-err-card">
                <div className="rd-err-card__top">
                  <Space size={6} wrap>
                    <Tag color="error">{row.label}</Tag>
                    <Tag color={row.status >= 500 ? 'red' : row.status >= 400 ? 'orange' : 'default'}>
                      HTTP {row.status || '多种'}
                    </Tag>
                  </Space>
                  <div className="rd-err-card__counts">
                    <strong>{count(row.count)}</strong>
                    {row.today > 0 ? <Tag color="warning">今日 {count(row.today)}</Tag> : null}
                  </div>
                </div>
                <div className="rd-err-card__bar">
                  <span style={{ width: `${pct}%` }} />
                </div>
                <div className="rd-err-card__meta">
                  <div>
                    {renderOperation(row)}
                    <code className="rd-err-code">{row.code}</code>
                  </div>
                  <Tooltip title={time(row.lastSeenAt)}>
                    <span className="rd-muted-sm">{formatRelativeTime(row.lastSeenAt)}</span>
                  </Tooltip>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="暂无分类错误记录，新错误发生后将自动聚合至此"
        />
      )}

      {breakdown?.recent.length ? (
        <Collapse
          className="rd-subtle-collapse"
          style={{ marginTop: 14 }}
          items={[{
            key: 'recent-errors',
            label: `展开最近错误明细流（${count(breakdown.recent.length)} 条）`,
            children: (
              <div className="rd-stream">
                {breakdown.recent.slice(0, 30).map((row, idx) => {
                  const exactTime = formatExactAuditTime(row.at);
                  const exactTimeWithMs = formatExactAuditTime(row.at, { withMs: true });
                  const isoTime = formatAuditIsoTime(row.at);
                  return (
                    <div key={`${row.at}:${idx}`} className="rd-stream-item is-danger">
                      <div className="rd-stream-item__head">
                        <Space size={6} wrap>
                          <Tag color="error">{row.label}</Tag>
                          <Tag color={row.status >= 500 ? 'red' : 'orange'}>HTTP {row.status}</Tag>
                          {renderOperation(row)}
                          <code className="rd-err-code">{row.code}</code>
                        </Space>
                        <Tooltip title={isoTime ? `${exactTimeWithMs}（北京时间）· ${formatRelativeTime(row.at)}` : '未记录时间'}>
                          <time className="rd-stream-time" dateTime={isoTime}>
                            <ClockCircleOutlined /> {exactTime}
                          </time>
                        </Tooltip>
                      </div>
                    </div>
                  );
                })}
              </div>
            ),
          }]}
        />
      ) : null}
    </div>
  );
}

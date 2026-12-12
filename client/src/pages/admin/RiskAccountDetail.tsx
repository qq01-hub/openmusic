import { useMemo, useState } from 'react';
import {
  ClockCircleOutlined,
  CompassOutlined,
  CopyOutlined,
  DesktopOutlined,
  EnvironmentOutlined,
  GlobalOutlined,
  HomeOutlined,
  IdcardOutlined,
  LinkOutlined,
  MobileOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { Alert, App, Button, Collapse, Empty, Form, Input, Modal, Pagination, Segmented, Select, Space, Switch, Tabs, Tag, Tooltip } from 'antd';
import { HealthRing, MotionCard, StatusBeacon } from './AdminMotionPrimitives';
import RiskErrorBreakdown from './RiskErrorBreakdown';
import { MusicResponseSummary } from './RiskMusicResponses';
import RiskProfileOverview from './RiskProfileOverview';
import RiskSessions from './RiskSessions';
import {
  BLOCK_DURATION_OPTIONS,
  count,
  POLICY_LABELS,
  PROVIDERS,
  riskLabel,
  RiskSection,
  STATUS_OPTIONS,
  statusColor,
  statusLabel,
  time,
  type AccountDetail,
  type Decision,
  type Factor,
  type HumanChallengeState,
  type Policy,
} from './riskControlShared';
import { adminFetch, formatAuditIsoTime, formatExactAuditTime, formatRelativeTime } from './utils';

const SOCKET_EVENTS: Record<string, string> = {
  skip_song: '跳过歌曲', finish_song: '结束歌曲', set_room_fm_mode: '设置漫游模式',
  set_room_playlist_roaming: '设置歌单漫游', music_account_qr_create: '创建音乐账号二维码',
  music_account_qr_check: '检查音乐账号二维码', music_account_bind: '绑定音乐账号',
  send_chat: '发送聊天消息', recall_chat: '撤回聊天消息', toggle_chat_reaction: '切换聊天反应',
  add_song: '添加歌曲', remove_song: '移除歌曲', reorder_queue: '调整播放队列', shuffle_queue: '随机打乱播放队列',
  set_room_play_mode: '设置播放模式', set_room_audio_quality: '设置播放音质',
  adjust_room_lyrics: '调整歌词偏移', set_room_announcement: '设置房间公告',
  join_room: '进入房间', leave_room: '离开房间', disconnect: '断开连接',
  rename_user: '修改昵称', set_user_avatar: '设置头像', rename_room: '修改房间名',
  ack_error_report_solution: '确认问题处理结果', set_room_lock: '设置房间密码',
  apply_room_permanent: '申请常驻房间', cancel_room_permanent: '取消常驻申请',
  ack_room_permanent_decision: '确认常驻审核结果', set_room_qishui_proxy: '设置汽水代理',
  music_account_list: '查看音乐账号', music_account_set_shared: '设置会员共享',
  music_account_unbind: '解绑音乐账号', set_room_custom_cover: '设置房间封面',
  set_room_chat_history: '设置聊天历史可见性', set_room_chat_avatars: '设置聊天头像显示',
  set_room_hide_ip_location: '设置归属地显示', set_room_join_notice: '设置入房提醒',
  set_room_ai_settings: '设置房间助手与桌宠', set_room_playback_rate: '设置播放速度',
  set_room_max_admins: '设置管理员数量', set_room_song_request: '设置点歌规则',
  ban_room_song: '禁播歌曲', unban_room_song: '解除歌曲禁播',
  add_room_forbidden_word: '添加违禁词', remove_room_forbidden_word: '删除违禁词',
  set_room_member_tier: '设置贵宾标识', remove_room_member_tier: '移除贵宾标识',
  set_room_admin_self_manage_member_tier: '设置管理员贵宾自管理',
  set_room_member_settings: '设置成员规则', set_chat_mute: '设置聊天禁言',
  kick_user: '移出成员', transfer_owner: '转让房主', destroy_room: '解散房间',
  set_room_admin: '设置管理员', add_songs: '批量添加歌曲', clear_queue: '清空播放队列',
  report_playback_media: '同步播放音源', report_track_duration: '上报歌曲时长',
  request_jump: '申请插队', approve_jump: '同意插队', reject_jump: '拒绝插队',
  request_skip: '申请切歌', approve_skip: '同意切歌', reject_skip: '拒绝切歌',
  toggle_queue_like: '调整歌曲点赞', toggle_current_dislike: '调整当前歌曲踩票',
  share_song_to_chat: '分享歌曲到聊天', load_chat_history: '查看聊天历史',
  load_song_history: '查看播放历史', list_favorites: '查看收藏歌曲',
  list_favorite_categories: '查看收藏分类', create_favorite_category: '创建收藏分类',
  set_favorite_category: '设置歌曲收藏分类', rename_favorite_category: '重命名收藏分类',
  delete_favorite_category: '删除收藏分类', set_favorite: '调整歌曲收藏',
  create_favorite_share: '创建收藏分享', revoke_favorite_share: '撤销收藏分享',
  preview_favorite_share: '预览收藏分享', import_favorite_share: '导入分享收藏',
  import_favorites: '批量导入收藏', toggle_play: '切换播放或暂停', seek: '调整播放进度',
};

const OPERATIONS: Record<string, string> = {
  search: '音乐搜索', url: '播放地址', lrc: '歌词', pic: '封面', playlist: '歌单', song: '歌曲信息',
  search_playlist: '歌单搜索', fm: '推荐电台', source: '音源', media: '媒体代理', qr: '二维码', queue: '队列',
  api: '其他接口', socket: '实时操作', music: '其他音乐请求',
};

function summarizeUserAgent(ua: string): { label: string; kind: 'mobile' | 'desktop' | 'bot' } {
  const raw = String(ua || '').trim();
  if (!raw) return { label: '未知客户端', kind: 'desktop' };
  const lower = raw.toLowerCase();
  if (/curl|wget|python|scrapy|headless|playwright|puppeteer|node-fetch|axios|go-http/i.test(lower)) {
    return { label: '脚本 / 自动化客户端', kind: 'bot' };
  }
  const os = /iphone|ipad|ios/i.test(lower)
    ? 'iOS'
    : /android/i.test(lower)
      ? 'Android'
      : /windows/i.test(lower)
        ? 'Windows'
        : /mac os x|macintosh/i.test(lower)
          ? 'macOS'
          : /linux/i.test(lower)
            ? 'Linux'
            : '未知系统';
  const browser = /edg\//i.test(lower)
    ? 'Edge'
    : /chrome\//i.test(lower) && !/edg\//i.test(lower)
      ? 'Chrome'
      : /firefox\//i.test(lower)
        ? 'Firefox'
        : /safari\//i.test(lower) && !/chrome\//i.test(lower)
          ? 'Safari'
          : /openmusic/i.test(lower)
            ? 'OpenMusic App'
            : '浏览器';
  return {
    label: `${browser} · ${os}`,
    kind: os === 'iOS' || os === 'Android' ? 'mobile' : 'desktop',
  };
}

function factorPercent(row: Factor): number {
  if (['musicWithoutContext', 'roomHopping', 'highErrorRate', 'musicOnlyBurst', 'toolClientBurst', 'urlHarvesting'].includes(row.id)) {
    return row.value ? 100 : 0;
  }
  const threshold = Number(row.threshold || 0);
  if (threshold <= 0) return row.points > 0 ? 100 : 0;
  return Math.max(0, Math.min(100, Math.round((Number(row.value || 0) / threshold) * 100)));
}

export default function RiskAccountDetail({
  detail,
  saving,
  onOpenAccount,
  onOpenRoom,
  onOpenIp,
  onSaveDecision,
  onResetRisk,
  onHumanChallengeChange,
  onDeleteAccount,
}: {
  detail: AccountDetail;
  saving: boolean;
  onOpenRoom: (id: string) => void;
  onOpenIp: (ip: string) => void;
  onOpenAccount: (id: string) => void;
  onSaveDecision: (values: Decision) => Promise<void>;
  onResetRisk: (id: string, reason: string) => Promise<void>;
  onHumanChallengeChange: (id: string, state: HumanChallengeState) => void;
  onDeleteAccount: (id: string, confirmation: string, reason: string) => Promise<void>;
}) {
  const { modal, message } = App.useApp();
  const [human, setHuman] = useState(detail.humanChallenge);
  const [humanSaving, setHumanSaving] = useState(false);
  const [humanForm] = Form.useForm<{ reason: string }>();
  const [activeTab, setActiveTab] = useState('overview');
  const [recordView, setRecordView] = useState<'identity' | 'rooms' | 'network'>('identity');
  const [matchedOnly, setMatchedOnly] = useState(true);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetReason, setResetReason] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteForm] = Form.useForm<{ confirmation: string; reason: string }>();
  const [operationFilter, setOperationFilter] = useState('');
  const [requestPage, setRequestPage] = useState(1);
  const [requestPageSize, setRequestPageSize] = useState(8);
  const [roomsPage, setRoomsPage] = useState(1);
  const [loginsPage, setLoginsPage] = useState(1);
  const [ipReqPage, setIpReqPage] = useState(1);

  const confirmHumanAction = (force: boolean, reason: string) => {
    modal.confirm({
      title: force ? '向该账户发送一次人机验证？' : human?.bypass ? '确认撤销验证码放行？' : '确认长期放行此账户的异常访问验证码？',
      content: force ? '在线用户将立即收到验证，离线用户将在下次访问时验证' : '此操作不会改变账户封禁状态或配额',
      onOk: async () => {
        setHumanSaving(true);
        try {
          const next = await adminFetch<HumanChallengeState & { created?: boolean }>(
            `/api/admin/risk/accounts/${encodeURIComponent(detail.id)}/human-challenge`,
            {
              method: force ? 'POST' : 'PUT',
              body: JSON.stringify(force ? { reason } : { reason, bypass: !human?.bypass }),
            },
          );
          setHuman(next);
          onHumanChallengeChange(detail.id, next);
          message.success(force ? next.created ? '已发起一次人机验证' : '该账户已有待验证轮次' : '验证码放行状态已更新');
        } catch (error) {
          message.error(error instanceof Error ? error.message : '操作失败');
          throw error;
        } finally {
          setHumanSaving(false);
        }
      },
    });
  };

  const requestRows = useMemo(() => {
    const evidence = new Map((detail.requestEvents || []).map((event) => [event.id, event]));
    for (const response of detail.musicResponses || []) {
      if (!evidence.has(response.requestId)) {
        evidence.set(response.requestId, {
          id: response.requestId,
          at: response.at,
          ip: response.ip,
          kind: 'music',
          operation: response.operation,
          response,
        });
      }
    }
    return [...evidence.values()]
      .filter((event) => Boolean(event.response))
      .sort((a, b) => b.at - a.at)
      .filter((event) => !operationFilter || (operationFilter === 'socket' ? event.kind === 'socket' : event.operation === operationFilter));
  }, [detail.musicResponses, detail.requestEvents, operationFilter]);

  const changeOperation = (value: string) => {
    setOperationFilter(value);
    setRequestPage(1);
  };

  const inspect = (tab: string, operation = '') => {
    changeOperation(operation);
    if (tab === 'identity' || tab === 'rooms' || tab === 'network') {
      setRecordView(tab);
      setActiveTab('records');
    } else {
      setActiveTab(tab === 'requests' ? 'overview' : tab);
    }
  };

  const confirmDecision = (values: Decision) => {
    const durationLabel = values.status === 'blocked'
      ? (BLOCK_DURATION_OPTIONS.find((option) => option.value === (values.durationMinutes || 0))?.label || `临时限制 ${values.durationMinutes} 分钟`)
      : '';
    modal.confirm({
      title: `确认将账户设为「${statusLabel(values.status)}」？`,
      content: (
        <div className="risk-wrap">
          <p>{detail.displayName || detail.id}</p>
          {durationLabel && <p>限制方式：{durationLabel}</p>}
          <p>{values.reason}</p>
          <p>{values.status === 'watch' ? '关注状态会将该账户的音乐与取链配额减半，并把异常人机验证触发阈值降至 45 分' : values.status === 'blocked' ? '限制访问会阻断敏感接口与续传，到期后临时限制将自动恢复正常' : '恢复正常后将解除限制并恢复标准配额'}</p>
        </div>
      ),
      okText: '确认保存',
      cancelText: '返回检查',
      okButtonProps: { danger: values.status === 'blocked' },
      onOk: () => onSaveDecision({ ...values, durationMinutes: values.status === 'blocked' ? (values.durationMinutes || 0) : 0 }),
    });
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      message.success(`已复制${label}`);
    } catch {
      message.error('复制失败');
    }
  };

  const scoreTone = detail.score >= 60 ? 'danger' : detail.score >= 30 ? 'warning' : 'healthy';
  const statusTone = detail.status === 'blocked' ? 'danger' : detail.status === 'watch' ? 'warning' : 'healthy';
  const avatarInitial = (detail.displayName || detail.nickname || detail.email || 'U').slice(0, 1).toUpperCase();

  const sortedFactors = useMemo(
    () => [...(detail.factors || [])]
      .filter((factor) => !matchedOnly || factor.matched || factor.points > 0)
      .sort((a, b) => b.points - a.points || Number(Boolean(b.matched)) - Number(Boolean(a.matched))),
    [detail.factors, matchedOnly],
  );

  const pagedRequests = requestRows.slice((requestPage - 1) * requestPageSize, requestPage * requestPageSize);
  const ipRequests = detail.ipRequests || [];
  const pagedIpRequests = ipRequests.slice((ipReqPage - 1) * 6, ipReqPage * 6);
  const rooms = detail.rooms || [];
  const pagedRooms = rooms.slice((roomsPage - 1) * 8, roomsPage * 8);
  const logins = detail.logins || [];
  const pagedLogins = logins.slice((loginsPage - 1) * 8, loginsPage * 8);

  /* ========== Tab 1: 行为洞察与证据 ========== */
  const behaviorTab = (
    <div className="risk-tab-content">
      <RiskProfileOverview detail={detail} onInspect={inspect} onOpenRoom={onOpenRoom} onOpenIp={onOpenIp} />

      {/* IP 来源分布卡片网 */}
      <MotionCard className="rd-glass-card" delay={0.08}>
        <div className="rd-card-header">
          <div>
            <h3>来源 IP 流量分布</h3>
            <p>近 90 天活跃 IP 请求构成（紫=音乐 · 蓝=实时 · 青=封面 · 灰=其他），点击 IP 可按全站同源检索</p>
          </div>
          <Space size={6} wrap>
            <Tag color="cyan">歌曲 IP {count(detail.musicIpCount)} 个</Tag>
            <Tag color={(detail.musicIpChanges || 0) >= 10 ? 'orange' : 'blue'}>
              10分钟切换 {count(detail.musicIpChanges)} 次
            </Tag>
          </Space>
        </div>
        {ipRequests.length > 0 ? (
          <>
            <div className="rd-ip-grid">
              {pagedIpRequests.map((item) => {
                const total = Math.max(1, item.total);
                const mPct = Math.round((item.music / total) * 100);
                const sPct = Math.round((item.socket / total) * 100);
                const iPct = Math.round((item.image / total) * 100);
                const aPct = Math.max(0, 100 - mPct - sPct - iPct);
                return (
                  <div key={item.ip} className="rd-ip-card">
                    <div className="rd-ip-card__top">
                      {item.ip === 'unknown' ? (
                        <Tag>未记录 IP</Tag>
                      ) : (
                        <button type="button" className="rd-ip-pill" onClick={() => onOpenIp(item.ip)}>
                          <EnvironmentOutlined />
                          <span>{item.ip}</span>
                        </button>
                      )}
                      <strong className="rd-ip-card__total">{count(item.total)}</strong>
                    </div>
                    <div className="rd-mini-stack-bar" aria-hidden="true">
                      <span style={{ width: `${mPct}%`, background: '#7c3aed' }} />
                      <span style={{ width: `${sPct}%`, background: '#2563eb' }} />
                      <span style={{ width: `${iPct}%`, background: '#06b6d4' }} />
                      <span style={{ width: `${aPct}%`, background: '#94a3b8' }} />
                    </div>
                    <div className="rd-ip-card__meta">
                      <span>歌 {count(item.music)} · 实时 {count(item.socket)} · 图 {count(item.image)}</span>
                      <Tooltip title={time(item.lastSeenAt)}>
                        <span>{formatRelativeTime(item.lastSeenAt)}</span>
                      </Tooltip>
                    </div>
                  </div>
                );
              })}
            </div>
            {ipRequests.length > 6 ? (
              <div className="rd-pager">
                <Pagination
                  size="small"
                  current={ipReqPage}
                  pageSize={6}
                  total={ipRequests.length}
                  onChange={setIpReqPage}
                  showSizeChanger={false}
                  showTotal={(t) => `共 ${count(t)} 个来源 IP`}
                />
              </div>
            ) : null}
          </>
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无按 IP 分组的请求样本" />
        )}
      </MotionCard>

      {/* 请求与响应实时证据时间流 */}
      <MotionCard className="rd-glass-card" delay={0.12}>
        <div className="rd-card-header">
          <div>
            <h3>请求与响应证据流</h3>
            <p>按时间倒序展示已采集执行结果的业务请求（北京时间），左色带标示响应结果</p>
          </div>
          <Space size={8} wrap>
            <Select
              aria-label="筛选请求操作"
              size="small"
              value={operationFilter}
              style={{ width: 148 }}
              onChange={changeOperation}
              options={[{ value: '', label: '全部操作' }, ...Object.entries(OPERATIONS).map(([value, label]) => ({ value, label }))]}
            />
            <Tag color="blue" style={{ margin: 0 }}>{count(requestRows.length)} 条留存</Tag>
          </Space>
        </div>

        {pagedRequests.length > 0 ? (
          <>
            <div className="rd-stream">
              {pagedRequests.map((row) => {
                const outcome = row.response?.outcome || 'ok';
                const tone = outcome === 'failed' || outcome === 'aborted'
                  ? 'is-danger'
                  : outcome === 'empty' || outcome === 'substituted'
                    ? 'is-warn'
                    : 'is-ok';
                const opLabel = row.kind === 'socket'
                  ? SOCKET_EVENTS[row.event || ''] || '历史实时操作'
                  : OPERATIONS[row.operation] || '其他请求';
                const exactTime = formatExactAuditTime(row.at);
                const exactTimeWithMs = formatExactAuditTime(row.at, { withMs: true });
                const isoTime = formatAuditIsoTime(row.at);
                return (
                  <div key={row.id} className={`rd-stream-item ${tone}`}>
                    <div className="rd-stream-item__head">
                      <Space size={6} wrap>
                        <Tag color={row.kind === 'socket' ? 'geekblue' : 'purple'}>{opLabel}</Tag>
                        {row.ip ? (
                          <button type="button" className="rd-ip-inline" onClick={() => onOpenIp(row.ip)}>
                            {row.ip}
                          </button>
                        ) : null}
                      </Space>
                      <Tooltip title={isoTime ? `${exactTimeWithMs}（北京时间）· ${formatRelativeTime(row.at)}` : '未记录时间'}>
                        <time className="rd-stream-time" dateTime={isoTime}>
                          <ClockCircleOutlined /> {exactTime}
                        </time>
                      </Tooltip>
                    </div>
                    <div className="rd-stream-item__body">
                      <MusicResponseSummary response={row.response} responses={detail.musicResponses} />
                    </div>
                  </div>
                );
              })}
            </div>
            {requestRows.length > requestPageSize ? (
              <div className="rd-pager">
                <Pagination
                  size="small"
                  current={Math.min(requestPage, Math.max(1, Math.ceil(requestRows.length / requestPageSize)))}
                  pageSize={requestPageSize}
                  total={requestRows.length}
                  showSizeChanger
                  pageSizeOptions={[8, 16, 32]}
                  showTotal={(t) => `已留存 ${count(t)} 条`}
                  onChange={(p, s) => {
                    setRequestPage(s === requestPageSize ? p : 1);
                    setRequestPageSize(s);
                  }}
                />
              </div>
            ) : null}
          </>
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前筛选下暂无请求响应证据" />
        )}
      </MotionCard>

      {/* 错误分析（已升级卡片化组件） */}
      <RiskErrorBreakdown detail={detail} />

      {/* 全局配额对照 + 旧口径备查 */}
      <Collapse
        className="rd-subtle-collapse"
        items={[
          {
            key: 'quota',
            label: '全局请求配额对照',
            children: (
              <div className="rd-quota-grid">
                {(Object.keys(POLICY_LABELS) as (keyof Policy)[]).map((key) => (
                  <div key={key} className="rd-quota-item">
                    <span>{POLICY_LABELS[key]}</span>
                    <strong>{count(detail.policy?.[key])}</strong>
                  </div>
                ))}
              </div>
            ),
          },
          ...(detail.legacyDays?.length
            ? [{
                key: 'legacy',
                label: `升级前旧口径统计（${detail.legacyDays.length} 天）`,
                children: (
                  <div className="rd-legacy-list">
                    <Alert type="info" showIcon title="旧统计以原 UTC 日分桶保留，以下仅换算区间，不与新自然日混同" />
                    <div className="rd-ip-grid">
                      {detail.legacyDays.map((day) => (
                        <div key={day.date} className="rd-ip-card">
                          <div className="rd-ip-card__top">
                            <Tag>{day.date}</Tag>
                            <strong>{count(day.requests)} 请求</strong>
                          </div>
                          <div className="rd-ip-card__meta">
                            <span>音乐 {count(day.music)}</span>
                            <span>拒绝 {count(day.denied)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ),
              }]
            : []),
        ]}
      />
    </div>
  );

  /* ========== Tab 2: 身份与足迹 ========== */
  const recordsTab = (
    <div className="risk-tab-content">
      <div className="rd-subnav-bar">
        <Segmented
          value={recordView}
          onChange={(val) => setRecordView(val as 'identity' | 'rooms' | 'network')}
          options={[
            { value: 'identity', label: `身份与规则 (${detail.factors?.length || 0})` },
            { value: 'rooms', label: `房间与昵称 (${rooms.length})` },
            { value: 'network', label: `会话与网络 (${logins.length})` },
          ]}
        />
      </div>

      {recordView === 'identity' ? (
        <div className="risk-tab-content">
          {/* Bento 双栏档案卡 */}
          <div className="rd-bento-2col">
            <div className="rd-glass-card">
              <div className="rd-card-header">
                <div>
                  <h3><IdcardOutlined /> 身份凭证档案</h3>
                  <p>来自服务端账户主记录</p>
                </div>
              </div>
              <div className="rd-kv-list">
                <div className="rd-kv-row">
                  <span>账户 ID</span>
                  <button type="button" className="rd-copy-code" onClick={() => void copyText(detail.id, '账户 ID')}>
                    <code>{detail.id}</code>
                    <CopyOutlined />
                  </button>
                </div>
                <div className="rd-kv-row">
                  <span>账户名称</span>
                  <strong>{detail.displayName || '未记录'}</strong>
                </div>
                <div className="rd-kv-row">
                  <span>房间昵称</span>
                  <strong>{detail.nickname || '未记录'}</strong>
                </div>
                <div className="rd-kv-row">
                  <span>绑定邮箱</span>
                  <Space size={6}>
                    <span>{detail.email || '未绑定'}</span>
                    {detail.email ? (
                      <Tag color={detail.emailVerified ? 'success' : 'warning'} style={{ margin: 0 }}>
                        {detail.emailVerified ? '已验证' : '待验证'}
                      </Tag>
                    ) : null}
                  </Space>
                </div>
                <div className="rd-kv-row">
                  <span>密码状态</span>
                  <Tag color={detail.identityAvailable && detail.hasPassword ? 'blue' : 'default'} style={{ margin: 0 }}>
                    {detail.identityAvailable ? (detail.hasPassword ? '已设密码' : '无密码 / 第三方') : '待补全'}
                  </Tag>
                </div>
                <div className="rd-kv-row">
                  <span>房间身份 ID</span>
                  <code>{detail.roomUserId || '未记录'}</code>
                </div>
                <div className="rd-kv-row">
                  <span>注册时间 / IP</span>
                  <span>
                    {time(detail.createdAt)}
                    {detail.registrationIp ? <> · <code>{detail.registrationIp}</code></> : null}
                  </span>
                </div>
              </div>
            </div>

            <div className="rd-glass-card">
              <div className="rd-card-header">
                <div>
                  <h3><CompassOutlined /> 行为与链路情报</h3>
                  <p>累计活动、网络路由与人机验证状态</p>
                </div>
              </div>
              <div className="rd-kv-list">
                <div className="rd-kv-row">
                  <span>网络链路</span>
                  <Space size={6}>
                    <Tag color={detail.lastNetworkRoute === 'trusted_proxy' ? 'blue' : 'default'} style={{ margin: 0 }}>
                      {detail.lastNetworkRoute === 'trusted_proxy' ? '可信代理链路' : detail.lastNetworkRoute === 'direct' ? '直连 / 未信任代理' : '未采集'}
                    </Tag>
                    {detail.daily.untrustedForwarded > 0 ? <Tag color="orange">忽略转发 {count(detail.daily.untrustedForwarded)}</Tag> : null}
                  </Space>
                </div>
                <div className="rd-kv-row">
                  <span>人机校验</span>
                  <Tag color={detail.lastHumanVerifiedAt ? 'success' : 'default'} style={{ margin: 0 }}>
                    {detail.lastHumanVerifiedAt ? `已通过 · ${formatRelativeTime(detail.lastHumanVerifiedAt)}` : '无验证记录'}
                  </Tag>
                </div>
                <div className="rd-kv-row">
                  <span>历史累计请求</span>
                  <strong>{count(detail.requests)} 总 · {count(detail.musicRequests)} 音乐 · {count(detail.loginCount)} 登录</strong>
                </div>
                <div className="rd-kv-row">
                  <span>历史异常统计</span>
                  <span>拒绝 <b>{count(detail.denied)}</b> · 错误 <b>{count(detail.errors)}</b></span>
                </div>
                <div className="rd-kv-row">
                  <span>同 IP 关联账户</span>
                  <Tag color={detail.sharedAccounts > 0 ? 'warning' : 'default'} style={{ margin: 0 }}>
                    {count(detail.sharedAccounts)} 个关联账户
                  </Tag>
                </div>
                <div className="rd-kv-row">
                  <span>首次 / 最近活动</span>
                  <span>{formatRelativeTime(detail.firstSeenAt)} → <b>{formatRelativeTime(detail.lastSeenAt)}</b></span>
                </div>
                <div className="rd-kv-row">
                  <span>最近登录 / 评分采样</span>
                  <span>{formatRelativeTime(detail.lastLoginAt)} · {formatRelativeTime(detail.scoredAt)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* 第三方绑定账号卡片网 */}
          <div className="rd-glass-card">
            <div className="rd-card-header">
              <div>
                <h3><LinkOutlined /> 已绑定登录方式</h3>
                <p>仅展示平台名称、用户名与脱敏标识，不暴露原始凭据</p>
              </div>
              <Tag color="blue">{detail.identities?.length || 0} 项</Tag>
            </div>
            {detail.identities?.length ? (
              <div className="rd-identity-grid">
                {detail.identities.map((ident) => (
                  <div key={ident.provider} className="rd-identity-card">
                    <div className="rd-identity-card__top">
                      <Tag color="geekblue">{PROVIDERS[ident.provider] || ident.provider}</Tag>
                      <span className="rd-muted-sm">{formatRelativeTime(ident.linkedAt)}</span>
                    </div>
                    <strong>{ident.username || '未记录用户名'}</strong>
                    <code>{ident.subjectHint || '—'}</code>
                  </div>
                ))}
              </div>
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无第三方绑定账号" />
            )}
          </div>

          {/* 完整风险规则诊断卡片矩阵 */}
          <div className="rd-glass-card">
            <div className="rd-card-header">
              <div>
                <h3><SafetyCertificateOutlined /> 风险规则诊断矩阵</h3>
                <p>每张规则卡呈现统计窗口、观测值与阈值对照及实际贡献分</p>
              </div>
              <label className="risk-auto-refresh">
                <Switch size="small" checked={matchedOnly} onChange={setMatchedOnly} />
                仅看命中
              </label>
            </div>
            {sortedFactors.length > 0 ? (
              <div className="rd-factor-grid">
                {sortedFactors.map((row) => {
                  const pct = factorPercent(row);
                  const isCombo = ['musicWithoutContext', 'roomHopping', 'highErrorRate', 'musicOnlyBurst', 'toolClientBurst', 'urlHarvesting'].includes(row.id);
                  const valText = isCombo
                    ? (row.value ? '满足组合条件' : '未满足')
                    : `${count(row.value)}${['operationConcentration', 'emptyResponseRate'].includes(row.id) ? '%' : ''}`;
                  return (
                    <div
                      key={row.id}
                      className={`rd-factor-card ${row.points >= 25 ? 'is-severe' : row.points > 0 ? 'is-warn' : row.matched ? 'is-clue' : 'is-neutral'}`}
                    >
                      <div className="rd-factor-card__top">
                        <div className="rd-factor-card__title">
                          <Tag color="geekblue">{row.category || '规则'}</Tag>
                          <strong>{row.label}</strong>
                        </div>
                        {row.points > 0 ? (
                          <Tag color={row.points >= 25 ? 'red' : 'orange'} className="rd-factor-score">+{row.points} 分</Tag>
                        ) : (
                          <Tag color={row.matched ? 'gold' : 'default'}>{row.matched ? '线索' : '未命中'}</Tag>
                        )}
                      </div>
                      <div className="rd-factor-card__bar">
                        <span style={{ width: `${pct}%` }} />
                      </div>
                      <div className="rd-factor-card__meta">
                        <span>{row.window || '历史未记录'}</span>
                        <span>
                          观测 <b>{valText}</b>
                          {row.threshold !== undefined ? <> · 阈值 ≥ {count(row.threshold)}</> : null}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={matchedOnly ? '当前无命中风险规则（关闭右上角「仅看命中」可查看完整规则基线）' : '暂无风险规则'}
              />
            )}
          </div>
        </div>
      ) : null}

      {recordView === 'rooms' ? (
        <div className="risk-tab-content">
          <div className="rd-glass-card">
            <div className="rd-card-header">
              <div>
                <h3><HomeOutlined /> 房间访问足迹</h3>
                <p>近 90 天最多留存 200 个确认进入的房间，点击房间名可直达房间管理定位</p>
              </div>
              <Tag color="blue">{count(rooms.length)} 个房间</Tag>
            </div>
            {pagedRooms.length > 0 ? (
              <>
                <div className="rd-room-grid">
                  {pagedRooms.map((room) => (
                    <div key={room.roomId} className="rd-room-card">
                      <div className="rd-room-card__top">
                        <button type="button" className="rd-room-link" onClick={() => onOpenRoom(room.roomId)}>
                          <strong>{room.roomName || '未命名房间'}</strong>
                          <code>{room.roomId}</code>
                        </button>
                        <Tag color={room.readOnly ? 'default' : 'success'} style={{ margin: 0 }}>
                          {room.readOnly ? '只读' : '普通'}
                        </Tag>
                      </div>
                      <div className="rd-room-card__mid">
                        <span className="rd-room-joins"><b>{count(room.joins)}</b> 次入房</span>
                        {room.nickname ? <Tag color="blue" icon={<UserOutlined />}>{room.nickname}</Tag> : null}
                        {room.ip ? (
                          <button type="button" className="rd-ip-inline" onClick={() => onOpenIp(room.ip)}>
                            {room.ip}
                          </button>
                        ) : null}
                      </div>
                      <div className="rd-room-card__foot">
                        <span>首次 {formatRelativeTime(room.firstSeenAt)}</span>
                        <Tooltip title={time(room.lastSeenAt)}>
                          <span>最近 {formatRelativeTime(room.lastSeenAt)}</span>
                        </Tooltip>
                      </div>
                    </div>
                  ))}
                </div>
                {rooms.length > 8 ? (
                  <div className="rd-pager">
                    <Pagination
                      size="small"
                      current={roomsPage}
                      pageSize={8}
                      total={rooms.length}
                      onChange={setRoomsPage}
                      showSizeChanger={false}
                      showTotal={(t) => `共 ${count(t)} 个房间`}
                    />
                  </div>
                ) : null}
              </>
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无入房足迹记录" />
            )}
          </div>

          <div className="rd-glass-card">
            <div className="rd-card-header">
              <div>
                <h3><UserOutlined /> 历史使用昵称</h3>
                <p>近 90 天最多留存 20 个曾用昵称（悬浮查看最近使用时间）</p>
              </div>
            </div>
            {detail.nicknames?.length ? (
              <div className="rd-pill-cloud">
                {detail.nicknames.map((item) => (
                  <Tooltip key={item.name} title={`最近使用：${time(item.lastSeenAt)}`}>
                    <div className="rd-nick-pill">
                      <strong>{item.name}</strong>
                      <span>{formatRelativeTime(item.lastSeenAt)}</span>
                    </div>
                  </Tooltip>
                ))}
              </div>
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无历史昵称记录" />
            )}
          </div>
        </div>
      ) : null}

      {recordView === 'network' ? (
        <div className="risk-tab-content">
          <RiskSessions key={detail.id} accountId={detail.id} />

          {/* 登录历史垂直时间轴 */}
          <div className="rd-glass-card">
            <div className="rd-card-header">
              <div>
                <h3><ClockCircleOutlined /> 登录历史轨迹</h3>
                <p>近 90 天最多保留 100 条成功登录记录</p>
              </div>
              <Tag color="blue">{count(logins.length)} 条</Tag>
            </div>
            {pagedLogins.length > 0 ? (
              <>
                <div className="rd-timeline">
                  {pagedLogins.map((row, idx) => {
                    const ua = summarizeUserAgent(row.userAgent);
                    return (
                      <div key={`${row.at}:${idx}`} className="rd-timeline-item">
                        <span className="rd-timeline-dot" />
                        <div className="rd-timeline-card">
                          <div className="rd-timeline-card__top">
                            <Space size={6} wrap>
                              <Tag color="geekblue">{PROVIDERS[row.method] || row.method}</Tag>
                              {row.ip ? (
                                <button type="button" className="rd-ip-inline" onClick={() => onOpenIp(row.ip)}>
                                  <EnvironmentOutlined /> {row.ip}
                                </button>
                              ) : <Tag>未记录 IP</Tag>}
                              <Tag color={ua.kind === 'bot' ? 'red' : 'default'}>
                                {ua.kind === 'mobile' ? <MobileOutlined /> : ua.kind === 'bot' ? <RobotOutlined /> : <DesktopOutlined />}
                                {' '}{ua.label}
                              </Tag>
                            </Space>
                            <Tooltip title={time(row.at)}>
                              <span className="rd-muted-sm">{formatRelativeTime(row.at)}</span>
                            </Tooltip>
                          </div>
                          {row.userAgent ? (
                            <Tooltip title={row.userAgent}>
                              <div className="rd-ua-line">{row.userAgent}</div>
                            </Tooltip>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {logins.length > 8 ? (
                  <div className="rd-pager">
                    <Pagination
                      size="small"
                      current={loginsPage}
                      pageSize={8}
                      total={logins.length}
                      onChange={setLoginsPage}
                      showSizeChanger={false}
                      showTotal={(t) => `共 ${count(t)} 条登录记录`}
                    />
                  </div>
                ) : null}
              </>
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无登录历史" />
            )}
          </div>

          {/* 历史 IP 胶囊网 + 同 IP 关联账户 */}
          <div className="rd-bento-2col">
            <div className="rd-glass-card">
              <div className="rd-card-header">
                <div>
                  <h3><GlobalOutlined /> 历史访问 IP</h3>
                  <p>点击任意 IP 可筛选同 IP 账户</p>
                </div>
                <Tag color="cyan">{detail.ips?.length || 0} 个</Tag>
              </div>
              {detail.ips?.length ? (
                <div className="rd-pill-cloud">
                  {detail.ips.slice(0, 30).map((item) => (
                    <Tooltip key={item.ip} title={`最近使用：${time(item.lastSeenAt)}`}>
                      <button type="button" className="rd-ip-pill" onClick={() => onOpenIp(item.ip)}>
                        <EnvironmentOutlined />
                        <span>{item.ip}</span>
                        <small>{formatRelativeTime(item.lastSeenAt)}</small>
                      </button>
                    </Tooltip>
                  ))}
                </div>
              ) : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无历史 IP" />
              )}
            </div>

            <div className="rd-glass-card">
              <div className="rd-card-header">
                <div>
                  <h3><TeamOutlined /> 同 IP 关联账户</h3>
                  <p>同出口 IP 不代表同一人，点击可直接切换查看画像</p>
                </div>
                <Tag color={detail.relatedAccounts?.length ? 'orange' : 'default'}>
                  {detail.relatedAccounts?.length || 0} 个
                </Tag>
              </div>
              {detail.relatedAccounts?.length ? (
                <div className="rd-pill-cloud">
                  {detail.relatedAccounts.map((id) => (
                    <button key={id} type="button" className="rd-acct-pill" onClick={() => onOpenAccount(id)}>
                      <UserOutlined />
                      <code>{id}</code>
                      <span>→</span>
                    </button>
                  ))}
                </div>
              ) : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无同 IP 关联账户" />
              )}
            </div>
          </div>

          {/* 客户端特征历史卡片 */}
          <div className="rd-glass-card">
            <div className="rd-card-header">
              <div>
                <h3><DesktopOutlined /> 客户端声明特征</h3>
                <p>来自 HTTP User-Agent 声明，仅作核查参考</p>
              </div>
              <Tag>{detail.clients?.length || 0} 种</Tag>
            </div>
            {detail.clients?.length ? (
              <div className="rd-client-list">
                {detail.clients.slice(0, 16).map((item) => {
                  const ua = summarizeUserAgent(item.userAgent);
                  return (
                    <div key={item.userAgent} className={`rd-client-row ${ua.kind === 'bot' ? 'is-bot' : ''}`}>
                      <div className="rd-client-row__top">
                        <Tag color={ua.kind === 'bot' ? 'error' : ua.kind === 'mobile' ? 'cyan' : 'blue'}>
                          {ua.kind === 'mobile' ? <MobileOutlined /> : ua.kind === 'bot' ? <RobotOutlined /> : <DesktopOutlined />}
                          {' '}{ua.label}
                        </Tag>
                        <Tooltip title={time(item.lastSeenAt)}>
                          <span className="rd-muted-sm">{formatRelativeTime(item.lastSeenAt)}</span>
                        </Tooltip>
                      </div>
                      <div className="rd-ua-line">{item.userAgent}</div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无客户端特征历史" />
            )}
          </div>
        </div>
      ) : null}
    </div>
  );

  /* ========== Tab 3: 复核处置 ========== */
  const decisionTab = (
    <div className="risk-tab-content risk-decision-tab">
      <div className="risk-decision-grid">
        <RiskSection title="账户标记与处置" description="所有变更需要填写原因并确认，风险分只排序和提示，不自动封禁">
          <div className="risk-decision-current">
            <span>当前账户状态</span>
            <Space size={[6, 4]} wrap>
              <Tag color={statusColor(detail.status)}>{statusLabel(detail.status)}</Tag>
              {detail.status === 'blocked' && Number(detail.blockedUntil || 0) > 0 && (
                <Tag color="volcano">到期 {time(Number(detail.blockedUntil))}</Tag>
              )}
            </Space>
          </div>
          <Form<Decision>
            initialValues={{ status: detail.status, durationMinutes: 0, tags: detail.tags, note: detail.note, reason: '' }}
            layout="vertical"
            onFinish={confirmDecision}
            disabled={saving || humanSaving || Boolean(detail.deletedAt)}
          >
            <Form.Item name="status" label="处置后状态" rules={[{ required: true }]}>
              <Select options={STATUS_OPTIONS} />
            </Form.Item>
            <Form.Item noStyle shouldUpdate={(prev, next) => prev.status !== next.status}>
              {({ getFieldValue }) => getFieldValue('status') === 'blocked' ? (
                <Form.Item name="durationMinutes" label="限制时长" extra="支持临时冷却封禁，到期后自动恢复为正常状态">
                  <Select options={BLOCK_DURATION_OPTIONS} />
                </Form.Item>
              ) : null}
            </Form.Item>
            <Form.Item
              name="tags"
              label="风险标签"
              extra="最多 10 个，每个最多 24 字"
              rules={[{
                validator: (_, values: string[]) => (
                  values?.length > 10 || values?.some((value) => value.length > 24)
                    ? Promise.reject(new Error('标签最多 10 个，每个最多 24 字'))
                    : Promise.resolve()
                ),
              }]}
            >
              <Select mode="tags" tokenSeparators={['，', ',']} maxCount={10} placeholder="输入标签后按回车" />
            </Form.Item>
            <Form.Item name="note" label="内部备注" rules={[{ max: 500 }]}>
              <Input.TextArea rows={3} maxLength={500} showCount placeholder="记录核查线索和后续处理建议" />
            </Form.Item>
            <Form.Item name="reason" label="本次处置原因" rules={[{ required: true, whitespace: true, message: '请填写可追溯的处置原因' }, { max: 200 }]}>
              <Input.TextArea rows={2} maxLength={200} showCount placeholder="说明此次状态或标记调整的依据" />
            </Form.Item>
            <div className="risk-decision-actions">
              <span className="risk-muted">保存前需再次确认</span>
              <Button type="primary" htmlType="submit" loading={saving}>复核并保存处置</Button>
            </div>
          </Form>
        </RiskSection>

        <RiskSection title="异常访问人机验证" description="管理员放行长期有效，直至撤销">
          <p className="risk-decision-explanation">手动发送可跳过自动验证的冷却时间和每日上限，已长期放行的账户需先撤销放行</p>
          {human ? (
            <div className="rd-kv-list rd-kv-list--compact">
              <div className="rd-kv-row">
                <span>当前状态</span>
                <Tag color={human.bypass ? 'success' : human.pending ? 'warning' : 'blue'} style={{ margin: 0 }}>
                  {human.bypass ? '管理员已放行' : human.pending ? '待验证 · 资源已拦截' : '无需验证'}
                </Tag>
              </div>
              <div className="rd-kv-row">
                <span>今日触发 / 通过</span>
                <span>触发 <b>{human.triggers}</b> · 通过 <b>{human.passes}</b>（{human.day}）</span>
              </div>
              <div className="rd-kv-row">
                <span>累计触发 / 通过</span>
                <span>触发 <b>{human.triggerTotal}</b> · 通过 <b>{human.passTotal}</b></span>
              </div>
              <div className="rd-kv-row">
                <span>最近通过 / 冷却至</span>
                <span>{formatRelativeTime(human.lastVerifiedAt)} · {human.cooldownUntil ? time(human.cooldownUntil) : '无冷却'}</span>
              </div>
              {human.bypassReason ? (
                <div className="rd-kv-row">
                  <span>放行原因</span>
                  <Tag color="purple" style={{ margin: 0 }}>{human.bypassReason}</Tag>
                </div>
              ) : null}
            </div>
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无人机验证记录" />
          )}
          <Form<{ reason: string }>
            form={humanForm}
            layout="vertical"
            className="risk-human-decision-form"
            disabled={saving || humanSaving || Boolean(detail.deletedAt)}
            onFinish={(values) => confirmHumanAction(false, values.reason)}
          >
            <Form.Item name="reason" label="处置原因" rules={[{ required: true, whitespace: true, message: '请填写本次处置原因' }, { max: 200 }]}>
              <Input.TextArea rows={2} maxLength={200} showCount placeholder="说明本次验证码处置的依据" />
            </Form.Item>
            <div className="risk-decision-actions">
              <Button
                type="primary"
                disabled={saving || humanSaving || Boolean(detail.deletedAt || human?.pending || human?.bypass) || detail.status === 'blocked'}
                onClick={() => void humanForm.validateFields().then((values) => confirmHumanAction(true, values.reason), () => undefined)}
              >
                强制发送一次人机验证
              </Button>
              <Button htmlType="submit" loading={humanSaving} disabled={saving || Boolean(detail.deletedAt)}>
                {human?.bypass ? '撤销长期放行' : '长期放行验证码'}
              </Button>
            </div>
          </Form>
        </RiskSection>
      </div>

      {/* 高影响操作 */}
      <RiskSection title="高影响操作" description="与日常标记分开处理，操作前请核对当前账户和处置原因">
        <div className="risk-sensitive-action">
          <div>
            <h4>重置风险状态和分数</h4>
            <p>账户恢复正常，风险分数归零，已有统计、历史 IP 和最近使用的 IP 继续保留</p>
          </div>
          <Button danger disabled={saving || humanSaving || Boolean(detail.deletedAt)} onClick={() => { setResetReason(''); setResetOpen(true); }}>
            重置风险
          </Button>
        </div>
        <div className="risk-sensitive-action">
          <div>
            <h4>永久注销账户</h4>
            <p>立即撤销所有登录，解绑登录身份，删除收藏、分享和音乐凭证及个人 AI 记忆，公共聊天与风控审计保留</p>
            <p>须先解散或转让该账户创建的房间，注销后无法恢复，原登录方式可注册全新账户</p>
          </div>
          <Button
            danger
            disabled={saving || humanSaving || Boolean(detail.deletedAt && !detail.deletionPending) || (!detail.identityAvailable && !detail.deletionPending)}
            onClick={() => { deleteForm.resetFields(); setDeleteOpen(true); }}
          >
            {detail.deletionPending ? '重试注销清理' : detail.deletedAt ? '账户已注销' : '注销账户'}
          </Button>
        </div>

        <Modal
          title={detail.deletionPending ? '重试账户注销清理' : '永久注销此账户'}
          open={deleteOpen}
          onCancel={() => { if (!saving) setDeleteOpen(false); }}
          onOk={() => deleteForm.submit()}
          confirmLoading={saving}
          okText="确认永久注销"
          cancelText="取消"
          okButtonProps={{ danger: true }}
          cancelButtonProps={{ disabled: saving }}
          closable={!saving}
          maskClosable={!saving}
        >
          <Alert type="warning" showIcon title="账户与个人数据注销后无法恢复" description={`当前账户：${detail.displayName || detail.id}（${detail.id}）`} style={{ marginBottom: 20 }} />
          <Form
            form={deleteForm}
            layout="vertical"
            disabled={saving}
            onFinish={async (values) => {
              try {
                await onDeleteAccount(detail.id, values.confirmation, values.reason);
                setDeleteOpen(false);
              } catch { /* 保留表单，具体错误由调用方展示 */ }
            }}
          >
            <Form.Item name="reason" label="注销原因" rules={[{ required: true, whitespace: true, message: '请填写可追溯的注销原因' }, { max: 200 }]}>
              <Input.TextArea rows={3} showCount maxLength={200} placeholder="填写核查依据或用户申请原因" />
            </Form.Item>
            <Form.Item name="confirmation" label="输入“注销账户”确认" rules={[{ required: true, message: '请输入“注销账户”' }, { pattern: /^注销账户$/, message: '请完整输入“注销账户”' }]}>
              <Input autoComplete="off" />
            </Form.Item>
          </Form>
        </Modal>

        <Modal
          title="重置账户风险状态和分数"
          open={resetOpen}
          onCancel={() => setResetOpen(false)}
          onOk={async () => {
            const reason = resetReason.trim();
            if (!reason || reason.length > 200) { message.error('请填写 1 至 200 字的重置原因'); return; }
            await onResetRisk(detail.id, reason);
            setResetOpen(false);
          }}
          confirmLoading={saving}
          okText="确认重置"
          cancelText="取消"
        >
          <Alert type="warning" showIcon title="将状态恢复为正常并把风险分数置为 0" description="保留账户已有统计与历史 IP，并继续保留最近使用的 IP" style={{ marginBottom: 16 }} />
          <Input.TextArea value={resetReason} onChange={(event) => setResetReason(event.target.value)} maxLength={200} showCount rows={3} placeholder="填写可追溯的重置原因" />
        </Modal>
      </RiskSection>

      {/* 处置历史垂直审计时间轴 */}
      <div className="rd-glass-card">
        <div className="rd-card-header">
          <div>
            <h3><ClockCircleOutlined /> 处置历史审计轴</h3>
            <p>近 90 天最多 100 条状态流转留痕，具体操作管理员可在后台「操作审计」核对</p>
          </div>
          <Tag>{detail.decisions?.length || 0} 条记录</Tag>
        </div>
        {detail.decisions?.length ? (
          <div className="rd-timeline">
            {detail.decisions.map((row, idx) => (
              <div key={`${row.at}:${idx}`} className="rd-timeline-item">
                <span className={`rd-timeline-dot is-${row.status}`} />
                <div className="rd-timeline-card">
                  <div className="rd-timeline-card__top">
                    <Space size={6} wrap>
                      <Tag color={statusColor(row.previousStatus)}>{statusLabel(row.previousStatus)}</Tag>
                      <span className="risk-muted">→</span>
                      <Tag color={statusColor(row.status)}>{statusLabel(row.status)}</Tag>
                      {row.auto ? <Tag color="gold">自动升级</Tag> : null}
                      {Number(row.blockedUntil || 0) > 0 ? <Tag color="volcano">到期 {time(Number(row.blockedUntil))}</Tag> : null}
                    </Space>
                    <Tooltip title={time(row.at)}>
                      <span className="rd-muted-sm">{formatRelativeTime(row.at)}</span>
                    </Tooltip>
                  </div>
                  <div className="rd-timeline-reason">{row.reason || '未填写原因'}</div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无人工或自动处置历史" />
        )}
      </div>
    </div>
  );

  return (
    <div className="risk-detail-shell">
      {/* 暗色指挥官级账户档案 Hero */}
      <div className="rd-hero">
        <div className="rd-hero__main">
          <div className="rd-hero__ring">
            <HealthRing
              percent={Math.min(100, detail.score)}
              size={106}
              tone={scoreTone}
              valueText={`${detail.score}`}
              label={riskLabel(detail.score)}
              sublabel="风险分"
            />
          </div>
          <div className="rd-hero__info">
            <div className="rd-hero__name-row">
              <span className="rd-hero__avatar" aria-hidden="true">{avatarInitial}</span>
              <div>
                <h2>{detail.displayName || '账户画像'}</h2>
                <div className="rd-hero__sub">
                  <button type="button" className="rd-hero__copy" onClick={() => void copyText(detail.id, '账户 ID')}>
                    <code>{detail.id}</code>
                    <CopyOutlined />
                  </button>
                  {detail.email ? <span>{detail.email}</span> : null}
                  {detail.nickname && detail.nickname !== detail.displayName ? <span>昵称：{detail.nickname}</span> : null}
                </div>
              </div>
            </div>

            <div className="rd-hero__badges">
              <StatusBeacon size="sm" tone={statusTone} label={detail.deletedAt ? '已注销' : statusLabel(detail.status)} />
              {detail.status === 'blocked' && Number(detail.blockedUntil || 0) > 0 ? (
                <Tag color="volcano">临时至 {time(Number(detail.blockedUntil))}</Tag>
              ) : null}
              <Tag color={human?.bypass ? 'success' : human?.pending ? 'warning' : detail.lastHumanVerifiedAt ? 'blue' : 'default'}>
                {human?.bypass ? '验证码已放行' : human?.pending ? '验证码待通过' : detail.lastHumanVerifiedAt ? '已通过验证' : '无验证记录'}
              </Tag>
              {(detail.tags || []).map((tag) => (
                <Tag key={tag} color="purple">{tag}</Tag>
              ))}
            </div>
          </div>

          <div className="rd-hero__actions">
            {activeTab !== 'decision' ? (
              <Button type="primary" onClick={() => setActiveTab('decision')}>
                前往复核处置
              </Button>
            ) : (
              <Button ghost onClick={() => setActiveTab('overview')}>
                返回行为洞察
              </Button>
            )}
          </div>
        </div>

        <div className="rd-hero__strip">
          <div>
            <small>最近活动</small>
            <strong>{formatRelativeTime(detail.lastSeenAt)}</strong>
          </div>
          <div>
            <small>最近 IP</small>
            <strong>{detail.lastRequestIp || detail.lastLoginIp || '—'}</strong>
          </div>
          <div>
            <small>24h IP / 客户端</small>
            <strong>{count(detail.ipCount)} / {count(detail.clientCount)}</strong>
          </div>
          <div>
            <small>历史累计请求</small>
            <strong>{count(detail.requests)}</strong>
          </div>
          <div>
            <small>同 IP 关联账户</small>
            <strong>{count(detail.sharedAccounts)}</strong>
          </div>
        </div>
      </div>

      {detail.dailyEstimated ? (
        <Alert
          type="warning"
          showIcon
          title="升级日统计为保守估算"
          description="为防止升级后额度被重复使用，首次切换日合并相交的旧 UTC 日计数，下一北京时间自然日恢复新口径"
        />
      ) : null}
      {Boolean(detail.deletedAt) ? (
        <Alert
          type={detail.deletionPending ? 'warning' : 'info'}
          showIcon
          title={detail.deletionPending ? '账户已停用，关联数据清理待完成' : '账户已永久注销'}
          description={detail.deletionPending ? '所有会话已撤销，服务端会自动重试，也可在「复核处置」中手动重试清理' : `注销时间：${time(detail.deletedAt!)}，此页仅保留风控追溯记录`}
        />
      ) : null}

      <Tabs
        className="risk-detail-tabs"
        tabBarGutter={28}
        key={detail.id}
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          { key: 'overview', label: '行为洞察与证据', children: behaviorTab },
          { key: 'records', label: '身份与足迹', children: recordsTab },
          { key: 'decision', label: '复核处置', children: decisionTab },
        ]}
      />
    </div>
  );
}

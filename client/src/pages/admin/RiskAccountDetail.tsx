import RiskSessions from './RiskSessions';
import { adminFetch } from './utils';
import { MusicResponseSummary } from './RiskMusicResponses';
import { useState } from 'react';
import RiskProfileOverview from './RiskProfileOverview';
import { Alert, App, Button, Collapse, Descriptions, Empty, Form, Input, Modal, Select, Space, Table, Tabs, Tag, Switch } from 'antd';
import { BLOCK_DURATION_OPTIONS, count, hasDailyActivity, POLICY_LABELS, PROVIDERS, riskColor, riskLabel, RiskSection, STATUS_OPTIONS, statusColor, statusLabel, time, type AccountDetail, type Day, type Decision, type Policy, type HumanChallengeState } from './riskControlShared';
import RiskErrorBreakdown from './RiskErrorBreakdown';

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

function DailyTable({ days }: { days: Day[] }) {
  return (
    <Table
      size="small"
      rowKey="date"
      dataSource={days.filter(hasDailyActivity)}
      pagination={false}
      scroll={{ x: 960 }}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="最近 14 天暂无活动记录" /> }}
      columns={[
        { title: '北京时间日期', dataIndex: 'date', width: 150, render: (val: string) => <Tag>{val}</Tag> },
        ...([
          ['requests', '总请求', 'blue'],
          ['music', '音乐请求', 'purple'],
          ['socketRequests', '实时操作', 'geekblue'],
          ['aiRequests', 'AI调用', 'cyan'],
          ['aiTextRequests', 'AI文本', 'cyan'],
          ['aiVisionRequests', 'AI识图', 'cyan'],
          ['denied', '拒绝', 'orange'],
          ['errors', '错误', 'red'],
          ['authFailures', '凭据失败', 'volcano'],
          ['roomJoins', '入房次数', 'cyan'],
        ] as const).map(([key, label, color]) => ({
          title: label,
          dataIndex: key,
          render: (val: string | number | undefined) => {
            const num = Number(val || 0);
            return num > 0 ? <Tag color={color}>{count(num)}</Tag> : <span className="risk-muted">0</span>;
          },
        })),
      ]}
    />
  );
}

export default function RiskAccountDetail({ detail, saving, onOpenAccount, onOpenRoom, onOpenIp, onSaveDecision, onResetRisk, onHumanChallengeChange, onDeleteAccount }: {
  detail: AccountDetail; saving: boolean;
  onOpenRoom: (id: string) => void; onOpenIp: (ip: string) => void;
  onOpenAccount: (id: string) => void; onSaveDecision: (values: Decision) => Promise<void>; onResetRisk: (id: string, reason: string) => Promise<void>;
  onHumanChallengeChange: (id: string, state: HumanChallengeState) => void;
  onDeleteAccount: (id: string, confirmation: string, reason: string) => Promise<void>;
}) {
  const { modal, message } = App.useApp();
  const [human, setHuman] = useState(detail.humanChallenge);
  const [humanSaving, setHumanSaving] = useState(false);
  const [humanForm] = Form.useForm<{ reason: string }>();
  const confirmHumanAction = (force: boolean, reason: string) => {
    modal.confirm({
      title: force ? '向该账户发送一次人机验证？' : human?.bypass ? '确认撤销验证码放行？' : '确认长期放行此账户的异常访问验证码？',
      content: force ? '在线用户将立即收到验证，离线用户将在下次访问时验证' : '此操作不会改变账户封禁状态或配额',
      onOk: async () => {
        setHumanSaving(true);
        try {
          const next = await adminFetch<HumanChallengeState & { created?: boolean }>(`/api/admin/risk/accounts/${encodeURIComponent(detail.id)}/human-challenge`, {
            method: force ? 'POST' : 'PUT',
            body: JSON.stringify(force ? { reason } : { reason, bypass: !human?.bypass }),
          });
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
  const [activeTab, setActiveTab] = useState('overview');
  const [recordSections, setRecordSections] = useState<string[]>(['identity']);
  const [matchedOnly, setMatchedOnly] = useState(true);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetReason, setResetReason] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteForm] = Form.useForm<{ confirmation: string; reason: string }>();
  const [operationFilter, setOperationFilter] = useState('');
  const [requestPage, setRequestPage] = useState(1);
  const [requestPageSize, setRequestPageSize] = useState(10);
  const evidence = new Map((detail.requestEvents || []).map(event => [event.id, event]));
  for (const response of detail.musicResponses || []) {
    if (!evidence.has(response.requestId)) evidence.set(response.requestId, { id: response.requestId, at: response.at, ip: response.ip, kind: 'music', operation: response.operation, response });
  }
  const requestRows = [...evidence.values()]
    .filter(event => Boolean(event.response))
    .sort((a, b) => b.at - a.at)
    .filter(event => !operationFilter || (operationFilter === 'socket' ? event.kind === 'socket' : event.operation === operationFilter));
  const changeOperation = (value: string) => { setOperationFilter(value); setRequestPage(1); };
  const inspect = (tab: string, operation = '') => {
    changeOperation(operation);
    if (['identity', 'rooms', 'network'].includes(tab)) { setRecordSections([tab]); setActiveTab('records'); }
    else setActiveTab(tab === 'requests' ? 'overview' : tab);
  };
  const confirmDecision = (values: Decision) => {
    const durationLabel = values.status === 'blocked'
      ? (BLOCK_DURATION_OPTIONS.find(option => option.value === (values.durationMinutes || 0))?.label || `临时限制 ${values.durationMinutes} 分钟`)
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
  const operations = Object.entries(detail.daily || {}).filter(([key]) => key.startsWith('operation_')).sort((left, right) => right[1] - left[1]);

  const identityTab = (
    <div className="risk-tab-content">
      <div className="risk-detail-grid">
        <RiskSection title="账户身份" description="来自服务端账户记录，绑定状态变化后重新读取">
          <Descriptions
            className="risk-kv-grid"
            column={1}
            size="small"
            colon={false}
            items={[
              { key: 'id', label: '账户 ID', children: <code className="risk-code-pill">{detail.id}</code> },
              { key: 'name', label: '账户名称', children: detail.displayName ? <Tag color="blue">{detail.displayName}</Tag> : <Tag>未记录</Tag> },
              { key: 'nickname', label: '房间昵称', children: detail.nickname ? <Tag color="cyan">{detail.nickname}</Tag> : <Tag>未记录</Tag> },
              { key: 'email', label: '绑定邮箱', children: detail.email ? <Tag color="geekblue">{detail.email}</Tag> : <Tag>未绑定</Tag> },
              {
                key: 'verified',
                label: '认证状态',
                children: (
                  <Space size={[4, 4]} wrap>
                    <Tag color={detail.email && detail.emailVerified ? 'green' : detail.email ? 'orange' : 'default'}>
                      {detail.email ? (detail.emailVerified ? '邮箱已验证' : '邮箱待确认') : '无邮箱'}
                    </Tag>
                    <Tag color={detail.identityAvailable && detail.hasPassword ? 'blue' : 'default'}>
                      {detail.identityAvailable ? (detail.hasPassword ? '已设密码' : '未设密码') : '待补全'}
                    </Tag>
                  </Space>
                ),
              },
              { key: 'roomUserId', label: '房间身份 ID', children: detail.roomUserId ? <code className="risk-code-pill">{detail.roomUserId}</code> : <Tag>未记录</Tag> },
              { key: 'created', label: '注册时间', children: <Tag>{time(detail.createdAt)}</Tag> },
              { key: 'registrationIp', label: '注册 IP', children: detail.registrationIp ? <Tag color="cyan" className="risk-ip-tag">{detail.registrationIp}</Tag> : <Tag>未记录</Tag> },
            ]}
          />
        </RiskSection>
        <RiskSection title="活动概况" description="今日为北京时间自然日，IP 与客户端计数为近 24 小时">
          <Descriptions
            className="risk-kv-grid"
            column={1}
            size="small"
            colon={false}
            items={[
              {
                key: 'score',
                label: '风险与状态',
                children: (
                  <Space size={[4, 4]} wrap>
                    <Tag color={riskColor(detail.score)}>{detail.score} 分 · {riskLabel(detail.score)}</Tag>
                    <Tag color={statusColor(detail.status)}>{statusLabel(detail.status)}</Tag>
                  </Space>
                ),
              },
              {
                key: 'proxy',
                label: '网络链路',
                children: (
                  <Space size={[4, 4]} wrap>
                    <Tag color={detail.lastNetworkRoute === 'trusted_proxy' ? 'blue' : 'default'}>
                      {detail.lastNetworkRoute === 'trusted_proxy' ? '可信代理链路' : detail.lastNetworkRoute === 'direct' ? '直连 / 未信任代理' : '历史未采集'}
                    </Tag>
                    {detail.daily.untrustedForwarded > 0 && <Tag color="orange">忽略转发 {count(detail.daily.untrustedForwarded)} 次</Tag>}
                  </Space>
                ),
              },
              {
                key: 'human',
                label: '人机校验',
                children: (
                  <Space size={[4, 4]} wrap>
                    <Tag color={detail.lastHumanVerifiedAt ? 'green' : 'default'}>
                      {detail.lastHumanVerifiedAt ? '已验证' : '无验证记录'}
                    </Tag>
                    {Boolean(detail.lastHumanVerifiedAt) && <Tag>{time(detail.lastHumanVerifiedAt!)}</Tag>}
                  </Space>
                ),
              },
              {
                key: 'stats',
                label: '累计请求',
                children: (
                  <Space size={[4, 4]} wrap>
                    <Tag color="blue">登录 {count(detail.loginCount)}</Tag>
                    <Tag color="geekblue">总请求 {count(detail.requests)}</Tag>
                    <Tag color="purple">音乐 {count(detail.musicRequests)}</Tag>
                    <Tag color={detail.denied > 0 ? 'orange' : 'default'}>拒绝 {count(detail.denied)}</Tag>
                    <Tag color={detail.errors > 0 ? 'red' : 'default'}>错误 {count(detail.errors)}</Tag>
                  </Space>
                ),
              },
              {
                key: 'network',
                label: '房间与设备',
                children: (
                  <Space size={[4, 4]} wrap>
                    <Tag color="cyan">今日 {count(detail.roomCount)} 房</Tag>
                    <Tag color="blue">入房 {count(detail.daily.roomJoins)} 次</Tag>
                    <Tag color="geekblue">24h IP {count(detail.ipCount)}</Tag>
                    <Tag>客户端 {count(detail.clientCount)}</Tag>
                    <Tag color={detail.sharedAccounts > 0 ? 'orange' : 'default'}>同IP关联 {count(detail.sharedAccounts)}</Tag>
                  </Space>
                ),
              },
              { key: 'seen', label: '首次采集', children: <Tag>{time(detail.firstSeenAt)}</Tag> },
              { key: 'last', label: '最近活动', children: <Tag color="blue">{time(detail.lastSeenAt)}</Tag> },
              { key: 'login', label: '最近登录', children: <Tag>{time(detail.lastLoginAt)}</Tag> },
              { key: 'scored', label: '评分采样', children: <Tag>{time(detail.scoredAt)}</Tag> },
            ]}
          />
        </RiskSection>
      </div>
      <RiskSection title="绑定账号" description="仅展示登录平台、名称和脱敏标识，不展示凭据或平台原始身份标识">
        <Table
          size="small"
          rowKey="provider"
          dataSource={detail.identities || []}
          pagination={false}
          scroll={{ x: 650 }}
          columns={[
            { title: '登录方式', dataIndex: 'provider', render: (value: string) => <Tag color="geekblue">{PROVIDERS[value] || value}</Tag>, width: 140 },
            { title: '账号名称', dataIndex: 'username', render: (value: string) => value ? <Tag color="blue">{value}</Tag> : <Tag>未记录</Tag> },
            { title: '脱敏标识', dataIndex: 'subjectHint', render: (value: string) => <code className="risk-code-pill">{value || '—'}</code>, width: 160 },
            { title: '绑定时间', dataIndex: 'linkedAt', render: (val: number) => <Tag>{time(val)}</Tag>, width: 180 },
          ]}
        />
      </RiskSection>
      <RiskSection
        title="风险依据与规则矩阵"
        description="各规则展示统计窗口、观测值、阈值和贡献分，组合规则 1 表示所有条件成立，0 表示不成立，零分线索不用于认定违规，风险总分不是机器人概率"
        actions={<label className="risk-auto-refresh"><Switch size="small" checked={matchedOnly} onChange={setMatchedOnly} />仅看命中</label>}
      >
        <Table
          size="small"
          rowKey="id"
          dataSource={[...(detail.factors || [])].filter(factor => !matchedOnly || factor.matched || factor.points > 0).sort((a, b) => b.points - a.points)}
          pagination={false}
          scroll={{ x: 900 }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={matchedOnly ? '当前无命中风险规则（可关闭右上角「仅看命中」查看全部规则）' : '暂无风险规则'} /> }}
          columns={[
            {
              title: '规则与分类',
              dataIndex: 'label',
              render: (label: string, row) => (
                <Space size={[6, 4]} wrap>
                  <Tag color="geekblue">{row.category || '历史规则'}</Tag>
                  <span className="risk-rule-title">{label}</span>
                </Space>
              ),
            },
            { title: '统计窗口', dataIndex: 'window', width: 140, render: (value: string) => <Tag>{value || '历史未记录'}</Tag> },
            { title: '触发阈值', dataIndex: 'threshold', width: 110, render: (value?: number) => value === undefined ? <span className="risk-muted">—</span> : <Tag color="default">≥ {count(value)}</Tag> },
            {
              title: '观测值',
              dataIndex: 'value',
              width: 160,
              render: (value: number, row) => {
                if (['musicWithoutContext', 'roomHopping', 'highErrorRate', 'musicOnlyBurst', 'toolClientBurst', 'urlHarvesting'].includes(row.id)) {
                  return <Tag color={value ? 'volcano' : 'default'}>{value ? '满足组合条件' : '未满足'}</Tag>;
                }
                const text = `${count(value)}${['operationConcentration', 'emptyResponseRate'].includes(row.id) ? '%' : ''}`;
                return <Tag color={row.matched || row.points > 0 ? 'blue' : 'default'}>{text}</Tag>;
              },
            },
            {
              title: '贡献分',
              dataIndex: 'points',
              width: 110,
              render: (value: number, row) => value
                ? <Tag color={value >= 25 ? 'red' : 'orange'}>+{value} 分</Tag>
                : <Tag color={row.matched ? 'gold' : 'default'}>{row.matched ? '仅作线索' : '未命中'}</Tag>,
            },
          ]}
        />
      </RiskSection>
    </div>
  );

  const roomsTab = (
    <div className="risk-tab-content">
      <RiskSection title="进入过的房间" description="仅记录服务端确认成功的入房，近 90 天最多 200 个房间，同账户同房间 60 秒内合并次数，不补造升级前历史">
        <Table
          size="small"
          rowKey="roomId"
          dataSource={detail.rooms || []}
          pagination={{ defaultPageSize: 10, showSizeChanger: true, pageSizeOptions: [10, 20, 50] }}
          scroll={{ x: 1100 }}
          columns={[
            {
              title: '房间 / ID',
              width: 240,
              render: (_, row) => (
                <Space size={[6, 4]} wrap>
                  <Button className="risk-detail-link" type="link" onClick={() => onOpenRoom(row.roomId)}>{row.roomName || '未命名房间'} →</Button>
                  <code className="risk-code-pill">{row.roomId}</code>
                </Space>
              ),
            },
            { title: '最近入房昵称', dataIndex: 'nickname', width: 160, render: (value: string) => value ? <Tag color="blue">{value}</Tag> : <Tag>未记录</Tag> },
            { title: '次数', dataIndex: 'joins', render: (val: number) => <Tag color="geekblue">{count(val)} 次</Tag>, width: 90 },
            { title: '入房方式', dataIndex: 'readOnly', render: (value: boolean) => <Tag color={value ? 'default' : 'green'}>{value ? '只读' : '普通'}</Tag>, width: 110 },
            { title: '最近入房 IP', dataIndex: 'ip', width: 170, render: (val: string) => val ? <Tag color="cyan" className="risk-clickable-tag risk-ip-tag" onClick={() => onOpenIp(val)}>{val}</Tag> : <Tag>未记录</Tag> },
            { title: '首次进入', dataIndex: 'firstSeenAt', render: time, width: 180 },
            { title: '最近进入', dataIndex: 'lastSeenAt', render: time, width: 180 },
          ]}
        />
      </RiskSection>
      <RiskSection title="历史房间昵称" description="近 90 天最多保留 20 个最近使用的昵称，不作为违规结论">
        <Table
          size="small"
          rowKey="name"
          dataSource={detail.nicknames || []}
          pagination={false}
          columns={[
            { title: '昵称', dataIndex: 'name', render: (value: string) => <Tag color="blue">{value}</Tag> },
            { title: '最近使用', dataIndex: 'lastSeenAt', render: time, width: 180 },
          ]}
        />
      </RiskSection>
    </div>
  );

  const requestsTab = (
    <div className="risk-tab-content">
      <Collapse className="risk-request-statistics" items={[{ key: 'network-counts', label: 'IP 请求统计与网络切换', children: <div className="risk-tab-content">
      <RiskSection title="按 IP 查看请求" description="从升级后开始记录，每个账户保留近 90 天最近活跃的 200 个 IP，各列累计计数，歌曲类 WebSocket 同时归入歌曲列和 WebSocket 列，封面单独统计，不计入歌曲额度与 IP 切换因子">
        <Table
          size="small"
          rowKey="ip"
          dataSource={detail.ipRequests || []}
          pagination={{ defaultPageSize: 8, showSizeChanger: true, pageSizeOptions: [8, 20, 50] }}
          scroll={{ x: 1000 }}
          columns={[
            {
              title: '访问 IP',
              dataIndex: 'ip',
              width: 190,
              render: (ip: string) => ip === 'unknown' ? <Tag>未记录</Tag> : <Tag color="cyan" className="risk-clickable-tag risk-ip-tag" onClick={() => onOpenIp(ip)}>{ip} →</Tag>,
            },
            { title: '总请求', dataIndex: 'total', render: (val: number) => <Tag color="blue">{count(val)}</Tag> },
            { title: '歌曲请求', dataIndex: 'music', render: (val: number) => val > 0 ? <Tag color="purple">{count(val)}</Tag> : <span className="risk-muted">0</span> },
            { title: '实时操作', dataIndex: 'socket', render: (val: number) => val > 0 ? <Tag>{count(val)}</Tag> : <span className="risk-muted">0</span> },
            { title: '封面', dataIndex: 'image', render: (val: number) => val > 0 ? <Tag>{count(val)}</Tag> : <span className="risk-muted">0</span> },
            { title: '其他接口', dataIndex: 'api', render: (val: number) => val > 0 ? <Tag>{count(val)}</Tag> : <span className="risk-muted">0</span> },
            { title: '最近请求', dataIndex: 'lastSeenAt', render: time, width: 180 },
          ]}
        />
      </RiskSection>
      <RiskSection title="歌曲请求的 IP 变化" description="近 10 分钟至少 4 个歌曲请求 IP 且切换 10 次加 20 分，切换 20 次加 30 分（15 秒内合并突发切换），稳定共享出口、双栈并发或正常网络切换不命中此因子，仅供人工复核">
        <div className="risk-tag-bar">
          <Tag color="cyan">歌曲请求 IP {count(detail.musicIpCount)} 个</Tag>
          <Tag color={(detail.musicIpChanges || 0) >= 10 ? 'orange' : 'blue'}>切换 {count(detail.musicIpChanges)} 次</Tag>
        </div>
      </RiskSection>
      </div> }]} />
      <RiskSection title="请求与响应记录" description="仅显示已采集执行结果的请求">
        <Select aria-label="筛选请求操作" value={operationFilter} style={{ width: 180, marginBottom: 12 }} onChange={changeOperation} options={[{ value: '', label: '全部操作' }, ...Object.entries(OPERATIONS).map(([value, label]) => ({ value, label }))]} />
        <Table
          size="small"
          rowKey="id"
          dataSource={requestRows}
          pagination={{
            current: Math.min(requestPage, Math.max(1, Math.ceil(requestRows.length / requestPageSize))),
            pageSize: requestPageSize,
            total: requestRows.length,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50],
            showTotal: total => `已留存 ${count(total)} 条`,
            onChange: (page, size) => { setRequestPage(size === requestPageSize ? page : 1); setRequestPageSize(size); },
          }}
          scroll={{ x: 860 }}
          columns={[
            { title: '北京时间', dataIndex: 'at', render: time, width: 170 },
            { title: 'IP', dataIndex: 'ip', width: 150, render: (val: string) => <code className="risk-code-pill">{val || '—'}</code> },
            { title: '操作', width: 160, render: (_, row) => <span>{row.kind === 'socket' ? SOCKET_EVENTS[row.event || ''] || '历史实时操作' : OPERATIONS[row.operation] || '其他请求'}</span> },
            { title: '结果', render: (_, row) => <MusicResponseSummary response={row.response} responses={detail.musicResponses} /> },
          ]}
        />
      </RiskSection>
      <Collapse items={[{ key: 'statistics', label: '操作分布、额度与历史统计', children: <div className="risk-tab-content">
      <RiskSection title="今日操作分布" description="按已认证请求计数，包含被额度或处置拒绝的尝试，不等同于成功业务操作数">
        {operations.length ? (
          <div className="risk-operation-grid">
            {operations.map(([key, value]) => (
              <div key={key}>
                <Tag color="geekblue">{OPERATIONS[key.slice(10)] || key.slice(10)}</Tag>
                <b>{count(value)}</b>
              </div>
            ))}
          </div>
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="今日尚无操作数据" />
        )}
      </RiskSection>
      <RiskSection title="全局请求配额" description="当前生效的账户及共享网络额度，不是单账户自定义配置">
        <div className="risk-operation-grid">
          {(Object.keys(POLICY_LABELS) as (keyof Policy)[]).map(key => (
            <div key={key}>
              <span>{POLICY_LABELS[key]}</span>
              <Tag color="blue">{count(detail.policy?.[key])}</Tag>
            </div>
          ))}
        </div>
      </RiskSection>
      <RiskSection title="最近 14 天" description="按北京时间 00:00–24:00 汇总，仅展示有活动的日期">
        <DailyTable days={detail.days || []} />
      </RiskSection>
      <RiskErrorBreakdown detail={detail} />
      {!!detail.legacyDays?.length && (
        <Collapse
          items={[{
            key: 'legacy',
            label: '查看升级前旧口径统计',
            children: (
              <div className="risk-tab-content">
                <Alert type="info" title="旧统计以原 UTC 日分桶保留，以下仅将区间换算为北京时间，不与新自然日混同" showIcon />
                <Table
                  size="small"
                  rowKey="date"
                  dataSource={detail.legacyDays}
                  pagination={false}
                  scroll={{ x: 740 }}
                  columns={[
                    { title: '北京时间区间', dataIndex: 'date', width: 370, render: (value: string) => { const start = Date.parse(`${value}T00:00:00Z`); return `${time(start)} 至 ${time(start + 86400000 - 1000)}`; } },
                    { title: '总请求', dataIndex: 'requests', render: count },
                    { title: '音乐请求', dataIndex: 'music', render: count },
                    { title: '拒绝', dataIndex: 'denied', render: count },
                  ]}
                />
              </div>
            ),
          }]}
        />
      )}
      </div> }]} />
    </div>
  );

  const networkTab = (
    <div className="risk-tab-content">
      <RiskSessions key={detail.id} accountId={detail.id} />
      <RiskSection title="登录历史" description="近 90 天最多保留 100 条成功登录记录，凭据失败记录在安全事件中">
        <Table
          size="small"
          rowKey="rowId"
          dataSource={(detail.logins || []).map((row, index) => ({ ...row, rowId: `${row.at}:${index}` }))}
          pagination={{ defaultPageSize: 8, showSizeChanger: true, pageSizeOptions: [8, 20, 50] }}
          scroll={{ x: 850 }}
          columns={[
            { title: '北京时间', dataIndex: 'at', render: time, width: 185 },
            { title: '可信来源 IP', dataIndex: 'ip', width: 160, render: (val: string) => <Tag color="cyan" className="risk-ip-tag">{val || '—'}</Tag> },
            { title: '方式', dataIndex: 'method', render: (value: string) => <Tag color="geekblue">{PROVIDERS[value] || value}</Tag>, width: 130 },
            { title: '客户端声明', dataIndex: 'userAgent', render: (value: string) => <span className="risk-wrap risk-ua">{value || '未记录'}</span> },
          ]}
        />
      </RiskSection>
      <div className="risk-detail-grid">
        <RiskSection title="历史访问 IP" description="合并登录与请求来源，当前画像另按近 24 小时重要请求 IP 计分，封面不参与该计分">
          <Table
            size="small"
            rowKey="ip"
            dataSource={detail.ips || []}
            pagination={{ defaultPageSize: 8, showSizeChanger: true, pageSizeOptions: [8, 20, 50] }}
            scroll={{ x: 360 }}
            columns={[
              { title: 'IP', dataIndex: 'ip', width: 170, render: (val: string) => <Tag color="cyan" className="risk-clickable-tag risk-ip-tag" onClick={() => onOpenIp(val)}>{val}</Tag> },
              { title: '最近使用', dataIndex: 'lastSeenAt', render: time, width: 180 },
            ]}
          />
        </RiskSection>
        <RiskSection title="最近活动 IP 的关联账户" description="取最新登录或请求 IP，同一 IP 不代表同一人，最多展示 20 个近 90 天账户">
          {detail.relatedAccounts?.length ? (
            <Space size={[6, 6]} wrap>
              {detail.relatedAccounts.map(id => (
                <Tag key={id} color="geekblue" className="risk-clickable-tag" onClick={() => onOpenAccount(id)}>
                  {id} →
                </Tag>
              ))}
            </Space>
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无关联账户" />
          )}
        </RiskSection>
      </div>
      <RiskSection title="客户端特征历史" description="近 90 天最多 50 项，来自可伪造的 User-Agent 声明，不是硬件设备或可信设备指纹">
        <Table
          size="small"
          rowKey="userAgent"
          dataSource={detail.clients || []}
          pagination={{ defaultPageSize: 8, showSizeChanger: true, pageSizeOptions: [8, 20, 50] }}
          scroll={{ x: 650 }}
          columns={[
            { title: '客户端声明', dataIndex: 'userAgent', render: (value: string) => <span className="risk-wrap risk-ua">{value}</span> },
            { title: '最近出现', dataIndex: 'lastSeenAt', render: time, width: 180 },
          ]}
        />
      </RiskSection>
    </div>
  );

  const decisionTab = (
    <div className="risk-tab-content risk-decision-tab">
      <div className="risk-decision-grid">
      <RiskSection title="账户标记与处置" description="所有变更需要填写原因并确认，风险分只排序和提示，不自动封禁">
        <div className="risk-decision-current">
          <span>当前账户状态</span>
          <Space size={[6, 4]} wrap>
            <Tag color={statusColor(detail.status)}>{statusLabel(detail.status)}</Tag>
            {detail.status === 'blocked' && Number(detail.blockedUntil || 0) > 0 && <Tag color="volcano">到期 {time(Number(detail.blockedUntil))}</Tag>}
          </Space>
        </div>
        <Form<Decision> initialValues={{ status: detail.status, durationMinutes: 0, tags: detail.tags, note: detail.note, reason: '' }} layout="vertical" onFinish={confirmDecision} disabled={saving || humanSaving || Boolean(detail.deletedAt)}>
          <Form.Item name="status" label="处置后状态" rules={[{ required: true }]}><Select options={STATUS_OPTIONS} /></Form.Item>
          <Form.Item noStyle shouldUpdate={(prev, next) => prev.status !== next.status}>
            {({ getFieldValue }) => getFieldValue('status') === 'blocked' ? (
              <Form.Item name="durationMinutes" label="限制时长" extra="支持临时冷却封禁，到期后自动恢复为正常状态">
                <Select options={BLOCK_DURATION_OPTIONS} />
              </Form.Item>
            ) : null}
          </Form.Item>
          <Form.Item name="tags" label="风险标签" extra="最多 10 个，每个最多 24 字" rules={[{ validator: (_, values: string[]) => values?.length > 10 || values?.some(value => value.length > 24) ? Promise.reject(new Error('标签最多 10 个，每个最多 24 字')) : Promise.resolve() }]}>
            <Select mode="tags" tokenSeparators={['，', ',']} maxCount={10} placeholder="输入标签后按回车" />
          </Form.Item>
          <Form.Item name="note" label="内部备注" rules={[{ max: 500 }]}><Input.TextArea rows={3} maxLength={500} showCount placeholder="记录核查线索和后续处理建议" /></Form.Item>
          <Form.Item name="reason" label="本次处置原因" rules={[{ required: true, whitespace: true, message: '请填写可追溯的处置原因' }, { max: 200 }]}><Input.TextArea rows={2} maxLength={200} showCount placeholder="说明此次状态或标记调整的依据" /></Form.Item>
          <div className="risk-decision-actions">
            <span className="risk-muted">保存前需再次确认</span>
            <Button type="primary" htmlType="submit" loading={saving}>复核并保存处置</Button>
          </div>
        </Form>
      </RiskSection>
      <RiskSection title="异常访问人机验证" description="管理员放行长期有效，直至撤销，仅跳过异常访问验证码，不解除账户封禁、登录验证或请求额度限制">
        <p className="risk-decision-explanation">手动发送可跳过自动验证的冷却时间和每日上限，已长期放行的账户需先撤销放行</p>
        {human && (
          <Descriptions
            className="risk-kv-grid"
            size="small"
            column={1}
            colon={false}
            items={[
              {
                key: 'state',
                label: '当前状态',
                children: (
                  <Tag color={human.bypass ? 'green' : human.pending ? 'orange' : 'blue'}>
                    {human.bypass ? '管理员已放行' : human.pending ? '待验证 · 资源已拦截' : '无需验证'}
                  </Tag>
                ),
              },
              { key: 'day', label: '北京时间日期', children: <Tag>{human.day}</Tag> },
              {
                key: 'daily',
                label: '今日触发 / 通过',
                children: (
                  <Space size={[4, 4]} wrap>
                    <Tag color="orange">触发 {human.triggers}</Tag>
                    <Tag color="green">通过 {human.passes}</Tag>
                    <Tag>{human.dailyLimit > 0 ? `自动验证上限 ${human.dailyLimit} 轮` : '冷却后持续复验'}</Tag>
                  </Space>
                ),
              },
              {
                key: 'total',
                label: '累计触发 / 通过',
                children: (
                  <Space size={[4, 4]} wrap>
                    <Tag color="orange">触发 {human.triggerTotal}</Tag>
                    <Tag color="green">通过 {human.passTotal}</Tag>
                  </Space>
                ),
              },
              { key: 'last', label: '最近通过', children: <Tag>{time(human.lastVerifiedAt)}</Tag> },
              { key: 'cooldown', label: '冷却至', children: <Tag>{time(human.cooldownUntil)}</Tag> },
              { key: 'reason', label: '放行处置原因', children: human.bypassReason ? <Tag color="purple">{human.bypassReason}</Tag> : <Tag>无</Tag> },
            ]}
          />
        )}
        {!human && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无人机验证记录" />}
        <Form<{ reason: string }>
          form={humanForm}
          layout="vertical"
          className="risk-human-decision-form"
          disabled={saving || humanSaving || Boolean(detail.deletedAt)}
          onFinish={values => confirmHumanAction(false, values.reason)}
        >
          <Form.Item name="reason" label="处置原因" rules={[{ required: true, whitespace: true, message: '请填写本次处置原因' }, { max: 200 }]}>
            <Input.TextArea rows={2} maxLength={200} showCount placeholder="说明本次验证码处置的依据" />
          </Form.Item>
          <div className="risk-decision-actions">
            <Button type="primary" disabled={saving || humanSaving || Boolean(detail.deletedAt || human?.pending || human?.bypass) || detail.status === 'blocked'}
              onClick={() => void humanForm.validateFields().then(values => confirmHumanAction(true, values.reason), () => undefined)}>
              强制发送一次人机验证
            </Button>
            <Button htmlType="submit" loading={humanSaving} disabled={saving || Boolean(detail.deletedAt)}>{human?.bypass ? '撤销长期放行' : '长期放行验证码'}</Button>
          </div>
        </Form>
      </RiskSection>
      </div>
      <RiskSection title="高影响操作" description="与日常标记分开处理，操作前请核对当前账户和处置原因">
        <div className="risk-sensitive-action">
          <div>
            <h4>重置风险状态和分数</h4>
            <p>账户恢复正常，风险分数归零，已有统计、历史 IP 和最近使用的 IP 继续保留</p>
          </div>
          <Button danger disabled={saving || humanSaving || Boolean(detail.deletedAt)} onClick={() => { setResetReason(''); setResetOpen(true); }}>重置风险</Button>
        </div>
        <div className="risk-sensitive-action">
          <div>
            <h4>永久注销账户</h4>
            <p>立即撤销所有登录，解绑登录身份，删除收藏、分享和音乐凭证及个人 AI 记忆，公共聊天与风控审计保留</p>
            <p>须先解散或转让该账户创建的房间，注销后无法恢复，原登录方式可注册全新账户</p>
          </div>
          <Button danger disabled={saving || humanSaving || Boolean(detail.deletedAt && !detail.deletionPending) || (!detail.identityAvailable && !detail.deletionPending)} onClick={() => { deleteForm.resetFields(); setDeleteOpen(true); }}>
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
          <Form form={deleteForm} layout="vertical" disabled={saving} onFinish={async values => {
            try {
              await onDeleteAccount(detail.id, values.confirmation, values.reason);
              setDeleteOpen(false);
            } catch { /* 保留表单，具体错误由调用方展示 */ }
          }}>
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
            await onResetRisk(detail.id, reason); setResetOpen(false);
          }}
          confirmLoading={saving}
          okText="确认重置"
          cancelText="取消"
        >
          <Alert type="warning" showIcon title="将状态恢复为正常并把风险分数置为 0" description="保留账户已有统计与历史 IP，并继续保留最近使用的 IP" style={{ marginBottom: 16 }} />
          <Input.TextArea value={resetReason} onChange={event => setResetReason(event.target.value)} maxLength={200} showCount rows={3} placeholder="填写可追溯的重置原因" />
        </Modal>
      </RiskSection>
      <RiskSection title="处置历史" description="近 90 天最多 100 条，具体操作者请在后台审计日志中核对">
        <Table
          size="small"
          rowKey="rowId"
          dataSource={(detail.decisions || []).map((row, index) => ({ ...row, rowId: `${row.at}:${index}` }))}
          pagination={{ defaultPageSize: 8, showSizeChanger: true, pageSizeOptions: [8, 20, 50] }}
          scroll={{ x: 740 }}
          columns={[
            { title: '北京时间', dataIndex: 'at', render: time, width: 180 },
            {
              title: '状态变更',
              width: 220,
              render: (_, row) => (
                <Space size={6} wrap>
                  <Tag color={statusColor(row.previousStatus)}>{statusLabel(row.previousStatus)}</Tag>
                  <span className="risk-muted">→</span>
                  <Tag color={statusColor(row.status)}>{statusLabel(row.status)}</Tag>
                  {row.auto && <Tag color="gold">自动升级</Tag>}
                  {Number(row.blockedUntil || 0) > 0 && <Tag color="volcano">至 {time(Number(row.blockedUntil))}</Tag>}
                </Space>
              ),
            },
            { title: '原因', dataIndex: 'reason', render: (value: string) => <span className="risk-wrap">{value}</span> },
          ]}
        />
      </RiskSection>
    </div>
  );

  return (
    <div className="risk-detail-shell">
      <div className="risk-detail-heading">
        <div>
          <h2>{detail.displayName || '账户画像'}</h2>
          <Space size={[6, 6]} wrap>
            <code className="risk-code-pill">{detail.id}</code>
            {detail.email && <span>{detail.email}</span>}
            {detail.nickname && detail.nickname !== detail.displayName && <span>昵称 · {detail.nickname}</span>}
            {(detail.tags || []).map(tag => <Tag key={tag} color="purple">{tag}</Tag>)}
          </Space>
        </div>
        <Space size={[6, 6]} wrap>
          <Tag color={riskColor(detail.score)}>{detail.score} 分 · {riskLabel(detail.score)}</Tag>
          <Tag color={statusColor(detail.status)}>{statusLabel(detail.status)}</Tag>
          {detail.status === 'blocked' && Number(detail.blockedUntil || 0) > 0 && <Tag color="volcano">临时限制至 {time(Number(detail.blockedUntil))}</Tag>}
          <Tag color={detail.humanChallenge?.bypass ? 'green' : detail.humanChallenge?.pending ? 'orange' : detail.lastHumanVerifiedAt ? 'blue' : 'default'}>
            {human?.bypass ? '验证码已放行' : human?.pending ? '验证码待通过' : detail.lastHumanVerifiedAt ? '有验证通过记录' : '无验证记录'}
          </Tag>
        </Space>
      </div>
      {detail.dailyEstimated && <Alert type="warning" showIcon title="升级日统计为保守估算" description="为防止升级后额度被重复使用，首次切换日合并相交的旧 UTC 日计数，可能高于真实当日值，下一北京时间自然日恢复新口径" />}
      {Boolean(detail.deletedAt) && <Alert type={detail.deletionPending ? 'warning' : 'info'} showIcon title={detail.deletionPending ? '账户已停用，关联数据清理待完成' : '账户已永久注销'} description={detail.deletionPending ? '所有会话已撤销，服务端会自动重试，也可在“高影响操作”中手动重试清理' : `注销时间：${time(detail.deletedAt!)}，此页仅保留风控追溯记录`} />}
      <Tabs
        className="risk-detail-tabs"
        tabBarGutter={24}
        key={detail.id}
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          { key: 'overview', label: '行为证据', children: <div className="risk-tab-content"><RiskProfileOverview detail={detail} onInspect={inspect} onOpenRoom={onOpenRoom} onOpenIp={onOpenIp} />{requestsTab}</div> },
          { key: 'records', label: '身份与记录', children: <Collapse activeKey={recordSections} onChange={keys => setRecordSections(typeof keys === 'string' ? [keys] : keys)} items={[
            { key: 'identity', label: '账户身份与评分规则', children: identityTab },
            { key: 'rooms', label: '房间与昵称记录', children: roomsTab },
            { key: 'network', label: '登录、会话与网络记录', children: networkTab },
          ]} /> },
          { key: 'decision', label: '复核处置', children: decisionTab },
        ]}
      />
    </div>
  );
}

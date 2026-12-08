import type { ReactNode } from 'react';
import {
  ApiOutlined,
  BugOutlined,
  CloudServerOutlined,
  DashboardOutlined,
  FileTextOutlined,
  NotificationOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  SoundOutlined,
} from '@ant-design/icons';
import type { AdminTabId } from './types';

export const LIST_PAGE_SIZE = 15;
export const AUDIT_PAGE_SIZE = 10;

/**
 * 操作审计类型筛选（大类；value 为分组 key，服务端展开为多个 action）
 * 列表文案仍按单条 action 细粒度显示
 */
export const AUDIT_ACTION_OPTIONS: { value: string; label: string }[] = [
  { value: 'auth', label: '登录 / 退出' },
  { value: 'oauth', label: '第三方授权 / 绑定' },
  { value: 'account', label: '账号与入口' },
  { value: 'risk', label: '风控处置' },
  { value: 'config', label: '系统与运维配置' },
  { value: 'notify', label: '公告 / 广播' },
  { value: 'donation', label: '捐赠名单' },
  { value: 'room', label: '房间管理' },
  { value: 'ban', label: '全站封禁' },
  { value: 'guard', label: '防护拦截' },
  { value: 'report', label: '错误上报' },
];

export const ADMIN_TABS: { id: AdminTabId; label: string; icon: ReactNode }[] = [
  { id: 'overview', label: '数据概览', icon: <DashboardOutlined /> },
  { id: 'music', label: '音源与 AI', icon: <ApiOutlined /> },
  { id: 'rooms', label: '房间管理', icon: <SoundOutlined /> },
  { id: 'health', label: '运维诊断', icon: <CloudServerOutlined /> },
  { id: 'security', label: '风控与封禁', icon: <SafetyCertificateOutlined /> },
  { id: 'reports', label: '反馈与上报', icon: <BugOutlined /> },
  { id: 'audit', label: '操作审计', icon: <FileTextOutlined /> },
  { id: 'operations', label: '内容运营', icon: <NotificationOutlined /> },
  { id: 'settings', label: '系统设置', icon: <SettingOutlined /> },
];

export const TAB_META: Record<AdminTabId, { title: string; description: string }> = {
  overview: { title: '数据概览', description: '全站实时负载、核心资源遥测与多维活跃趋势' },
  music: { title: '音源与 AI', description: 'Meting 上游健康、自定义音源熔断与 AI 模型池调度恢复' },
  rooms: { title: '房间管理', description: '实时房间巡检、成员治理、常驻审批与安全管控' },
  health: { title: '运维诊断', description: '全站健康评分、孤儿数据清理与免 SSH 脱敏运行告警流' },
  security: { title: '风控与封禁', description: '账户风险画像、请求额度治理与全站 IP / 设备封禁' },
  reports: { title: '反馈与上报', description: '用户故障快照排查、意见反馈处理与方案回复' },
  audit: { title: '操作审计', description: '关键管理操作与拦截留痕（保留 15 天，支持筛选导出）' },
  operations: { title: '内容运营', description: '首页站点公告（实时预览）、全站/定向房间广播与捐赠名单维护' },
  settings: { title: '系统设置', description: '运行配置、AI 厂商与模型池、安全凭据及在线系统升级' },
};

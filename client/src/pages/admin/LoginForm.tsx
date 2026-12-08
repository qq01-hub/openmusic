import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  GithubOutlined,
  LockOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { App, Button, Divider, Form, Input, Space, Typography } from 'antd';
import { adminFetch } from './utils';
import { LinuxDoIcon } from './brandIcons';

const LINUXDO_LOGIN_ERRORS: Record<string, string> = {
  denied: '这个 Linux.do 账号还没有绑定管理员，请先用账号密码登录后在后台绑定',
  locked: '登录尝试过于频繁，请稍后再试',
  error: 'Linux.do 登录失败，请稍后再试',
  expired: '登录已过期，请重试',
};

const GITHUB_LOGIN_ERRORS: Record<string, string> = {
  denied: '这个 GitHub 账号还没有绑定管理员，请先用账号密码登录后在后台绑定',
  locked: '登录尝试过于频繁，请稍后再试',
  error: 'GitHub 登录失败，请稍后再试',
  expired: '登录已过期，请重试',
};

export default function LoginForm({ onLoggedIn }: { onLoggedIn: () => void }) {
  const { message } = App.useApp();
  const reduced = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const [linuxdoEnabled, setLinuxdoEnabled] = useState(false);
  const [githubEnabled, setGithubEnabled] = useState(false);

  useEffect(() => {
    void adminFetch<{ enabled: boolean }>('/api/admin/linuxdo/status')
      .then((status) => setLinuxdoEnabled(Boolean(status.enabled)))
      .catch(() => setLinuxdoEnabled(false));
    void adminFetch<{ enabled: boolean }>('/api/admin/github/status')
      .then((status) => setGithubEnabled(Boolean(status.enabled)))
      .catch(() => setGithubEnabled(false));

    const url = new URL(window.location.href);
    const linuxdoResult = url.searchParams.get('linuxdo');
    const githubResult = url.searchParams.get('github');
    if (linuxdoResult && linuxdoResult !== 'login_ok') {
      message.error(LINUXDO_LOGIN_ERRORS[linuxdoResult] || 'Linux.do 登录失败');
    } else if (githubResult && githubResult !== 'login_ok') {
      message.error(GITHUB_LOGIN_ERRORS[githubResult] || 'GitHub 登录失败');
    }
    if (linuxdoResult || githubResult) {
      url.searchParams.delete('linuxdo');
      url.searchParams.delete('github');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  }, [message]);

  const submit = async (values: { username: string; password: string }) => {
    if (busy) return;
    setBusy(true);
    try {
      await adminFetch('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ username: values.username.trim(), password: values.password }),
      });
      onLoggedIn();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '登录失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-login-scene">
      <div className="admin-login-orb admin-login-orb--a" aria-hidden="true" />
      <div className="admin-login-orb admin-login-orb--b" aria-hidden="true" />
      <motion.div
        className="admin-login-card"
        initial={reduced ? false : { opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="admin-login-brand">
          <span className="admin-login-brand__icon">
            <SafetyCertificateOutlined />
          </span>
          <div>
            <Typography.Title level={4} style={{ margin: 0, color: '#0f172a', letterSpacing: -0.4 }}>
              OpenMusic 运维控制台
            </Typography.Title>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              受保护的管理员安全入口
            </Typography.Text>
          </div>
        </div>

        <Form layout="vertical" onFinish={submit} requiredMark={false} size="large">
          <Form.Item
            name="username"
            rules={[{ required: true, message: '请输入管理员账号' }]}
            style={{ marginBottom: 14 }}
          >
            <Input
              prefix={<UserOutlined style={{ color: '#94a3b8' }} />}
              placeholder="管理员账号"
              autoFocus
              autoComplete="username"
              spellCheck={false}
            />
          </Form.Item>
          <Form.Item
            name="password"
            rules={[{ required: true, message: '请输入密码' }]}
            style={{ marginBottom: 20 }}
          >
            <Input.Password
              prefix={<LockOutlined style={{ color: '#94a3b8' }} />}
              placeholder="密码"
              autoComplete="current-password"
            />
          </Form.Item>
          <Form.Item style={{ marginBottom: (linuxdoEnabled || githubEnabled) ? 14 : 0 }}>
            <Button type="primary" htmlType="submit" block loading={busy} style={{ height: 42, fontWeight: 600 }}>
              安全登录
            </Button>
          </Form.Item>
        </Form>

        {(linuxdoEnabled || githubEnabled) && (
          <>
            <Divider style={{ margin: '8px 0 16px', fontSize: 12, color: '#94a3b8' }}>或使用已绑定账号</Divider>
            <Space orientation="vertical" size={10} style={{ width: '100%' }}>
              {linuxdoEnabled && (
                <Button
                  block
                  size="large"
                  icon={<LinuxDoIcon />}
                  onClick={() => { window.location.href = '/api/admin/linuxdo/login/start'; }}
                >
                  使用 Linux.do 登录
                </Button>
              )}
              {githubEnabled && (
                <Button
                  block
                  size="large"
                  icon={<GithubOutlined />}
                  onClick={() => { window.location.href = '/api/admin/github/login/start'; }}
                >
                  使用 GitHub 登录
                </Button>
              )}
            </Space>
          </>
        )}
      </motion.div>
    </div>
  );
}

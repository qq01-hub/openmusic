export function getAccountAccessBackView(
  view: string,
  hasAccount: boolean,
): 'welcome' | 'methods' | 'manage' {
  if (view === 'methods') return 'welcome';
  return hasAccount ? 'manage' : 'methods';
}

const ACTIVE_AUTH_FLOW_VIEWS = new Set([
  'methods',
  'email-login',
  'email-register',
  'email-reset',
  'email-bind',
  'wechat-login',
  'wechat-bind',
]);

/**
 * 收到后台鉴权失效广播时，若用户已在登录/注册/找回密码/绑定表单页操作，
 * 保留当前视图避免切换邮箱查验证码回切页面时被打断重置回欢迎页。
 */
export function shouldPreserveAccountAccessViewOnAuthRequired(view: string): boolean {
  return ACTIVE_AUTH_FLOW_VIEWS.has(view);
}

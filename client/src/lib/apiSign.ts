const PUBLIC_API_PATHS = new Set([
  '/api/health', '/api/app-version', '/api/site-announcement', '/api/site-seo',
  '/api/donations', '/api/session/bootstrap', '/api/auth/email/code', '/api/auth/email/register',
  '/api/auth/email/login', '/api/auth/logout', '/api/auth/delete', '/api/auth/session',
  '/api/auth/email/password-reset/code', '/api/auth/email/password-reset',
  '/api/auth/providers', '/api/auth/human-challenge', '/api/auth/wechat/account', '/api/auth/refresh',
  '/api/auth/device-login', '/api/auth/device-migrate', '/api/auth/device-mismatch', '/api/auth/wechat/start', '/api/auth/wechat/qr', '/api/auth/wechat/poll',
  '/api/auth/github/start', '/api/auth/github/callback', '/api/auth/github/status', '/api/auth/github/client-exchange',
  '/api/auth/linuxdo/start', '/api/auth/linuxdo/callback', '/api/auth/linuxdo/status', '/api/auth/linuxdo/client-exchange',
]);

export function isPublicRoomCoverPath(pathname: string, method = 'GET'): boolean {
  return method.toUpperCase() === 'GET' && /^\/api\/rooms\/[a-z0-9_-]{4,64}\/cover$/iu.test(pathname);
}

function isPublicCoverParsedUrl(parsed: URL, origin: string, method = 'GET'): boolean {
  return method.toUpperCase() === 'GET' && parsed.origin === origin && parsed.pathname === '/api/meting'
    && parsed.searchParams.getAll('type').length === 1 && parsed.searchParams.get('type') === 'pic'
    && ['netease', 'tencent', 'kugou', 'qishui'].includes(parsed.searchParams.get('server') || '')
    && /^[A-Za-z0-9_-]{1,200}$/u.test(parsed.searchParams.get('id') || '')
    && [...parsed.searchParams.keys()].every(key => ['server', 'type', 'id', 'size'].includes(key));
}

export function isPublicCoverUrl(url: string, method = 'GET'): boolean {
  if (!url || !url.includes('/api/meting')) return false;
  try {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const parsed = new URL(url, origin);
    return isPublicCoverParsedUrl(parsed, origin, method);
  } catch { return false; }
}

export function needsApiSign(url: string, method = 'GET'): boolean {
  if (!url || !url.includes('/api/')) return false;
  try {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const parsed = new URL(url, origin);
    const pathname = parsed.pathname.toLowerCase();
    if (parsed.origin !== origin || !pathname.startsWith('/api/')) return false;
    if (PUBLIC_API_PATHS.has(pathname)) return false;
    if (isPublicCoverParsedUrl(parsed, origin, method)) return false;
    if (pathname.startsWith('/api/admin/') || pathname.startsWith('/api/setup/')) return false;
    if (pathname === '/api/rooms' && method.toUpperCase() === 'GET') return false;
    if (isPublicRoomCoverPath(pathname, method)) return false;
    return true;
  } catch { return false; }
}

const OAUTH_PROTOCOL_SCHEME = 'openmusic';
const VALID_PROVIDERS = new Set(['github', 'linuxdo']);
const VALID_PURPOSES = new Set(['account-login', 'account-bind', 'bind', 'recover']);
const TICKET_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

function parseOAuthCallbackUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${OAUTH_PROTOCOL_SCHEME}:`) return null;
  if (parsed.hostname.toLowerCase() !== 'auth') return null;
  if (parsed.pathname !== '/callback') return null;
  const provider = String(parsed.searchParams.get('provider') || '').trim().toLowerCase();
  const ticket = String(parsed.searchParams.get('ticket') || '').trim();
  const rawPurpose = String(parsed.searchParams.get('purpose') || '').trim();
  if (!VALID_PROVIDERS.has(provider) || !TICKET_PATTERN.test(ticket)) return null;
  return {
    provider,
    ticket,
    ...(VALID_PURPOSES.has(rawPurpose) ? { purpose: rawPurpose } : {}),
  };
}

function isOAuthOpenUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === `${OAUTH_PROTOCOL_SCHEME}:`
      && parsed.hostname.toLowerCase() === 'auth'
      && parsed.pathname === '/open';
  } catch {
    return false;
  }
}

function findOAuthUrlInArgv(argv) {
  if (!Array.isArray(argv)) return '';
  for (const arg of argv) {
    if (typeof arg !== 'string') continue;
    const trimmed = arg.trim();
    if (!trimmed.toLowerCase().startsWith(`${OAUTH_PROTOCOL_SCHEME}://`)) continue;
    if (parseOAuthCallbackUrl(trimmed) || isOAuthOpenUrl(trimmed)) return trimmed;
  }
  return '';
}

module.exports = {
  OAUTH_PROTOCOL_SCHEME,
  parseOAuthCallbackUrl,
  isOAuthOpenUrl,
  findOAuthUrlInArgv,
};

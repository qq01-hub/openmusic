/**
 * 从 GitHub Releases 同步真实版本更新历史，并以仓库内置快照作为零延迟兜底。
 */
import { CHANGELOG_HISTORY } from './changelogHistory.js';

const GITHUB_RELEASES_API = 'https://api.github.com/repos/qq01-hub/openmusic/releases?per_page=30';
const REFRESH_TTL_MS = 30 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;
const MAX_RELEASES = 30;

function loadSnapshot() {
  if (!Array.isArray(CHANGELOG_HISTORY)) return [];
  return CHANGELOG_HISTORY
    .filter((item) => item && typeof item.version === 'string' && item.version.trim())
    .map((item) => ({
      version: String(item.version).trim(),
      date: String(item.date || '').slice(0, 10),
      url: String(item.url || `https://github.com/qq01-hub/openmusic/releases/tag/${encodeURIComponent(item.version)}`),
      items: Array.isArray(item.items)
        ? item.items.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6)
        : [],
    }))
    .slice(0, MAX_RELEASES);
}

const SNAPSHOT_RELEASES = loadSnapshot();
const SNAPSHOT_BY_VERSION = new Map(SNAPSHOT_RELEASES.map((entry) => [entry.version, entry]));

let cachedReleases = SNAPSHOT_RELEASES;
let lastFetchedAt = 0;
let inFlight = null;

export function parseGithubReleaseBody(body) {
  const lines = String(body || '').split(/\r?\n/);
  const items = [];
  for (let line of lines) {
    line = line.trim();
    if (!line) continue;
    if (/^\*\*Full Changelog\*\*/i.test(line)) continue;
    if (/^#{1,6}\s/.test(line)) continue;
    if (/^[-*]\s+/.test(line)) {
      const cleaned = line
        .replace(/^[-*]\s+/, '')
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\\([A-Za-z0-9]+)/g, '$1')
        .trim();
      if (cleaned) items.push(cleaned);
    }
  }
  if (items.length > 0) return items.slice(0, 6);

  const plain = String(body || '')
    .replace(/\*\*Full Changelog\*\*[\s\S]*$/i, '')
    .replace(/^#+\s.*$/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
  return plain ? [plain.slice(0, 240)] : [];
}

function mergeGithubReleases(apiList) {
  if (!Array.isArray(apiList) || apiList.length === 0) return cachedReleases;
  const merged = [];
  const seen = new Set();

  for (const rel of apiList) {
    if (!rel || rel.draft) continue;
    const version = String(rel.tag_name || '').trim();
    if (!version || seen.has(version)) continue;
    seen.add(version);

    const fallback = SNAPSHOT_BY_VERSION.get(version);
    const parsedItems = parseGithubReleaseBody(rel.body);
    const items = parsedItems.length > 0
      ? parsedItems
      : (fallback?.items?.length ? fallback.items : ['常规优化与问题修复，详见 GitHub 提交对比']);

    merged.push({
      version,
      date: String(rel.published_at || rel.created_at || fallback?.date || '').slice(0, 10),
      url: String(rel.html_url || fallback?.url || `https://github.com/qq01-hub/openmusic/releases/tag/${encodeURIComponent(version)}`),
      items,
    });
    if (merged.length >= MAX_RELEASES) break;
  }

  return merged.length > 0 ? merged : cachedReleases;
}

export function triggerChangelogRefresh() {
  const now = Date.now();
  if (inFlight || (lastFetchedAt > 0 && now - lastFetchedAt < REFRESH_TTL_MS)) {
    return inFlight;
  }
  inFlight = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const headers = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'OpenMusic-Server',
      };
      const ghToken = String(process.env.GITHUB_TOKEN || '').trim();
      if (ghToken) headers.Authorization = `Bearer ${ghToken}`;

      const res = await fetch(GITHUB_RELEASES_API, {
        headers,
        redirect: 'error',
        signal: controller.signal,
      });
      if (!res.ok) return cachedReleases;
      const data = await res.json();
      cachedReleases = mergeGithubReleases(data);
      lastFetchedAt = Date.now();
      return cachedReleases;
    } catch {
      lastFetchedAt = Date.now() - REFRESH_TTL_MS + 5 * 60 * 1000;
      return cachedReleases;
    } finally {
      clearTimeout(timer);
      inFlight = null;
    }
  })();
  return inFlight;
}

/** 同步返回当前可用版本历史，并在过期时后台异步刷新 GitHub Releases */
export function getChangelogReleases() {
  void triggerChangelogRefresh();
  return cachedReleases;
}

export function getSnapshotChangelogReleases() {
  return SNAPSHOT_RELEASES;
}

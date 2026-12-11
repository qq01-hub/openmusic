import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const serverSource = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
const verifyModalSource = readFileSync(new URL('../client/src/components/QishuiSecondVerifyModal.tsx', import.meta.url), 'utf8');
const modalSource = readFileSync(new URL('../client/src/components/MusicContributionModal.tsx', import.meta.url), 'utf8');
const roomPanelSource = readFileSync(new URL('../client/src/components/RoomMusicAccountPanel.tsx', import.meta.url), 'utf8');
const qrLibSource = readFileSync(new URL('../client/src/lib/musicAccountQr.ts', import.meta.url), 'utf8');
const secondVerifyEmbeds = [['MusicContributionModal.tsx', modalSource], ['RoomMusicAccountPanel.tsx', roomPanelSource]];

function verificationSandbox() {
  const match = qrLibSource.match(/export const MUSIC_VERIFICATION_SANDBOX\s*=\s*['"]([^'"]+)['"]/);
  assert.ok(match, '缺少验证 iframe 权限常量 MUSIC_VERIFICATION_SANDBOX');
  return match[1];
}

const assetRouteStart = serverSource.indexOf("app.get('/api/music-account-contribution/qr/verify/:asset'");

function routeBlock(source, marker) {
  const start = source.indexOf(marker);
  if (start < 0) return '';
  const end = source.indexOf('\n});', start);
  return source.slice(start, end < 0 ? source.length : end);
}

test('二次验证静态资源路由与会话身份解耦，iframe 子资源不会因 401 中断脚本', () => {
  assert.ok(assetRouteStart >= 0, '缺少汽水验证静态资源路由');
  const block = routeBlock(serverSource, "app.get('/api/music-account-contribution/qr/verify/:asset'");
  assert.equal(block.includes('requireSessionIdentity('), false);
  for (const asset of ['security_host.html', 'react.js', 'react-dom.js', 'sdk-glue.js', 'bdms.js']) {
    assert.ok(block.includes(`'${asset}'`), `白名单缺少 ${asset}`);
  }
});

test('扫码验证桥接接口仍然强制校验会话身份', () => {
  for (const route of ['start', 'request', 'complete']) {
    const block = routeBlock(serverSource, `app.post('/api/music-account-contribution/qr/verify/${route}'`);
    assert.ok(block.length > 0, `缺少 /verify/${route} 路由`);
    assert.equal(block.includes('requireSessionIdentity('), true, `/verify/${route} 必须校验会话身份`);
  }
});

test('二次验证 iframe 保留官方 SDK 所需的脚本与同源权限', () => {
  const sandbox = verificationSandbox();
  const tokens = sandbox.split(/\s+/).filter(Boolean);
  assert.ok(verifyModalSource.includes('MUSIC_VERIFICATION_SANDBOX'), 'QishuiSecondVerifyModal.tsx 未引用统一权限常量');
  assert.ok(verifyModalSource.includes('sandbox={MUSIC_VERIFICATION_SANDBOX}'), 'QishuiSecondVerifyModal.tsx 未使用统一权限常量');
  assert.ok(verifyModalSource.includes('ref={frameRef}'), 'QishuiSecondVerifyModal.tsx 未透传 iframe ref');
  for (const token of ['allow-scripts', 'allow-same-origin', 'allow-forms', 'allow-popups', 'allow-popups-to-escape-sandbox']) {
    assert.ok(tokens.includes(token), `验证 iframe 缺少 ${token}`);
  }
  assert.equal(tokens.includes('allow-same-origin'), true, '验证 iframe 仍是 opaque origin');
  for (const [name, source] of secondVerifyEmbeds) {
    assert.ok(source.includes('<QishuiSecondVerifyModal'), `${name} 未使用统一汽水安全验证弹窗组件`);
    assert.ok(source.includes('frameRef={secondVerifyFrameRef}'), `${name} 未透传 secondVerifyFrameRef`);
    assert.ok(source.includes('event.source !== secondVerifyFrameRef.current?.contentWindow'), `${name} 缺少 iframe contentWindow 来源校验`);
  }
});

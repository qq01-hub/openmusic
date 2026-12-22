import test from 'node:test';
import assert from 'node:assert/strict';
import {
  claimWechatLoginProof,
  createWechatLoginProof,
  mountWechatFileHelperProxy,
  verifyWechatLoginProof,
  WECHAT_LOGIN_PROOF_TTL_SEC,
} from './wechatFileHelperProxy.js';

test('微信扫码证明只能由服务端签发并包含短期身份信息', () => {
  const issuedAt = Date.now();
  const token = createWechatLoginProof('001234567890', {
    now: () => issuedAt,
    nonce: () => 'fixed-test-nonce',
  });
  const proof = verifyWechatLoginProof(token);
  assert.equal(proof.uin, '001234567890');
  assert.equal(proof.nonce, 'fixed-test-nonce');
  assert.equal(proof.exp, Math.floor(issuedAt / 1000) + WECHAT_LOGIN_PROOF_TTL_SEC);
  assert.equal(verifyWechatLoginProof(`${token}tampered`), null);
});

test('微信登录证明只能成功消费一次，并以证明中的 UIN 为准', async () => {
  const proof = verifyWechatLoginProof(createWechatLoginProof('001234567890', {
    nonce: () => 'single-use-test-nonce',
  }));
  const claimedKeys = new Set();
  const store = {
    async set(key, value, options) {
      assert.equal(value, '1');
      assert.equal(options.NX, true);
      assert.equal(options.EX, WECHAT_LOGIN_PROOF_TTL_SEC);
      if (claimedKeys.has(key)) return null;
      claimedKeys.add(key);
      return 'OK';
    },
  };

  const first = await claimWechatLoginProof(proof, store);
  assert.equal(first.uin, '001234567890');
  assert.equal(await claimWechatLoginProof(proof, store), null);
});

test('微信文件助手代理按账号租户隔离登录 Cookie 池，避免跨账号串用', async () => {
  const routes = [];
  const mockApp = {
    use(prefix, handler) {
      routes.push({ prefix, handler });
    },
  };
  const upstreamCookiesSeen = [];
  const mockFetch = async (url, init) => {
    if (String(url).includes('webwxnewloginpage')) {
      const headers = new Headers({ 'content-type': 'application/xml' });
      headers.getSetCookie = () => [
        'wxsid=shared-sid-1; Path=/',
        'wxuin=99887766; Path=/',
        'webwx_data_ticket=tenant-a-secret-ticket; Path=/',
      ];
      return {
        status: 200,
        headers,
        arrayBuffer: async () => Buffer.from('<error><ret>0</ret><wxsid>shared-sid-1</wxsid><wxuin>99887766</wxuin></error>'),
      };
    }
    upstreamCookiesSeen.push(init?.headers?.Cookie || '');
    return {
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      arrayBuffer: async () => Buffer.from('{"BaseResponse":{"Ret":0}}'),
    };
  };

  mountWechatFileHelperProxy(mockApp, mockFetch, {
    requireAuth: (req) => {
      req.wxProxyTenantId = req.headers['x-test-tenant'];
      return true;
    },
  });
  const wxProxyHandler = routes.find((route) => route.prefix === '/wx-proxy').handler;

  const invoke = async (req) => new Promise((resolve) => {
    const res = {
      headersSent: false,
      statusCode: 200,
      headers: new Map(),
      set(key, value) { this.headers.set(String(key).toLowerCase(), value); },
      setHeader(key, value) { this.headers.set(String(key).toLowerCase(), value); },
      append() {},
      type() { return this; },
      status(code) { this.statusCode = code; return this; },
      send(body) { this.headersSent = true; resolve({ statusCode: this.statusCode, body }); },
      end(body) { this.headersSent = true; resolve({ statusCode: this.statusCode, body }); },
    };
    wxProxyHandler(req, res);
  });

  await invoke({
    method: 'GET',
    originalUrl: '/wx-proxy/https://szfilehelper.weixin.qq.com/cgi-bin/mmwebwx-bin/webwxnewloginpage?ticket=1',
    headers: { 'x-test-tenant': 'account-a' },
  });
  await invoke({
    method: 'POST',
    originalUrl: '/wx-proxy/https://szfilehelper.weixin.qq.com/cgi-bin/mmwebwx-bin/webwxinit',
    headers: { 'x-test-tenant': 'account-a', cookie: 'wxsid=shared-sid-1; wxuin=99887766' },
    body: Buffer.from('{}'),
  });
  await invoke({
    method: 'POST',
    originalUrl: '/wx-proxy/https://szfilehelper.weixin.qq.com/cgi-bin/mmwebwx-bin/webwxinit',
    headers: { 'x-test-tenant': 'account-b', cookie: 'wxsid=shared-sid-1; wxuin=99887766' },
    body: Buffer.from('{}'),
  });

  assert.match(upstreamCookiesSeen[0], /webwx_data_ticket=tenant-a-secret-ticket/);
  assert.doesNotMatch(upstreamCookiesSeen[1], /tenant-a-secret-ticket/);
});


test('微信表情静态 CDN 代理仅放行只读白名单、剥离 Cookie 并自动升级可 HTTPS 域名', async () => {
  const routes = [];
  const mockApp = {
    use(prefix, handler) {
      routes.push({ prefix, handler });
    },
  };
  const seenCalls = [];
  const mockFetch = async (url, init) => {
    seenCalls.push({ url: String(url), method: init?.method, headers: init?.headers || {} });
    const headers = new Headers({
      'content-type': 'application/octet-stream',
      'set-cookie': 'evil=1; Path=/',
    });
    headers.getSetCookie = () => ['evil=1; Path=/'];
    return {
      status: 200,
      headers,
      arrayBuffer: async () => Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    };
  };

  mountWechatFileHelperProxy(mockApp, mockFetch, {
    requireAuth: (req) => {
      req.wxProxyTenantId = 'account-a';
      return true;
    },
  });
  const wxProxyHandler = routes.find((route) => route.prefix === '/wx-proxy').handler;

  const invoke = async (req) => new Promise((resolve) => {
    const appendedCookies = [];
    const res = {
      headersSent: false,
      statusCode: 200,
      headers: new Map(),
      set(key, value) { this.headers.set(String(key).toLowerCase(), value); },
      setHeader(key, value) { this.headers.set(String(key).toLowerCase(), value); },
      append(key, value) {
        if (String(key).toLowerCase() === 'set-cookie') appendedCookies.push(value);
      },
      type() { return this; },
      status(code) { this.statusCode = code; return this; },
      send(body) { this.headersSent = true; resolve({ statusCode: this.statusCode, body, headers: this.headers, appendedCookies }); },
      end(body) { this.headersSent = true; resolve({ statusCode: this.statusCode, body, headers: this.headers, appendedCookies }); },
    };
    wxProxyHandler(req, res);
  });

  // 1) vweixinf.tc.qq.com 仅允许 GET/HEAD 访问 /<n>/<n>/stodownload，且绝不透传 Cookie / Set-Cookie
  const vweixinfRes = await invoke({
    method: 'GET',
    originalUrl: '/wx-proxy/http://vweixinf.tc.qq.com/110/20401/stodownload?m=abc123&ef=1',
    headers: { cookie: 'wxsid=secret-sid; wxuin=12345; webwx_data_ticket=secret' },
  });
  assert.equal(vweixinfRes.statusCode, 200);
  assert.equal(seenCalls[0].url, 'http://vweixinf.tc.qq.com/110/20401/stodownload?m=abc123&ef=1');
  assert.equal(seenCalls[0].headers.Cookie, undefined);
  assert.equal(seenCalls[0].headers.mmweb_appid, undefined);
  assert.equal(vweixinfRes.appendedCookies.length, 0);
  assert.equal(vweixinfRes.headers.get('x-content-type-options'), 'nosniff');

  // 2) wxapp.tc.qq.com 的 http:// 自动升级为 https://，且剥离 Cookie
  const wxappRes = await invoke({
    method: 'GET',
    originalUrl: '/wx-proxy/http://wxapp.tc.qq.com/262/20304/stodownload?m=def456',
    headers: { cookie: 'wxsid=secret-sid; wxuin=12345' },
  });
  assert.equal(wxappRes.statusCode, 200);
  assert.equal(seenCalls[1].url, 'https://wxapp.tc.qq.com/262/20304/stodownload?m=def456');
  assert.equal(seenCalls[1].headers.Cookie, undefined);

  // 3) CDN 不允许 POST，vweixinf 不允许非 stodownload 路径
  const postCdnRes = await invoke({
    method: 'POST',
    originalUrl: '/wx-proxy/http://vweixinf.tc.qq.com/110/20401/stodownload?m=abc123',
    headers: {},
  });
  assert.equal(postCdnRes.statusCode, 405);

  const badPathRes = await invoke({
    method: 'GET',
    originalUrl: '/wx-proxy/http://vweixinf.tc.qq.com/other/path',
    headers: {},
  });
  assert.equal(badPathRes.statusCode, 400);

  // 4) 微信登录/API 域名仍然严格禁止 http://，非白名单域名与端口仍被拦截
  const httpApiRes = await invoke({
    method: 'GET',
    originalUrl: '/wx-proxy/http://szfilehelper.weixin.qq.com/cgi-bin/mmwebwx-bin/webwxsync',
    headers: {},
  });
  assert.equal(httpApiRes.statusCode, 400);

  const evilHostRes = await invoke({
    method: 'GET',
    originalUrl: '/wx-proxy/https://evil.tc.qq.com/110/20401/stodownload',
    headers: {},
  });
  assert.equal(evilHostRes.statusCode, 400);

  const portRes = await invoke({
    method: 'GET',
    originalUrl: '/wx-proxy/http://vweixinf.tc.qq.com:8080/110/20401/stodownload',
    headers: {},
  });
  assert.equal(portRes.statusCode, 400);
});

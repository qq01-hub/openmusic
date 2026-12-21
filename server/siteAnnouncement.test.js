import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSiteAnnouncementImageUrl } from './siteAnnouncement.js';

test('sanitizeSiteAnnouncementImageUrl: accepts empty, relative site path, and public HTTPS URL', () => {
  assert.deepEqual(sanitizeSiteAnnouncementImageUrl(''), { ok: true, value: '' });
  assert.deepEqual(sanitizeSiteAnnouncementImageUrl('   '), { ok: true, value: '' });
  assert.deepEqual(
    sanitizeSiteAnnouncementImageUrl('/announcement-alipay-redpacket.jpg'),
    { ok: true, value: '/announcement-alipay-redpacket.jpg' },
  );
  assert.deepEqual(
    sanitizeSiteAnnouncementImageUrl('https://cdn.example.com/banners/promo.png?v=1'),
    { ok: true, value: 'https://cdn.example.com/banners/promo.png?v=1' },
  );
});

test('sanitizeSiteAnnouncementImageUrl: rejects unsafe protocols, protocol-relative, traversal, and private hosts', () => {
  const invalidCases = [
    '//evil.example.com/a.png',
    '/../etc/passwd',
    '/a/../b.png',
    'http://cdn.example.com/a.png',
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    'https://localhost/a.png',
    'https://127.0.0.1/a.png',
    'https://10.0.0.1/a.png',
    'https://169.254.169.254/latest/meta-data/',
    'https://192.168.1.1/a.png',
    'https://user:pass@cdn.example.com/a.png',
    'relative/no-leading-slash.jpg',
    '/has space.jpg',
    '/back\\slash.jpg',
  ];
  for (const input of invalidCases) {
    const res = sanitizeSiteAnnouncementImageUrl(input);
    assert.equal(res.ok, false, `expected reject for ${input}`);
  }
});

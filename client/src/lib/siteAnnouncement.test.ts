import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeAnnouncementImageUrl, shouldAutoShowSiteAnnouncement } from './siteAnnouncement';

test('sanitizeAnnouncementImageUrl allows safe site paths and https URLs', () => {
  assert.equal(sanitizeAnnouncementImageUrl(''), '');
  assert.equal(sanitizeAnnouncementImageUrl('/announcement-alipay-redpacket.jpg'), '/announcement-alipay-redpacket.jpg');
  assert.equal(sanitizeAnnouncementImageUrl('https://music.qqovo.cn/banner.png'), 'https://music.qqovo.cn/banner.png');
});

test('sanitizeAnnouncementImageUrl rejects unsafe URLs', () => {
  assert.equal(sanitizeAnnouncementImageUrl('//evil.example.com/a.jpg'), '');
  assert.equal(sanitizeAnnouncementImageUrl('/../secret.jpg'), '');
  assert.equal(sanitizeAnnouncementImageUrl('http://example.com/a.jpg'), '');
  assert.equal(sanitizeAnnouncementImageUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeAnnouncementImageUrl('data:image/png;base64,abc'), '');
});

test('shouldAutoShowSiteAnnouncement supports image-only announcements', () => {
  assert.equal(
    shouldAutoShowSiteAnnouncement({
      enabled: true,
      id: 'a-img-only',
      title: '活动公告',
      text: '',
      imageUrl: '/announcement-alipay-redpacket.jpg',
    }),
    true,
  );
  assert.equal(
    shouldAutoShowSiteAnnouncement({
      enabled: true,
      id: 'a-invalid-img',
      title: '活动公告',
      text: '',
      imageUrl: 'javascript:alert(1)',
    }),
    false,
  );
});

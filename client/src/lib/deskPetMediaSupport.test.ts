import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areCornerPixelsOpaqueBlack,
  isWebKitWithoutWebmAlpha,
  markTransparentWebmSupported,
  markTransparentWebmUnsupported,
  resetTransparentWebmSupportForTests,
  supportsTransparentWebmVideo,
} from './deskPetMediaSupport';

test('isWebKitWithoutWebmAlpha identifies iOS/iPadOS browsers and macOS Safari accurately', () => {
  const iosSafari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1';
  const iosChrome = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/132.0.6834.100 Mobile/15E148 Safari/604.1';
  const iosWechat = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.55';
  const ipadDesktop = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15';
  const macSafari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15';

  const winChrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
  const winEdge = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 Edg/134.0.0.0';
  const androidChrome = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36';
  const macFirefox = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:135.0) Gecko/20100101 Firefox/135.0';

  assert.equal(isWebKitWithoutWebmAlpha(iosSafari, 5), true);
  assert.equal(isWebKitWithoutWebmAlpha(iosChrome, 5), true);
  assert.equal(isWebKitWithoutWebmAlpha(iosWechat, 5), true);
  assert.equal(isWebKitWithoutWebmAlpha(ipadDesktop, 5), true);
  assert.equal(isWebKitWithoutWebmAlpha(macSafari, 0), true);

  assert.equal(isWebKitWithoutWebmAlpha(winChrome, 0), false);
  assert.equal(isWebKitWithoutWebmAlpha(winEdge, 0), false);
  assert.equal(isWebKitWithoutWebmAlpha(androidChrome, 5), false);
  assert.equal(isWebKitWithoutWebmAlpha(macFirefox, 0), false);
});

test('areCornerPixelsOpaqueBlack distinguishes opaque black WebM fallback from real alpha', () => {
  const opaqueBlack = new Uint8ClampedArray([
    0, 0, 0, 255,
    2, 1, 3, 255,
    0, 0, 0, 255,
    4, 4, 5, 255,
  ]);
  const transparent = new Uint8ClampedArray([
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
  ]);
  const partialColor = new Uint8ClampedArray([
    0, 0, 0, 255,
    80, 120, 200, 255,
    0, 0, 0, 255,
    0, 0, 0, 255,
  ]);

  assert.equal(areCornerPixelsOpaqueBlack(opaqueBlack), true);
  assert.equal(areCornerPixelsOpaqueBlack(transparent), false);
  assert.equal(areCornerPixelsOpaqueBlack(partialColor), false);
});

test('runtime webm alpha flags override static detection cleanly', () => {
  resetTransparentWebmSupportForTests();
  markTransparentWebmUnsupported();
  assert.equal(supportsTransparentWebmVideo(), false);
  markTransparentWebmSupported();
  assert.equal(supportsTransparentWebmVideo(), true);
  resetTransparentWebmSupportForTests();
});

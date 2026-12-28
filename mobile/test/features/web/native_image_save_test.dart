import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:openmusic/features/web/native_image_save.dart';

void main() {
  const samplePngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const samplePngDataUrl = 'data:image/png;base64,$samplePngBase64';

  test('parseNativeSaveImageRequest accepts valid PNG/JPEG/WebP data URLs', () {
    final pngResult = parseNativeSaveImageRequest({
      'dataUrl': samplePngDataUrl,
      'filename': 'OpenMusic-房间听歌卡-今日-黑胶画报.png',
    });
    expect(pngResult.isOk, isTrue);
    expect(pngResult.request!.mimeType, 'image/png');
    expect(pngResult.request!.filename, 'OpenMusic-房间听歌卡-今日-黑胶画报.png');
    expect(pngResult.request!.bytes, base64Decode(samplePngBase64));

    final jpegBytes = Uint8List.fromList([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10]);
    final jpegResult = parseNativeSaveImageRequest({
      'dataUrl': 'data:image/jpeg;base64,${base64Encode(jpegBytes)}',
      'filename': 'card.png',
    });
    expect(jpegResult.isOk, isTrue);
    expect(jpegResult.request!.mimeType, 'image/jpeg');
    expect(jpegResult.request!.filename, 'card.jpg');

    final webpBytes = Uint8List.fromList([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    final webpResult = parseNativeSaveImageRequest({
      'dataUrl': 'data:image/webp;base64,${base64Encode(webpBytes)}',
      'filename': 'card',
    });
    expect(webpResult.isOk, isTrue);
    expect(webpResult.request!.mimeType, 'image/webp');
    expect(webpResult.request!.filename, 'card.webp');
  });

  test('parseNativeSaveImageRequest rejects non-image, spoofed magic bytes, and oversized data', () {
    final svgResult = parseNativeSaveImageRequest({
      'dataUrl': 'data:image/svg+xml;base64,${base64Encode(utf8.encode('<svg/>'))}',
      'filename': 'evil.svg',
    });
    expect(svgResult.isOk, isFalse);
    expect(svgResult.errorCode, 'INVALID_IMAGE');

    final spoofedPng = parseNativeSaveImageRequest({
      'dataUrl': 'data:image/png;base64,${base64Encode(utf8.encode('not-really-a-png'))}',
      'filename': 'fake.png',
    });
    expect(spoofedPng.isOk, isFalse);
    expect(spoofedPng.errorCode, 'INVALID_IMAGE');

    final invalidBase64 = parseNativeSaveImageRequest({
      'dataUrl': 'data:image/png;base64,!!!invalid!!!',
      'filename': 'bad.png',
    });
    expect(invalidBase64.isOk, isFalse);
    expect(invalidBase64.errorCode, 'INVALID_IMAGE');

    final oversizedBase64 = 'A' * (((maxNativeSaveImageBytes + 1024) ~/ 3) * 4);
    final tooLarge = parseNativeSaveImageRequest({
      'dataUrl': 'data:image/png;base64,$oversizedBase64',
      'filename': 'huge.png',
    });
    expect(tooLarge.isOk, isFalse);
    expect(tooLarge.errorCode, 'IMAGE_TOO_LARGE');
  });

  test('sanitizeNativeImageFilename strips path traversal and illegal characters', () {
    expect(
      sanitizeNativeImageFilename('../../evil/dir\\my:card*?.png', 'image/png'),
      'my-card--.png',
    );
    expect(
      sanitizeNativeImageFilename('...///', 'image/png'),
      'OpenMusic-card.png',
    );
    expect(
      sanitizeNativeImageFilename(null, 'image/jpeg'),
      'OpenMusic-card.jpg',
    );
  });
}

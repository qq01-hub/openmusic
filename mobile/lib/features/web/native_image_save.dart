import 'dart:convert';
import 'dart:typed_data';

/// 单张原生保存图片解码后的最大字节数（12 MB，兼容 1080×1440 含纹理噪声的高清 PNG）
const int maxNativeSaveImageBytes = 12 * 1024 * 1024;

/// 对应 12 MB 二进制数据的 Base64 最大字符数（含少量空白冗余）
const int _maxBase64Chars = ((maxNativeSaveImageBytes + 2) ~/ 3) * 4 + 64;

const Map<String, String> _allowedMimeExtensions = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

class NativeSaveImageRequest {
  const NativeSaveImageRequest({
    required this.bytes,
    required this.mimeType,
    required this.filename,
  });

  final Uint8List bytes;
  final String mimeType;
  final String filename;
}

class NativeSaveImageParseResult {
  const NativeSaveImageParseResult.ok(this.request) : errorCode = null;
  const NativeSaveImageParseResult.error(this.errorCode) : request = null;

  final NativeSaveImageRequest? request;
  final String? errorCode;

  bool get isOk => request != null && errorCode == null;
}

final RegExp _dataUrlPattern = RegExp(
  r'^data:(image/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$',
  caseSensitive: false,
);

bool matchesImageMagicBytes(Uint8List bytes, String mimeType) {
  switch (mimeType) {
    case 'image/png':
      return bytes.length >= 8 &&
          bytes[0] == 0x89 &&
          bytes[1] == 0x50 &&
          bytes[2] == 0x4E &&
          bytes[3] == 0x47 &&
          bytes[4] == 0x0D &&
          bytes[5] == 0x0A &&
          bytes[6] == 0x1A &&
          bytes[7] == 0x0A;
    case 'image/jpeg':
      return bytes.length >= 3 &&
          bytes[0] == 0xFF &&
          bytes[1] == 0xD8 &&
          bytes[2] == 0xFF;
    case 'image/webp':
      return bytes.length >= 12 &&
          bytes[0] == 0x52 &&
          bytes[1] == 0x49 &&
          bytes[2] == 0x46 &&
          bytes[3] == 0x46 &&
          bytes[8] == 0x57 &&
          bytes[9] == 0x45 &&
          bytes[10] == 0x42 &&
          bytes[11] == 0x50;
    default:
      return false;
  }
}

/// 清洗前端传入的文件名：去掉路径分隔符、控制字符与非法字符，并强制对齐白名单扩展名。
String sanitizeNativeImageFilename(String? rawName, String mimeType) {
  final ext = _allowedMimeExtensions[mimeType] ?? 'png';
  final input = (rawName ?? '').trim();
  // 只保留最后一段 basename，防止任何路径穿越
  final segments = input.split(RegExp(r'[/\\]+')).where((s) => s.isNotEmpty);
  var base = segments.isNotEmpty ? segments.last : '';

  // 去掉控制字符、非法文件名字符与首尾点号/空白
  base = base
      .replaceAll(RegExp(r'[\x00-\x1F\x7F]'), '')
      .replaceAll(RegExp(r'[<>:"/\\|?*]'), '-')
      .replaceAll(RegExp(r'\s+'), ' ')
      .trim();

  // 去掉已知图片后缀，统一按真实 MIME 补齐
  base = base.replaceFirst(
    RegExp(r'\.(?:png|jpe?g|webp)$', caseSensitive: false),
    '',
  );
  base = base.replaceAll(RegExp(r'^\.+|\.+$'), '').trim();

  if (base.isEmpty || base == '.' || base == '..') {
    base = 'OpenMusic-card';
  }

  final runes = base.runes.toList();
  if (runes.length > 72) {
    base = String.fromCharCodes(runes.take(72)).trim();
    if (base.isEmpty) base = 'OpenMusic-card';
  }

  return '$base.$ext';
}

/// 解析并校验来自可信 WebView 的 `saveImage` 载荷。
NativeSaveImageParseResult parseNativeSaveImageRequest(Object? raw) {
  if (raw is! Map) {
    return const NativeSaveImageParseResult.error('INVALID_IMAGE');
  }
  final dataUrl = raw['dataUrl'];
  if (dataUrl is! String || dataUrl.isEmpty) {
    return const NativeSaveImageParseResult.error('INVALID_IMAGE');
  }
  // 尽早按前缀与长度拒绝超大载荷，避免正则回溯或大内存拷贝
  final commaIndex = dataUrl.indexOf(',');
  if (commaIndex <= 0 || commaIndex > 64) {
    return const NativeSaveImageParseResult.error('INVALID_IMAGE');
  }
  final header = dataUrl.substring(0, commaIndex).toLowerCase();
  if (!header.startsWith('data:image/') || !header.endsWith(';base64')) {
    return const NativeSaveImageParseResult.error('INVALID_IMAGE');
  }
  final base64PartLength = dataUrl.length - commaIndex - 1;
  if (base64PartLength <= 0) {
    return const NativeSaveImageParseResult.error('INVALID_IMAGE');
  }
  if (base64PartLength > _maxBase64Chars) {
    return const NativeSaveImageParseResult.error('IMAGE_TOO_LARGE');
  }

  final match = _dataUrlPattern.firstMatch(dataUrl);
  if (match == null) {
    return const NativeSaveImageParseResult.error('INVALID_IMAGE');
  }
  final mimeType = match.group(1)!.toLowerCase();
  if (!_allowedMimeExtensions.containsKey(mimeType)) {
    return const NativeSaveImageParseResult.error('INVALID_IMAGE');
  }

  final normalizedBase64 = match.group(2)!.replaceAll(RegExp(r'[\r\n]'), '');
  Uint8List bytes;
  try {
    bytes = base64Decode(normalizedBase64);
  } on FormatException {
    return const NativeSaveImageParseResult.error('INVALID_IMAGE');
  }

  if (bytes.isEmpty) {
    return const NativeSaveImageParseResult.error('INVALID_IMAGE');
  }
  if (bytes.length > maxNativeSaveImageBytes) {
    return const NativeSaveImageParseResult.error('IMAGE_TOO_LARGE');
  }
  if (!matchesImageMagicBytes(bytes, mimeType)) {
    return const NativeSaveImageParseResult.error('INVALID_IMAGE');
  }

  final rawFilename = raw['filename'] is String ? raw['filename'] as String : null;
  final filename = sanitizeNativeImageFilename(rawFilename, mimeType);
  return NativeSaveImageParseResult.ok(
    NativeSaveImageRequest(
      bytes: bytes,
      mimeType: mimeType,
      filename: filename,
    ),
  );
}

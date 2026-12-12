#!/usr/bin/env node
/**
 * 一键生成 OpenMusic Android 专属正式 Release Keystore（PKCS12 / RSA 2048 / 25 年）
 * 并写入已被 .gitignore 忽略的 mobile/android/key.properties。
 *
 * 用法：
 *   node scripts/init-android-keystore.mjs [--cn="OpenMusic"] [--org="OpenMusic"] [--country=CN] [--alias=openmusic-release] [--force]
 */
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mobileRoot = path.resolve(__dirname, '..');
const androidDir = path.join(mobileRoot, 'android');

const args = process.argv.slice(2);
const force = args.includes('--force');
const readArg = (prefix, fallback) => {
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : fallback;
};

const alias = readArg('--alias=', 'openmusic-release');
const cn = readArg('--cn=', 'OpenMusic');
const org = readArg('--org=', 'OpenMusic');
const ou = readArg('--ou=', 'Release');
const country = readArg('--country=', 'CN');
const outPathArg = readArg('--out=', 'upload-keystore.jks');
const keyPropsPathArg = readArg('--props=', 'key.properties');

const keystorePath = path.isAbsolute(outPathArg)
  ? outPathArg
  : path.join(androidDir, outPathArg);
const keyPropsPath = path.isAbsolute(keyPropsPathArg)
  ? keyPropsPathArg
  : path.join(androidDir, keyPropsPathArg);

if ((existsSync(keystorePath) || existsSync(keyPropsPath)) && !force) {
  console.error(
    `检测到已有签名文件（${keystorePath} 或 ${keyPropsPath}）。\n` +
    '更换签名会导致已安装用户无法覆盖更新！如需覆盖重建请显式传入 --force。',
  );
  process.exit(1);
}

if (force && existsSync(keystorePath)) {
  rmSync(keystorePath, { force: true });
}

mkdirSync(path.dirname(keystorePath), { recursive: true });
mkdirSync(path.dirname(keyPropsPath), { recursive: true });

const storePassword = readArg('--password=', '') || randomBytes(18).toString('base64url');
const keyPassword = storePassword;

const sanitizeDn = (v) => String(v).replace(/[,=+<>#;\\"]/g, ' ').trim() || 'OpenMusic';
const dname = `CN=${sanitizeDn(cn)}, OU=${sanitizeDn(ou)}, O=${sanitizeDn(org)}, C=${sanitizeDn(country).slice(0, 2).toUpperCase() || 'CN'}`;

const gen = spawnSync(
  'keytool',
  [
    '-genkeypair',
    '-v',
    '-storetype', 'PKCS12',
    '-keystore', keystorePath,
    '-alias', alias,
    '-keyalg', 'RSA',
    '-keysize', '2048',
    '-validity', '9125',
    '-storepass', storePassword,
    '-keypass', keyPassword,
    '-dname', dname,
  ],
  { stdio: 'inherit' },
);
if ((gen.status ?? 1) !== 0) {
  console.error('keytool 生成密钥库失败，请确认本机已安装 JDK（包含 keytool）。');
  process.exit(gen.status ?? 1);
}

const relativeStore = path.relative(androidDir, keystorePath).replace(/\\/g, '/');
const storePropValue = relativeStore.startsWith('..') ? keystorePath.replace(/\\/g, '/') : relativeStore;

writeFileSync(
  keyPropsPath,
  [
    `storeFile=${storePropValue}`,
    `storePassword=${storePassword}`,
    `keyAlias=${alias}`,
    `keyPassword=${keyPassword}`,
    '',
  ].join('\n'),
  { mode: 0o600 },
);

const list = spawnSync(
  'keytool',
  ['-list', '-v', '-keystore', keystorePath, '-alias', alias, '-storepass', storePassword],
  { encoding: 'utf8' },
);

const stdout = list.stdout || '';
const sha256Match = stdout.match(/SHA256:\s*([0-9A-F:]+)/i);
const sha1Match = stdout.match(/SHA1:\s*([0-9A-F:]+)/i);
const keystoreBase64 = readFileSync(keystorePath).toString('base64');

console.log('\n已生成正式 Android Release 签名（文件已被 .gitignore 忽略，切勿提交到 Git）：');
console.log(`  Keystore:      ${keystorePath}`);
console.log(`  key.properties:${keyPropsPath}`);
console.log(`  DN:            ${dname}`);
console.log(`  Alias:         ${alias}`);
if (sha256Match) console.log(`  SHA-256:       ${sha256Match[1]}`);
if (sha1Match) console.log(`  SHA-1:         ${sha1Match[1]}`);
console.log('\n请务必异地安全备份以上 Keystore 文件与密码！');
console.log('如需启用 GitHub Actions 自动签名构建，请配置以下 Repository Secrets：');
console.log('  ANDROID_KEYSTORE_BASE64   (长度为 ' + keystoreBase64.length + ' 字符的 Base64，可用 [Convert]::ToBase64String([IO.File]::ReadAllBytes("...")) 导出)');
console.log('  ANDROID_KEYSTORE_PASSWORD');
console.log('  ANDROID_KEY_ALIAS');
console.log('  ANDROID_KEY_PASSWORD');

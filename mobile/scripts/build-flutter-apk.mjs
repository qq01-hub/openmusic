#!/usr/bin/env node
/**
 * Build Flutter APK and copy to server/downloads/openmusic.apk
 *
 *   node scripts/build-flutter-apk.mjs --server-url=https://example.com [--release]
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mobileRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(mobileRoot, '..');

const args = process.argv.slice(2);
const release = args.includes('--release');
const noVersionBump = args.includes('--no-version-bump');
const allowDebugSigning = args.includes('--allow-debug-signing');
const serverArg = args.find((a) => a.startsWith('--server-url='));
const rawServerUrl = serverArg?.slice('--server-url='.length) || process.env.OM_SERVER_URL;
if (!rawServerUrl) {
  console.error('Missing --server-url= or OM_SERVER_URL');
  process.exit(1);
}

const androidDir = path.join(mobileRoot, 'android');
const keyPropertiesPath = path.join(androidDir, 'key.properties');

function hasConfiguredReleaseSigning() {
  if (
    process.env.OM_ANDROID_KEYSTORE_PATH
    && process.env.OM_ANDROID_KEYSTORE_PASSWORD
    && process.env.OM_ANDROID_KEY_ALIAS
    && process.env.OM_ANDROID_KEY_PASSWORD
  ) {
    return existsSync(process.env.OM_ANDROID_KEYSTORE_PATH);
  }
  if (!existsSync(keyPropertiesPath)) return false;
  const content = readFileSync(keyPropertiesPath, 'utf8');
  const readProp = (name) => content.match(new RegExp(`^\\s*${name}\\s*=\\s*(.+)\\s*$`, 'm'))?.[1]?.trim() || '';
  const storeFile = readProp('storeFile');
  const storePassword = readProp('storePassword');
  const keyAlias = readProp('keyAlias');
  const keyPassword = readProp('keyPassword');
  if (!storeFile || !storePassword || !keyAlias || !keyPassword) return false;
  const resolved = path.isAbsolute(storeFile) ? storeFile : path.resolve(androidDir, storeFile);
  return existsSync(resolved);
}

if (release && !allowDebugSigning && !hasConfiguredReleaseSigning()) {
  console.error(
    '正式版 Release 构建必须配置专属 Android 签名密钥，不能使用公共 debug.keystore（会导致手机安全管家报高危木马且无法申诉白名单）。\n' +
    '请先在 mobile/ 目录运行：\n' +
    '  node scripts/init-android-keystore.mjs\n' +
    '或配置环境变量 OM_ANDROID_KEYSTORE_PATH / OM_ANDROID_KEYSTORE_PASSWORD / OM_ANDROID_KEY_ALIAS / OM_ANDROID_KEY_PASSWORD。',
  );
  process.exit(1);
}

function normalizeServerOrigin(raw, requireHttps) {
  let parsed;
  try {
    parsed = new URL(String(raw).trim());
  } catch {
    console.error('OM_SERVER_URL must be a valid http/https origin');
    process.exit(1);
  }
  const validScheme = parsed.protocol === 'http:' || parsed.protocol === 'https:';
  if (
    !validScheme
    || parsed.username
    || parsed.password
    || (parsed.pathname && parsed.pathname !== '/')
    || parsed.search
    || parsed.hash
  ) {
    console.error('OM_SERVER_URL must be a valid http/https origin');
    process.exit(1);
  }
  if (requireHttps && parsed.protocol !== 'https:') {
    console.error('Release builds require an HTTPS OM_SERVER_URL');
    process.exit(1);
  }
  return parsed.origin;
}

const serverUrl = normalizeServerOrigin(rawServerUrl, release);

const flutter =
  process.env.FLUTTER_ROOT
    ? path.join(process.env.FLUTTER_ROOT, 'bin', process.platform === 'win32' ? 'flutter.bat' : 'flutter')
    : process.platform === 'win32' && existsSync('C:\\flutter\\bin\\flutter.bat')
      ? 'C:\\flutter\\bin\\flutter.bat'
      : 'flutter';

const pubspecPath = path.join(mobileRoot, 'pubspec.yaml');
const localVersionPath = path.join(mobileRoot, '.android-version.local');

function parseVersion(version, source) {
  const versionMatch = String(version).trim().match(/^(\d+)\.(\d+)\.(\d+)\+(\d+)$/);
  if (!versionMatch) {
    console.error(`Invalid Flutter version in ${source}, expected: x.y.z+build`);
    process.exit(1);
  }

  const [, major, minor, patch, build] = versionMatch;
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    build: Number(build),
  };
}

function formatVersion({ major, minor, patch, build }) {
  return `${major}.${minor}.${patch}+${build}`;
}

function readBaseVersion() {
  const pubspec = readFileSync(pubspecPath, 'utf8');
  const versionMatch = pubspec.match(/^version:\s*(\d+\.\d+\.\d+\+\d+)\s*$/m);
  if (!versionMatch) {
    console.error('Cannot find Flutter version in pubspec.yaml, expected: version: x.y.z+build');
    process.exit(1);
  }
  return parseVersion(versionMatch[1], 'pubspec.yaml');
}

function readLocalVersion() {
  if (!existsSync(localVersionPath)) return null;
  return parseVersion(readFileSync(localVersionPath, 'utf8'), '.android-version.local');
}

function bumpAndroidVersion() {
  const previous = readLocalVersion() ?? readBaseVersion();
  const nextPatch = previous.patch + 1;
  const nextBuild = previous.build + 1;
  if (
    !Number.isSafeInteger(nextPatch)
    || nextPatch <= previous.patch
    || !Number.isSafeInteger(nextBuild)
    || nextBuild <= previous.build
  ) {
    console.error('Invalid Android version:', formatVersion(previous));
    process.exit(1);
  }

  const next = { ...previous, patch: nextPatch, build: nextBuild };
  writeFileSync(localVersionPath, `${formatVersion(next)}\n`);
  console.log(`Bumped local Android version: ${formatVersion(previous)} -> ${formatVersion(next)}`);
  return next;
}

const androidVersion = release
  ? noVersionBump
    ? readLocalVersion() ?? readBaseVersion()
    : bumpAndroidVersion()
  : readBaseVersion();

const buildType = release ? 'apk' : 'apk';
const mode = release ? '--release' : '--debug';
const flutterArgs = [
  'build',
  buildType,
  mode,
  `--build-name=${androidVersion.major}.${androidVersion.minor}.${androidVersion.patch}`,
  `--build-number=${androidVersion.build}`,
  `--dart-define=OM_FLAVOR=${release ? 'prod' : 'local'}`,
  `--dart-define=OM_SERVER_URL=${serverUrl}`,
];
const buildEnv = release && allowDebugSigning
  ? { ...process.env, OM_ALLOW_DEBUG_RELEASE_SIGNING: 'true' }
  : process.env;
const r = spawnSync(
  flutter,
  flutterArgs,
  { cwd: mobileRoot, stdio: 'inherit', shell: process.platform === 'win32', env: buildEnv },
);
if ((r.status ?? 1) !== 0) process.exit(r.status ?? 1);

const apkDir = path.join(
  mobileRoot,
  'build',
  'app',
  'outputs',
  'flutter-apk',
);
const apkName = release ? 'app-release.apk' : 'app-debug.apk';
const src = path.join(apkDir, apkName);
if (!existsSync(src)) {
  console.error('APK not found at', src);
  process.exit(1);
}

function findApksigner() {
  const sdkRoot = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
    || (process.platform === 'win32' && process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk')
      : '');
  if (!sdkRoot) return null;
  const buildToolsDir = path.join(sdkRoot, 'build-tools');
  if (!existsSync(buildToolsDir)) return null;
  const exe = process.platform === 'win32' ? 'apksigner.bat' : 'apksigner';
  const probe = spawnSync(
    process.platform === 'win32' ? 'powershell' : 'sh',
    process.platform === 'win32'
      ? ['-NoProfile', '-Command', `Get-ChildItem -Path '${buildToolsDir}' -Recurse -Filter '${exe}' -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName`]
      : ['-c', `find "${buildToolsDir}" -maxdepth 2 -name "${exe}" 2>/dev/null | sort -r | head -n 1`],
    { encoding: 'utf8' },
  );
  const found = (probe.stdout || '').trim();
  return found && existsSync(found) ? found : null;
}

if (release) {
  const apksigner = findApksigner();
  if (apksigner) {
    const verify = spawnSync(apksigner, ['verify', '--print-certs', src], {
      encoding: 'utf8',
      shell: process.platform === 'win32',
    });
    if ((verify.status ?? 1) !== 0) {
      console.error('APK 签名校验失败：', verify.stderr || verify.stdout);
      process.exit(verify.status ?? 1);
    }
    const output = (verify.stdout || '').trim();
    console.log('\nAPK 签名校验通过：');
    console.log(output);
    if (!allowDebugSigning && /CN=Android Debug/i.test(output)) {
      console.error('检测到正式包仍使用了 Android Debug 签名，已阻断发布！');
      process.exit(1);
    }
  }
}

const destDir = path.join(repoRoot, 'server', 'downloads');
mkdirSync(destDir, { recursive: true });
const dest = path.join(destDir, 'openmusic.apk');
copyFileSync(src, dest);
console.log('Copied', src, '->', dest);

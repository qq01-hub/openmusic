import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { archiveTarget } from '../deploy/updater/release.mjs';
import { createUpgradeManager } from '../deploy/updater/core.mjs';

test('archiveTarget 允许白名单内的 server/scripts/*.mjs 并继续拦截受保护与越界路径', () => {
  assert.equal(
    archiveTarget('server/scripts/rollback-room-chat.mjs', 0o100644),
    'server/scripts/rollback-room-chat.mjs',
  );
  assert.equal(
    archiveTarget('openmusic/server/scripts/rollback-room-chat.mjs', 0o100644),
    'server/scripts/rollback-room-chat.mjs',
  );
  assert.equal(archiveTarget('server/index.js', 0o100644), 'server/index.js');
  assert.equal(archiveTarget('client/dist/version.json', 0o100644), 'client/dist/version.json');

  assert.throws(() => archiveTarget('server/.env', 0o100644), /受保护/);
  assert.throws(() => archiveTarget('server/scripts/nested/a.mjs', 0o100644), /受保护/);
  assert.throws(() => archiveTarget('server/scripts/rollback.js', 0o100644), /受保护/);
  assert.throws(() => archiveTarget('server/../etc/passwd', 0o100644), /不安全/);
  assert.throws(() => archiveTarget('server/index.js', 0o120777), /不安全/);
});

test('createUpgradeManager 在目标版本已安装时自动清理遗留的失败任务状态', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'om-updater-core-'));
  try {
    await fs.writeFile(path.join(dir, 'state.json'), JSON.stringify({
      job: {
        id: 'old-failed-job',
        status: 'failed',
        step: '升级准备失败，原版本继续运行',
        target: 'v3.7.62',
        code: 'UPDATE_EXECUTION_FAILED',
      },
    }));

    const manager = await createUpgradeManager({
      directory: dir,
      mode: 'source',
      current: async () => 'v3.7.62',
      check: async () => ({ id: 1, tag: 'v3.7.62', name: 'v3.7.62', notes: '' }),
      execute: async () => {},
      rollback: async () => {},
    });

    assert.equal(manager.status().currentVersion, 'v3.7.62');
    assert.equal(manager.status().job, null);

    const persisted = JSON.parse(await fs.readFile(path.join(dir, 'state.json'), 'utf8'));
    assert.equal(persisted.job, null);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveDeskPetAction } from './deskPetCharacters';
import { UPSTREAM_NO_MIRROR } from './deskPetUpstream';

test('v1 原生朝左的移动素材在左移不镜像、右移水平镜像', () => {
  for (const actionName of ['原地左转奔跑', '螃蟹走路'] as const) {
    const moveLeft = resolveDeskPetAction('v1', actionName, { facingLeft: true });
    assert.equal(moveLeft.name, actionName);
    assert.equal(moveLeft.mirror, false, `${actionName} 向左移动时不应镜像翻转`);

    const moveRight = resolveDeskPetAction('v1', actionName, { facingLeft: false });
    assert.equal(moveRight.name, actionName);
    assert.equal(moveRight.mirror, true, `${actionName} 向右移动时应水平镜像以朝右奔跑`);
  }
});

test('v1 漫游池中三段移动动作的方向镜像均与移动方向一致', () => {
  // UPSTREAM_ANIM.move 顺序为 ['原地漂浮踏步', '螃蟹走路', '原地左转奔跑']
  const floatLeft = resolveDeskPetAction('v1', 'roam', { random: () => 0.05, facingLeft: true });
  const floatRight = resolveDeskPetAction('v1', 'roam', { random: () => 0.05, facingLeft: false });
  assert.equal(floatLeft.name, '原地漂浮踏步');
  assert.equal(floatLeft.mirror, true);
  assert.equal(floatRight.mirror, false);

  const crabLeft = resolveDeskPetAction('v1', 'roam', { random: () => 0.45, facingLeft: true });
  const crabRight = resolveDeskPetAction('v1', 'roam', { random: () => 0.45, facingLeft: false });
  assert.equal(crabLeft.name, '螃蟹走路');
  assert.equal(crabLeft.mirror, false);
  assert.equal(crabRight.mirror, true);

  const runLeft = resolveDeskPetAction('v1', 'roam', { random: () => 0.85, facingLeft: true });
  const runRight = resolveDeskPetAction('v1', 'roam', { random: () => 0.85, facingLeft: false });
  assert.equal(runLeft.name, '原地左转奔跑');
  assert.equal(runLeft.mirror, false);
  assert.equal(runRight.mirror, true);
});

test('v1 含文字的禁止镜像素材在任意朝向下均不镜像', () => {
  for (const actionName of UPSTREAM_NO_MIRROR) {
    assert.equal(resolveDeskPetAction('v1', actionName, { facingLeft: true }).mirror, false);
    assert.equal(resolveDeskPetAction('v1', actionName, { facingLeft: false }).mirror, false);
  }
});

test('gpt 图集角色漫游时按移动方向切换 runLeft / runRight 且不额外镜像', () => {
  const moveLeft = resolveDeskPetAction('gpt', 'roam', { random: () => 0.45, facingLeft: true });
  assert.equal(moveLeft.sprite, 'runLeft');
  assert.equal(moveLeft.mirror, false);

  const moveRight = resolveDeskPetAction('gpt', 'roam', { random: () => 0.45, facingLeft: false });
  assert.equal(moveRight.sprite, 'runRight');
  assert.equal(moveRight.mirror, false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAreas, toggleArea, pickArea, ALL_AREAS } from '../src/utils/todoAreas.js';

test('normalizeAreas: 모르는 값·중복 버리고 순서 고정, 비면 전부', () => {
  assert.deepEqual(normalizeAreas(['personal', 'work', 'work', 'hobby']), ['work', 'personal']);
  assert.deepEqual(normalizeAreas([]), ALL_AREAS);
  assert.deepEqual(normalizeAreas(null), ALL_AREAS);
});

test('toggleArea: 끄고 켜기, 마지막 하나는 못 끈다', () => {
  assert.deepEqual(toggleArea(ALL_AREAS, 'job').areas, ['work', 'self_dev', 'personal']);
  assert.deepEqual(toggleArea(['work'], 'job').areas, ['work', 'job']);
  const r = toggleArea(['work'], 'work');
  assert.equal(r.blocked, true);
  assert.deepEqual(r.areas, ['work']);
});

test('pickArea: 고른 영역이 꺼져 있으면 켜진 첫 영역', () => {
  assert.equal(pickArea(['self_dev', 'personal'], 'work'), 'self_dev');
  assert.equal(pickArea(['work', 'job'], 'job'), 'job');
});

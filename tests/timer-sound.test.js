import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSound, ringOffsets, SOUNDS, DEFAULT_SOUND, REPEAT_MAX_MS } from '../src/features/focusTimer/timerAlerts.js';

test('normalizeSound: 모르는 값은 기본, 크기 0~100으로 자름', () => {
  assert.deepEqual(normalizeSound(null), { ...DEFAULT_SOUND });
  assert.deepEqual(normalizeSound({ type: 'gong', volume: 150, repeat: 'yes' }), { type: 'beep', volume: 100, repeat: false });
  assert.deepEqual(normalizeSound({ type: 'bell', volume: -3, repeat: true }), { type: 'bell', volume: 0, repeat: true });
  assert.equal(normalizeSound({ volume: '42.6' }).volume, 43);
  assert.equal(SOUNDS.length, 4);
});

test('ringOffsets: 한 번은 [0], 반복은 30초 안에서 2.5초마다', () => {
  assert.deepEqual(ringOffsets(false), [0]);
  const r = ringOffsets(true);
  assert.equal(r[0], 0);
  assert.equal(r.length, 12);
  assert.ok(r.at(-1) * 1000 < REPEAT_MAX_MS);
  assert.equal(r[1] - r[0], 2.5);
});

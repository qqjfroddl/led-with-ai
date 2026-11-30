import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldRefresh } from '../src/shell/liveRefresh.js';

const base = { onToday: true, visible: true, busy: false };

test('돌아왔을 때: 5초 이상 다른 데 있었으면 다시 그린다', () => {
  assert.equal(shouldRefresh({ ...base, reason: 'return', hiddenMs: 6000 }), true);
  assert.equal(shouldRefresh({ ...base, reason: 'return', hiddenMs: 2000 }), false);
});

test('켜 둔 채: 30초 이상 조작이 없을 때만', () => {
  assert.equal(shouldRefresh({ ...base, reason: 'tick', idleMs: 31000 }), true);
  assert.equal(shouldRefresh({ ...base, reason: 'tick', idleMs: 10000 }), false);
});

test('손대는 중·다른 화면·숨은 화면이면 절대 다시 그리지 않는다', () => {
  for (const ctx of [{ busy: true }, { onToday: false }, { visible: false }]) {
    assert.equal(shouldRefresh({ ...base, ...ctx, reason: 'return', hiddenMs: 60000 }), false);
    assert.equal(shouldRefresh({ ...base, ...ctx, reason: 'tick', idleMs: 60000 }), false);
  }
});

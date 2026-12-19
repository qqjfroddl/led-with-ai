import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowWelcome } from '../src/shell/welcomeV2.js';

test('2.0 안내창: 처음 들어온 기기에서만 뜬다', () => {
  assert.equal(shouldShowWelcome({ seen: false, embed: false, hash: '#/today' }), true);
  assert.equal(shouldShowWelcome({ seen: true, embed: false, hash: '#/today' }), false);
});
test('2.0 안내창: 대시보드 안·사용 방법 화면에서는 안 뜬다', () => {
  assert.equal(shouldShowWelcome({ seen: false, embed: true, hash: '#/today' }), false);
  assert.equal(shouldShowWelcome({ seen: false, embed: false, hash: '#/help' }), false);
});

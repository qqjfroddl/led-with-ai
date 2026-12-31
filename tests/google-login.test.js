// 로그아웃 뒤 다른 구글 계정으로 들어갈 수 있어야 한다 (2026-12-31 소장님)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('구글 로그인은 늘 계정 선택 화면을 띄운다', () => {
  const src = readFileSync(new URL('../src/utils/auth.js', import.meta.url), 'utf8');
  assert.match(src, /queryParams:\s*\{\s*prompt:\s*'select_account'/);
});

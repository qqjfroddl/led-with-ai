// 제미나이 키가 주소·응답으로 새지 않는지 검사 (2026-12-27 보안 점검)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('../supabase/functions/', import.meta.url);
const names = readdirSync(root).filter((n) => n.startsWith('ai-'));

test('AI 함수가 모두 검사 대상에 들어온다', () => assert.ok(names.length >= 6));

for (const name of names) {
  const src = readFileSync(new URL(`${name}/index.ts`, root), 'utf8');
  test(`${name}: 키는 주소가 아니라 헤더로 보낸다`, () => {
    assert.doesNotMatch(src, /[?&]key=/);
    assert.match(src, /'x-goog-api-key': GEMINI_API_KEY/);
  });
  test(`${name}: 내부 오류 내용을 응답에 싣지 않는다`, () => {
    assert.doesNotMatch(src, /stack:|errorStack|details:|String\(error\)|message: *(error|err|e)\./);
  });
}

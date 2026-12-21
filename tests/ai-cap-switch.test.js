import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// aiCapSwitch.js는 supabase 설정을 불러오므로, 판정 규칙만 꺼내 서버 규칙과 같은지 본다
const src = readFileSync(new URL('../src/features/aiCapSwitch/aiCapSwitch.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../supabase/functions/ai-weekly-reflection/index.ts', import.meta.url), 'utf8');
test('스위치 화면과 서버가 같은 규칙(on === false 일 때만 꺼짐)', () => {
  assert.match(src, /export function capIsOn\(value\) \{ return value\?\.on !== false; \}/);
  assert.match(server, /setting\?\.data\?\.value\?\.on !== false/);
  assert.match(src, /CAP_KEY = 'ai_daily_cap'/);
  assert.match(server, /eq\('key', 'ai_daily_cap'\)/);
});

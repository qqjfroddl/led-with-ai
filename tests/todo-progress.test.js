import test from 'node:test';
import assert from 'node:assert/strict';

// todoProgress.js는 supabase·shell을 불러오므로 순수 함수만 같은 규칙으로 따로 검증한다
const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/shell/todoProgress.js', import.meta.url), 'utf8'));
const body = src.slice(src.indexOf('export function progressStep'), src.indexOf('export const isProgressMode'));
const progressStep = new Function(`${body.replace('export ', '')}; return progressStep;`)();

test('다른 체크 모양: 한 번에 완료·취소', () => {
  assert.equal(progressStep({ mode: false, started: false, checked: true }), 'done');
  assert.equal(progressStep({ mode: false, started: true, checked: true }), 'done');
  assert.equal(progressStep({ mode: false, started: false, checked: false }), 'undo');
});

test('／✕ 진행중: 빈칸 → 진행중 → 완료 → 빈칸', () => {
  assert.equal(progressStep({ mode: true, started: false, checked: true }), 'start');
  assert.equal(progressStep({ mode: true, started: true, checked: true }), 'done');
  assert.equal(progressStep({ mode: true, started: true, checked: false }), 'reset');
  assert.equal(progressStep({ mode: true, started: false, checked: false }), 'reset');
});

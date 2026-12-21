import test from 'node:test';
import assert from 'node:assert/strict';
import { aiDailyMessage, checkAiDailyLimit, aiFailToast } from '../src/utils/aiQuota.js';

test('남은 횟수 문구', () => {
  assert.equal(aiDailyMessage({ remaining: 7 }), 'AI · 오늘 7번 남았어요');
  assert.equal(aiDailyMessage({ remaining: 0 }), 'AI · 오늘 다 썼어요. 내일 다시 쓸 수 있어요');
  assert.equal(aiDailyMessage({ remaining: null, used: 12 }), 'AI · 오늘 12번째 (관리자 제한 없음)'); // 관리자
  assert.equal(aiDailyMessage({ remaining: null, used: 15, mode: 'open' }), 'AI · 오늘 15번째 (지금은 제한 없음)'); // 스위치 끔
  assert.equal(aiDailyMessage(undefined), ''); // 옛 서버 응답
});

test('하루 횟수 초과 응답만 표시된 오류로 멈춘다', () => {
  assert.doesNotThrow(() => checkAiDailyLimit({ status: 200 }, {}));
  assert.doesNotThrow(() => checkAiDailyLimit({ status: 429 }, { error: 'rate' })); // AI 쪽 혼잡은 따로
  assert.throws(() => checkAiDailyLimit({ status: 429 }, { error: 'daily_limit', message: 'm' }), (e) => e.aiDailyLimit === true && e.message === 'm');
  assert.doesNotThrow(() => aiFailToast('x', Object.assign(new Error('m'), { aiDailyLimit: true }))); // 문서 없는 환경에서도 조용히
});

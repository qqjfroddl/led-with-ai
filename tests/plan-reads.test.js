import test from 'node:test';
import assert from 'node:assert/strict';
import { countReads, canCountRead, readLine, localDate } from '../src/utils/planReads.js';

test('되새김 세기: 서울 날짜 기준 오늘·이번 달', () => {
  const r = countReads(['2026-12-01T15:30:00Z', '2026-12-01T23:00:00Z', '2026-12-01T10:00:00Z'], '2026-12-02');
  // 12-01T15:30Z = 서울 12-02 00:30 → 오늘, 23:00Z = 12-02 08:00 → 오늘, 10:00Z = 12-01 19:00 → 어제
  assert.deepEqual(r, { month: 3, today: 2, last: '2026-12-01T23:00:00Z' });
  assert.equal(localDate('2026-12-01T14:59:00Z'), '2026-12-01');
  assert.deepEqual(countReads([], '2026-12-02'), { month: 0, today: 0, last: null });
});

test('1분 안에 다시 누르면 세지 않음', () => {
  const t = Date.parse('2026-12-02T00:00:00Z');
  assert.equal(canCountRead(null, t), true);
  assert.equal(canCountRead('2026-12-01T23:59:30Z', t), false);
  assert.equal(canCountRead('2026-12-01T23:59:00Z', t), true);
});

test('화면 한 줄', () => {
  assert.equal(readLine({ month: 14, today: 2 }, true), '오늘 2번 · 이번 달 14번');
  assert.equal(readLine({ month: 0, today: 0 }, true), '아직 되새기지 않았어요');
  assert.equal(readLine({ month: 5, today: 0 }, false), '이 달 되새김 5번');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mondayOf, weekDays, monthGrid, bandOf, layoutDay, weekTitle, BANDS } from '../src/utils/weekPlanGrid.js';

test('주는 월요일부터 (일요일은 그 전 월요일)', () => {
  assert.equal(mondayOf('2026-12-01'), '2026-11-30'); // 화
  assert.equal(mondayOf('2026-11-30'), '2026-11-30'); // 월
  assert.equal(mondayOf('2026-12-06'), '2026-11-30'); // 일
  assert.deepEqual(weekDays('2026-12-06'), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
});

test('달력 칸: 월요일 시작·꽉 찬 주·42칸 이하', () => {
  const g = monthGrid('2026-12-15');
  assert.equal(g[0], '2026-11-30');
  assert.equal(g.at(-1), '2027-01-03');
  assert.equal(g.length % 7, 0);
  assert.ok(g.length <= 42);
  const feb = monthGrid('2027-02-10'); // 2027-02-01 월요일 → 4주
  assert.equal(feb[0], '2027-02-01');
  assert.equal(feb.length, 28);
});

test('7영역: 경계 시각은 다음 영역', () => {
  assert.equal(BANDS.length, 7);
  assert.equal(bandOf('05:59'), null);
  assert.equal(bandOf('06:00').label, '아침');
  assert.equal(bandOf('09:00').label, '1교시');
  assert.equal(bandOf('12:30').label, '점심');
  assert.equal(bandOf('17:59').label, '3교시');
  assert.equal(bandOf('23:30').label, '밤');
});

test('겹치는 일정은 줄을 나누고, 안 겹치면 한 줄', () => {
  const r = layoutDay([
    { start: '09:00', end: '10:00', title: 'A' },
    { start: '09:30', end: '11:00', title: 'B' },
    { start: '13:00', end: '14:00', title: 'C' },
    { start: '05:00', end: '07:00', title: '이른' },
  ]);
  const by = Object.fromEntries(r.map((x) => [x.ev.title, x]));
  assert.equal(by.A.lanes, 2); assert.equal(by.B.lanes, 2);
  assert.notEqual(by.A.lane, by.B.lane);
  assert.equal(by.C.lanes, 1); assert.equal(by.C.top, (13 - 6) * 60);
  assert.equal(by['이른'].early, true); assert.equal(by['이른'].top, 0);
  assert.ok(r.every((x) => x.height >= 20));
});

test('주 제목: 목요일이 든 달 기준 주차', () => {
  assert.equal(weekTitle('2026-12-01'), '12월 1주차 (11/30~12/6)');
  assert.equal(weekTitle('2026-12-28'), '12월 5주차 (12/28~1/3)');
});

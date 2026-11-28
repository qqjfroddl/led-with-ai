import assert from 'node:assert/strict';
import test from 'node:test';

import { isWeekendDateStr, matchesDayType } from '../src/utils/routineDayType.js';
import { isRoutineDue } from '../api/_lib/led-rules.js';

// 2026-11-27 금 / 11-28 토 / 11-29 일 / 11-30 월
test('isWeekendDateStr: 토·일만 주말', () => {
  assert.equal(isWeekendDateStr('2026-11-27'), false);
  assert.equal(isWeekendDateStr('2026-11-28'), true);
  assert.equal(isWeekendDateStr('2026-11-29'), true);
  assert.equal(isWeekendDateStr('2026-11-30'), false);
});

test('matchesDayType: day_type 없으면 매일, weekday는 월~금, weekend는 토·일', () => {
  assert.equal(matchesDayType({}, '2026-11-28'), true);
  assert.equal(matchesDayType(null, '2026-11-28'), true);
  assert.equal(matchesDayType({ day_type: 'weekday' }, '2026-11-27'), true);
  assert.equal(matchesDayType({ day_type: 'weekday' }, '2026-11-28'), false);
  assert.equal(matchesDayType({ day_type: 'weekend' }, '2026-11-29'), true);
  assert.equal(matchesDayType({ day_type: 'weekend' }, '2026-11-30'), false);
  assert.equal(matchesDayType({ day_type: 'unknown' }, '2026-11-28'), true);
});

test('서버 isRoutineDue도 같은 요일 규칙을 따른다', () => {
  const base = { type: 'monthly', month: '2026-11-01', active_from_date: '2026-11-01' };
  const weekday = { schedule: { ...base, day_type: 'weekday' } };
  const weekend = { schedule: { ...base, day_type: 'weekend' } };
  const everyday = { schedule: { ...base } };
  for (const [date, wd, we] of [['2026-11-27', true, false], ['2026-11-28', false, true], ['2026-11-29', false, true], ['2026-11-30', true, false]]) {
    assert.equal(isRoutineDue(weekday, date), wd, `weekday ${date}`);
    assert.equal(isRoutineDue(weekend, date), we, `weekend ${date}`);
    assert.equal(isRoutineDue(everyday, date), true, `everyday ${date}`);
  }
});

test('주간 실천율 분모: 주중 3개 + 주말 2개면 월~일 한 주에 3×5 + 2×2 = 19', () => {
  const base = { type: 'monthly', month: '2026-11-01', active_from_date: '2026-11-01' };
  const routines = [
    ...Array.from({ length: 3 }, () => ({ schedule: { ...base, day_type: 'weekday' } })),
    ...Array.from({ length: 2 }, () => ({ schedule: { ...base, day_type: 'weekend' } })),
  ];
  const days = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'];
  const possible = days.reduce((n, d) => n + routines.filter((r) => isRoutineDue(r, d)).length, 0);
  assert.equal(possible, 19);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, monthGrid, buildDays, summarize, reflectionLine, dowOf } from '../src/features/reviewCalendar/reviewDays.js';

test('날짜 계산·달력 칸', () => {
  assert.equal(addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(dowOf('2026-11-30'), 1); // 월
  const g = monthGrid('2026-11-01'); // 11/1 = 일요일, 11/30 = 월
  assert.equal(g.cells[0], '2026-11-01');
  assert.equal(g.last, '2026-11-30');
  assert.equal(g.cells.at(-1), '2026-12-05');
  assert.equal(g.cells.length % 7, 0);
  assert.equal(monthGrid('2026-02-01').last, '2026-02-28');
  assert.equal(monthGrid('2028-02-01').last, '2028-02-29');
});

test('buildDays: 완료(시각순)·예정(오늘 이후, 이월·포기 제외)·루틴·성찰·집중', () => {
  const T = (id, date, done, extra = {}) => ({ id, title: id, category: 'work', date, is_done: done, deleted_at: null, ...extra });
  const days = buildDays({
    from: '2026-11-23', to: '2026-11-29', today: '2026-11-27',
    todos: [T('a', '2026-11-23', true), T('b', '2026-11-23', true, { due_time: '14:00:00' }), T('c', '2026-11-24', false),
      T('d', '2026-11-28', false, { due_time: '10:00' }), T('e', '2026-11-28', false, { carried_over_at: 'x' }), T('f', '2026-11-25', true, { deleted_at: 'x' })],
    routineLogs: [{ date: '2026-11-23', checked: true }, { date: '2026-11-23', checked: false }, { date: '2026-11-23', checked: true }],
    reflections: [{ date: '2026-11-23', well_done: '오전에 제안서를 끝냈다. 오후는 가벼웠다.' }],
    focus: [{ day: '2026-11-23', minutes: 25 }, { day: '2026-11-23', minutes: 50 }],
  });
  assert.equal(days.length, 7);
  assert.deepEqual(days[0].done.map((x) => x.id), ['b', 'a']); // 시각 있는 것 먼저
  assert.equal(days[0].routineChecks, 2);
  assert.equal(days[0].reflection, '오전에 제안서를 끝냈다.');
  assert.equal(days[0].focusMin, 75);
  assert.deepEqual(days[1].planned, []); // 지난 날 미완료는 예정 아님
  assert.deepEqual(days[5].planned.map((x) => x.id), ['d']);
  assert.equal(days[4].isToday, true); assert.equal(days[5].isFuture, true);
  assert.deepEqual(summarize(days), { done: 2, reflectionDays: 1, focusMin: 75, activeDays: 1 });
});

test('reflectionLine: 비면 빈 문자열, 길면 자름', () => {
  assert.equal(reflectionLine({}), '');
  assert.equal(reflectionLine({ grateful: '가'.repeat(80) }).length, 59);
});

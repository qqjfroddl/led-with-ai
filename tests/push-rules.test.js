import test from 'node:test';
import assert from 'node:assert/strict';
import { clockIn, toMinutes, isDueNow, planReminders, WINDOW_MIN } from '../api/_lib/push-rules.js';

// 2026-11-30(월) 21:30 KST = 12:30Z
const at = (iso) => new Date(iso);
const R = (id, title, cat, extra = {}) => ({ id, title, is_active: true, deleted_at: null, created_at: '2026-01-01T00:00:00Z', schedule: { type: 'daily', category: cat, active_from_date: '2026-01-01', ...extra } });

test('clockIn: UTC → 서울 날짜·분, 자정 넘김', () => {
  assert.deepEqual(clockIn(at('2026-11-30T12:30:00Z')), { date: '2026-11-30', minutes: 21 * 60 + 30 });
  assert.deepEqual(clockIn(at('2026-11-30T15:05:00Z')), { date: '2026-12-01', minutes: 5 });
});

test('toMinutes / isDueNow: 정각부터 5분 안만', () => {
  assert.equal(toMinutes('22:00:00'), 1320);
  assert.equal(toMinutes('25:00'), null);
  assert.equal(isDueNow(1320, '22:00'), true);
  assert.equal(isDueNow(1320 + WINDOW_MIN - 1, '22:00'), true);
  assert.equal(isDueNow(1320 + WINDOW_MIN, '22:00'), false);
  assert.equal(isDueNow(1319, '22:00'), false);
  assert.equal(isDueNow(1320, null), false);
});

test('루틴 알림: 오늘 해야 하고 아직 안 한 것만', () => {
  const now = at('2026-11-30T13:00:00Z'); // 22:00 KST 월요일
  const settings = [
    { user_id: 'u1', slot: 'night', title: '성찰노트', time_of_day: '22:00:00' },
    { user_id: 'u1', slot: 'night', title: '이미 함', time_of_day: '22:00:00' },
    { user_id: 'u1', slot: 'night', title: '주말만', time_of_day: '22:00:00' },
    { user_id: 'u1', slot: 'night', title: '루틴 없음', time_of_day: '22:00:00' },
    { user_id: 'u1', slot: 'morning', title: '다른 시각', time_of_day: '07:00:00' },
  ];
  const routines = [R('r1', '성찰노트', 'night'), R('r2', '이미 함', 'night'), R('r3', '주말만', 'night', { day_type: 'weekend' }), R('r4', '다른 시각', 'morning')];
  const out = planReminders({ now, settings, routinesOf: () => routines, isChecked: (u, rid) => rid === 'r2' });
  assert.deepEqual(out.map((o) => o.title), ['성찰노트']);
  assert.equal(out[0].ref, 'night:성찰노트');
  assert.equal(out[0].day, '2026-11-30');
  assert.match(out[0].body, /22:00/);
});

test('시간대 다른 루틴 이름은 안 맞음(시간대+제목 열쇠)', () => {
  const now = at('2026-11-30T13:00:00Z');
  const out = planReminders({ now, settings: [{ user_id: 'u1', slot: 'morning', title: '성찰노트', time_of_day: '22:00' }], routinesOf: () => [R('r1', '성찰노트', 'night')] });
  assert.equal(out.length, 0);
});

test('하루 고정 알림: 아침 계획 / 밤 성찰(이미 썼으면 안 보냄)', () => {
  const prefs = [{ user_id: 'u1', morning_time: '07:30', evening_time: '22:00' }, { user_id: 'u2', morning_time: null, evening_time: '22:00' }];
  const morning = planReminders({ now: at('2026-11-30T22:31:00Z'), prefs }); // 12-01 07:31 KST
  assert.deepEqual(morning.map((o) => [o.user_id, o.kind, o.day]), [['u1', 'morning', '2026-12-01']]);
  const evening = planReminders({ now: at('2026-11-30T13:02:00Z'), prefs, hasReflection: (u) => u === 'u2' });
  assert.deepEqual(evening.map((o) => [o.user_id, o.kind]), [['u1', 'evening']]);
});

import { planTodoReminders } from '../api/_lib/push-rules.js';

test('할일 시각 알림: 시각-몇 분 전, 5분 창, 오늘만, 끝낸 일·알림 없는 일 제외', () => {
  const now = new Date('2026-11-30T04:50:00Z'); // 13:50 KST
  const T = (id, due_time, remind_before, extra = {}) => ({ id, user_id: 'u1', title: '고객사 미팅', date: '2026-11-30', due_time, remind_before, is_done: false, ...extra });
  const r = planTodoReminders({ now, todos: [
    T('a', '14:00:00', 10),          // 13:50 → 보냄
    T('b', '14:00:00', 0),           // 14:00 → 아직
    T('c', '13:00:00', 50),          // 12:10 → 지남
    T('d', '14:00:00', 10, { is_done: true }),
    T('e', '14:00:00', null),
    T('f', '14:00:00', 10, { date: '2026-12-01' }),
    T('g', '00:10:00', 30),          // 전날로 넘어감 → 안 보냄
  ] });
  assert.deepEqual(r.map((x) => x.ref), ['a@14:00-10']);
  assert.equal(r[0].title, '14:00 고객사 미팅');
  assert.equal(r[0].body, '10분 뒤 시작해요');
  const r2 = planTodoReminders({ now: new Date('2026-11-30T05:02:00Z'), todos: [T('b', '14:00', 0), T('h', '15:00', 60)] });
  assert.deepEqual(r2.map((x) => [x.ref, x.body]), [['b@14:00-0', '지금 시작할 시간이에요'], ['h@15:00-60', '1시간 뒤 시작해요']]);
});

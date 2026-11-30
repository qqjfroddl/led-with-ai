import test from 'node:test';
import assert from 'node:assert/strict';
import { routineDueOn, monthRoutines, blockMonthSummary, countUntil, monthEndOf, routineKey } from '../src/utils/blockMonth.js';

const monthly = (id, title, category, month, extra = {}) => ({ id, title, created_at: `${month.slice(0, 7)}-01T00:00:00Z`, deleted_at: null, schedule: { type: 'monthly', month, category, ...extra } });

test('countUntil: 지난달=말일, 이번 달=오늘, 다음 달=null', () => {
  assert.equal(countUntil('2026-10-01', '2026-11-30'), '2026-10-31');
  assert.equal(countUntil('2026-11-01', '2026-11-15'), '2026-11-15');
  assert.equal(countUntil('2026-12-01', '2026-11-30'), null);
  assert.equal(monthEndOf('2028-02-01'), '2028-02-29');
});

test('routineDueOn: 월간·주중/주말·지운 날', () => {
  const r = monthly('r1', '말씀', 'morning', '2026-11-01', { day_type: 'weekday' });
  assert.equal(routineDueOn(r, '2026-11-30'), true);   // 월요일
  assert.equal(routineDueOn(r, '2026-11-29'), false);  // 일요일
  assert.equal(routineDueOn(r, '2026-12-01'), false);  // 다른 달
  assert.equal(routineDueOn({ ...r, deleted_at: '2026-11-20T03:00:00Z' }, '2026-11-24'), false);
  assert.equal(routineDueOn({ ...r, schedule: JSON.stringify(r.schedule) }, '2026-11-30'), true);
});

test('monthRoutines: 시간대+제목으로 한 번씩, 모닝→나이트 순', () => {
  const list = monthRoutines([
    monthly('a', '성찰노트', 'night', '2026-11-01'),
    monthly('b', '말씀', 'morning', '2026-11-01'),
    monthly('c', '말씀 ', 'morning', '2026-11-01'), // 다시 저장돼 생긴 같은 루틴
    monthly('d', '지난달 것', 'morning', '2026-10-01'),
  ], '2026-11-01');
  assert.deepEqual(list.map((x) => x.title), ['말씀', '성찰노트']);
});

test('blockMonthSummary: 루틴 실천일·프로젝트·반복업무를 블록별로', () => {
  const blocks = [{ id: 'B1' }, { id: 'B2' }];
  const routines = [monthly('r1', '말씀', 'morning', '2026-11-01'), monthly('r1b', '말씀', 'morning', '2026-11-01'), monthly('r2', '걷기', 'night', '2026-11-01')];
  const logs = [
    { routine_id: 'r1', date: '2026-11-02' }, { routine_id: 'r1b', date: '2026-11-02' }, // 같은 날 두 행 → 하루
    { routine_id: 'r1', date: '2026-11-03' }, { routine_id: 'r1', date: '2026-11-11' },  // 오늘(11/10) 뒤는 안 셈
  ];
  const s = blockMonthSummary({
    blocks, routines, logs,
    settings: [{ slot: 'morning', title: '말씀', block_id: 'B1' }, { slot: 'night', title: '걷기', block_id: 'GONE' }],
    projects: [{ id: 'p1', name: '책 원고', block_id: 'B2' }, { id: 'p2', name: '안 걸림', block_id: null }],
    projectTasks: [
      { project_id: 'p1', is_done: true, done_at: '2026-11-05T09:00:00Z' },
      { project_id: 'p1', is_done: true, done_at: '2026-10-30T09:00:00Z' },
      { project_id: 'p1', is_done: false }, { project_id: 'p1', is_done: false, deleted_at: '2026-11-01' },
    ],
    recurring: [{ id: 't1', title: '가계부', block_id: 'B2' }],
    recurringTodos: [{ recurring_task_id: 't1', date: '2026-11-01', is_done: true }, { recurring_task_id: 't1', date: '2026-11-08', is_done: false }, { recurring_task_id: 't1', date: '2026-11-15', is_done: false }],
    monthStart: '2026-11-01', today: '2026-11-10',
  });
  assert.deepEqual(s.get('B1').routines, [{ key: routineKey('morning', '말씀'), slot: 'morning', title: '말씀', checks: 2, due: 10, rate: 20 }]);
  assert.deepEqual(s.get('B2').projects, [{ id: 'p1', name: '책 원고', doneThisMonth: 1, open: 1 }]);
  assert.deepEqual(s.get('B2').recurring, [{ id: 't1', title: '가계부', done: 1, total: 2 }]);
  assert.equal(s.has('GONE'), false); // 내려놓은 블록에 걸린 건 빠진다
});

test('blockMonthSummary: 다음 달은 셀 날이 없다', () => {
  const s = blockMonthSummary({ blocks: [{ id: 'B1' }], routines: [monthly('r1', '말씀', 'morning', '2026-12-01')], settings: [{ slot: 'morning', title: '말씀', block_id: 'B1' }], monthStart: '2026-12-01', today: '2026-11-30' });
  assert.equal(s.get('B1').routines[0].due, 0);
  assert.equal(s.get('B1').routines[0].rate, null);
});

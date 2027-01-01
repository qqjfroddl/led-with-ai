import test from 'node:test';
import assert from 'node:assert/strict';
import { carryRoutines, carriedRows, hasRoutines, routineLines } from '../src/utils/routineCarry.js';
import { rollDay } from '../src/utils/lifeBlocks.js';

const U = 'u1'; const JAN = '2027-01-01';
const DEC = { morning: ['물 한 잔', ' 스트레칭 '], daytime: [], night: ['성찰노트'] };
/** 기억 속 DB — 같은 id는 무시, 읽은 뒤 바뀐 달 기록은 안 덮음 */
function memory(plans, rows = []) {
  const db = { plans, rows };
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  db.store = {
    plan: async (m) => (m in plans ? { daily_routines: structuredClone(plans[m]) } : null),
    pastPlans: async (m) => Object.keys(plans).filter((k) => k < m).sort().reverse().map((k) => ({ month_start: k, daily_routines: plans[k] })),
    activeIds: async (m) => rows.filter((r) => r.schedule.month === m && !r.deleted_at).map((r) => r.id),
    insertRows: async (list) => { const f = list.filter((r) => !rows.some((x) => x.id === r.id)); rows.push(...structuredClone(f)); return f.map((r) => r.id); },
    savePlan: async (m, before, daily) => { if (before ? !same(plans[m], before.daily_routines) : m in plans) return false; plans[m] = daily; return true; },
    retire: async (ids) => { rows.forEach((r) => { if (ids.includes(r.id)) { r.is_active = false; r.deleted_at = 'x'; } }); },
  };
  return db;
}
const go = (db, m = JAN) => carryRoutines(db.store, { userId: U, monthStart: m });

test('새 달이 비었으면 지난달 루틴이 1일부터 이어진다', async () => {
  const db = memory({ '2026-12-01': DEC });
  const r = await go(db);
  assert.equal(r.status, 'carried'); assert.equal(r.from, '2026-12-01');
  assert.deepEqual(db.rows.map((x) => [x.title, x.schedule.category, x.schedule.order, x.schedule.month, x.schedule.active_from_date]),
    [['물 한 잔', 'morning', 0, JAN, JAN], ['스트레칭', 'morning', 1, JAN, JAN], ['성찰노트', 'night', 0, JAN, JAN]]);
  assert.equal(db.plans[JAN].carried_from, '2026-12-01');
  assert.equal(db.plans['2026-12-01'].carried_from, undefined); // 지난달 기록은 그대로
});

test('월간 계획 글만 저장해 루틴 칸이 빈 달도, 몇 달 쉰 사람도 이어진다', async () => {
  const db = memory({ '2026-09-01': DEC, '2026-11-01': { morning: [], night: [] }, [JAN]: { morning: [], night: [] } });
  assert.equal((await go(db)).from, '2026-09-01');
  assert.equal(db.rows.length, 3);
});

test('이미 정한 달·처음 쓰는 사람·다른 루틴이 돌고 있는 달은 건드리지 않는다', async () => {
  const a = memory({ '2026-12-01': DEC, [JAN]: { morning: ['새 루틴'] } });
  assert.equal((await go(a)).status, 'has'); assert.equal(a.rows.length, 0); assert.deepEqual(a.plans[JAN], { morning: ['새 루틴'] });
  const b = memory({}); assert.equal((await go(b)).status, 'none'); assert.deepEqual(b.plans, {});
  const c = memory({ '2026-12-01': DEC }, [{ id: 'mine', title: 'x', schedule: { month: JAN } }]);
  assert.equal((await go(c)).status, 'has'); assert.equal(c.rows.length, 1);
});

test('폰·PC·서버가 동시에 이어도 한 벌이고, 다음 달에도 계속 이어진다', async () => {
  const db = memory({ '2026-12-01': DEC });
  const rs = await Promise.all([go(db), go(db), go(db)]);
  assert.equal(db.rows.length, 3); assert.ok(db.rows.every((r) => !r.deleted_at));
  assert.equal(rs.filter((r) => r.status === 'carried').length, 1);
  assert.ok(rs.every((r) => r.from === '2026-12-01' && r.rows.length === 3));
  assert.equal((await go(db, '2027-02-01')).from, JAN);
  assert.equal(db.plans['2027-02-01'].carried_from, JAN); assert.equal(db.rows.length, 6);
});

test('중간에 끊기면 다음에 이어서 끝낸다(두 벌 없음)', async () => {
  const db = memory({ '2026-12-01': DEC }); const save = db.store.savePlan;
  db.store.savePlan = async () => { throw new Error('끊김'); };
  await assert.rejects(go(db)); db.store.savePlan = save;
  assert.equal((await go(db)).status, 'carried'); assert.equal(db.rows.length, 3);
});

test('이어 붙이는 사이 사용자가 직접 적으면 그쪽을 따른다', async () => {
  const db = memory({ '2026-12-01': DEC }); const save = db.store.savePlan;
  db.store.savePlan = async (...a) => { db.plans[JAN] = { morning: ['물 한 잔'] }; return save(...a); };
  const r = await go(db);
  assert.equal(r.status, 'has'); assert.equal(r.from, null);
  assert.deepEqual(db.rows.filter((x) => !x.deleted_at).map((x) => x.title), ['물 한 잔']);
});

test('주중·주말 구분과 「주말은 쉼」을 그대로 이어 간다', async () => {
  const split = { ...DEC, weekend_split: true, weekend: { morning: ['산책'], daytime: [], night: [] } };
  assert.deepEqual(routineLines(split).map((l) => [l.title, l.dayType]), [['물 한 잔', 'weekday'], ['스트레칭', 'weekday'], ['성찰노트', 'weekday'], ['산책', 'weekend']]);
  const rest = { ...split, weekend_rest: true };
  assert.equal(routineLines(rest).some((l) => l.dayType === 'weekend'), false);
  const db = memory({ '2026-12-01': rest }); await go(db);
  assert.equal(db.plans[JAN].weekend_rest, true); assert.deepEqual(db.plans[JAN].weekend.morning, ['산책']); // 보관해 둔 주말 목록도
  assert.equal(hasRoutines({ weekend_split: true, weekend_rest: true, weekend: { morning: ['산책'] } }), false);
});

test('같은 줄을 두 번 적었어도 한 행, 사람·달이 다르면 다른 id', async () => {
  const mk = (o) => carriedRows({ morning: ['a', 'a', ''] }, { userId: U, monthStart: JAN, ...o });
  const [x] = await mk({}); assert.equal((await mk({})).length, 1);
  assert.match(x.id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal((await mk({}))[0].id, x.id);
  assert.notEqual((await mk({ userId: 'u2' }))[0].id, x.id); assert.notEqual((await mk({ monthStart: '2027-02-01' }))[0].id, x.id);
});

test('켜 둔 관심·목표 화면: 보던 해·달이 「지금」이었을 때만 새 해로', () => {
  const s = { today: '2026-12-31', year: 2026, month: '2026-12-01' };
  assert.deepEqual(rollDay(s, JAN), { today: JAN, year: 2027, month: JAN });
  assert.deepEqual(rollDay({ ...s, year: 2025, month: '2026-10-01' }, JAN), { today: JAN, year: 2025, month: '2026-10-01' });
});

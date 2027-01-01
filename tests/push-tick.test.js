import test from 'node:test';
import assert from 'node:assert/strict';
import { tick } from '../api/push-tick.js';

const c = { secret: 's', url: 'x', key: 'k', vapidPublic: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U', vapidPrivate: 'UUxI4O8-FbRouAevSmBQ6o18hgE4nSG3qwvJTfKc-ls', vapidSubject: 'mailto:t@example.com', missing: [] };
const R = (id, title, cat) => ({ id, user_id: 'u1', title, is_active: true, deleted_at: null, created_at: '2026-01-01T00:00:00Z', schedule: { type: 'daily', category: cat, active_from_date: '2026-01-01' } });

function fakeDb(tables) {
  const log = [];
  const deleted = []; const patched = [];
  return {
    log, deleted, patched,
    async get(path) { const t = path.split('?')[0]; return tables[t] || []; },
    async insertNew(table, rows) {
      const fresh = rows.filter((r) => !log.some((l) => l.user_id === r.user_id && l.kind === r.kind && l.ref === r.ref && l.day === r.day));
      log.push(...fresh); return fresh;
    },
    async patch(path, body) { patched.push([path, body]); },
    async del(path) { deleted.push(path); },
    async take(path) { const t = path.split('?')[0]; const due = decodeURIComponent(path.match(/due_at=lte\.([^&]+)/)[1]);
      const hit = (tables[t] || []).filter((r) => r.due_at <= due); tables[t] = (tables[t] || []).filter((r) => !hit.includes(r)); return hit; },
  };
}

const base = () => ({
  routine_settings: [{ user_id: 'u1', slot: 'night', title: '성찰노트', time_of_day: '22:00:00' }],
  notification_prefs: [],
  profiles: [{ id: 'u1', timezone: 'Asia/Seoul', status: 'approved', expires_at: null }],
  push_subscriptions: [{ id: 'd1', user_id: 'u1', endpoint: 'https://push.example/1', p256dh: 'p', auth: 'a', fail_count: 0 }, { id: 'd2', user_id: 'u1', endpoint: 'https://push.example/2', p256dh: 'p', auth: 'a', fail_count: 0 }],
  routines: [R('r1', '성찰노트', 'night')], routine_logs: [], daily_reflections: [],
});
const now = new Date('2026-11-30T13:01:00Z'); // 22:01 KST

test('기기 2대에 보내고, 같은 분에 다시 불려도 두 번 보내지 않음', async () => {
  const db = fakeDb(base()); const sentTo = [];
  const send = async (sub, payload) => { sentTo.push([sub.endpoint, JSON.parse(payload).title]); };
  const r1 = await tick({ now, c, db, send });
  assert.deepEqual(r1, { picked: 1, sent: 2 });
  assert.deepEqual(sentTo.map((x) => x[1]), ['성찰노트', '성찰노트']);
  const r2 = await tick({ now: new Date('2026-11-30T13:02:00Z'), c, db, send });
  assert.deepEqual(r2, { picked: 0, sent: 0 });
});

test('사라진 구독(410)은 지우고, 다른 실패는 횟수만 올림', async () => {
  const db = fakeDb(base());
  const send = async (sub) => { const e = new Error('x'); e.statusCode = sub.endpoint.endsWith('1') ? 410 : 500; throw e; };
  const r = await tick({ now, c, db, send });
  assert.equal(r.sent, 0);
  assert.deepEqual(db.deleted, ['push_subscriptions?id=eq.d1']);
  assert.deepEqual(db.patched[0], ['push_subscriptions?id=eq.d2', { fail_count: 1 }]);
});

test('이미 체크한 루틴·기기 없는 사람·만료된 사람은 안 보냄', async () => {
  const t = base(); t.routine_logs = [{ user_id: 'u1', routine_id: 'r1', date: '2026-11-30' }];
  assert.deepEqual(await tick({ now, c, db: fakeDb(t), send: async () => {} }), { picked: 0, sent: 0 });
  const t2 = base(); t2.push_subscriptions = [];
  assert.deepEqual(await tick({ now, c, db: fakeDb(t2), send: async () => {} }), { picked: 0, sent: 0 });
  const t3 = base(); t3.profiles = [{ id: 'u1', timezone: 'Asia/Seoul', status: 'approved', expires_at: '2026-11-01' }];
  assert.deepEqual(await tick({ now, c, db: fakeDb(t3), send: async () => {} }), { picked: 0, sent: 0 });
});

test('시험 알림: 본인만, 같은 분 두 번째는 막힘', async () => {
  const db = fakeDb(base()); let n = 0;
  const send = async () => { n++; };
  const a = await tick({ now, c, db, send, onlyUser: 'u1', test: true });
  const b = await tick({ now, c, db, send, onlyUser: 'u1', test: true });
  assert.deepEqual([a.picked, b.picked, n], [1, 0, 2]);
});

test('집중 타이머 끝: 끝난 것만 한 번 보내고, 10분 넘게 지난 건 버림', async () => {
  const t = base(); t.routine_settings = [];
  t.focus_alarms = [
    { user_id: 'u1', due_at: '2026-11-30T13:00:30.000Z', title: '분기 보고서', minutes: 25 },
  ];
  const db = fakeDb(t); const got = [];
  const send = async (sub, payload) => { got.push(JSON.parse(payload)); };
  const r1 = await tick({ now, c, db, send });
  assert.deepEqual(r1, { picked: 1, sent: 2 });
  assert.equal(got[0].title, '⏰ 「분기 보고서」 25분 끝');
  assert.equal(db.log.length, 0); // push_log에 적지 않음
  assert.deepEqual(await tick({ now, c, db, send }), { picked: 0, sent: 0 }); // 이미 가져감
  const t2 = base(); t2.routine_settings = [];
  t2.focus_alarms = [{ user_id: 'u1', due_at: '2026-11-30T12:40:00.000Z', title: null, minutes: 25 }];
  assert.deepEqual(await tick({ now, c, db: fakeDb(t2), send }), { picked: 0, sent: 0 });
  const t3 = base(); t3.routine_settings = [];
  t3.focus_alarms = [{ user_id: 'u1', due_at: '2026-11-30T13:05:00.000Z', title: null, minutes: 25 }];
  assert.deepEqual(await tick({ now, c, db: fakeDb(t3), send }), { picked: 0, sent: 0 }); // 아직 안 끝남
});

test('타이머 알림 표가 없어도 루틴 알림은 보냄', async () => {
  const db = fakeDb(base()); db.take = async () => { throw new Error('404'); };
  const r = await tick({ now, c, db, send: async () => {} });
  assert.equal(r.picked, 1);
});

test('할일 알림: 기기로 한 번만 보낸다(push_log)', async () => {
  const t = base(); t.routine_settings = [];
  t.todos = [{ id: 'td1', user_id: 'u1', title: '고객사 미팅', date: '2026-11-30', due_time: '22:10:00', remind_before: 10, is_done: false }];
  const db = fakeDb(t); const got = [];
  const send = async (sub, payload) => { got.push(JSON.parse(payload).title); };
  assert.deepEqual(await tick({ now, c, db, send }), { picked: 1, sent: 2 }); // 22:01 KST, 22:10의 10분 전
  assert.equal(got[0], '22:10 고객사 미팅');
  assert.deepEqual(await tick({ now: new Date('2026-11-30T13:02:00Z'), c, db, send }), { picked: 0, sent: 0 });
});

test('새 달 1일: 앱을 안 열어도 지난달 루틴을 이어 알림을 보낸다', async () => {
  const t = base(); t.routines = [];
  const rows = {}; const db = fakeDb(t); const get = db.get; const ins = db.insertNew;
  db.get = async (path) => {
    if (!path.startsWith('monthly_plans')) return get(path);
    return path.includes('month_start=lt.') ? [{ month_start: '2026-12-01', daily_routines: { night: ['성찰노트'] } }] : rows.monthly_plans || [];
  };
  db.insertNew = async (table, list, key) => { if (table === 'push_log') return ins(table, list); (rows[table] ||= []).push(...list); rows[`${table}-key`] = key; return list; };
  const got = []; const send = async (s, p) => { got.push(JSON.parse(p).title); };
  const jan = new Date('2027-01-01T13:01:00Z');
  assert.deepEqual(await tick({ now: new Date('2027-01-01T03:00:00Z'), c, db, send }), { picked: 0, sent: 0 }); // 울릴 시각이 아니면 아무것도 안 만든다
  assert.equal(rows.routines, undefined);
  assert.deepEqual(await tick({ now: jan, c, db, send }), { picked: 1, sent: 2 });
  assert.deepEqual(got, ['성찰노트', '성찰노트']);
  assert.equal(rows.routines[0].schedule.month, '2027-01-01'); assert.equal(rows['routines-key'], 'id');
  assert.equal(rows.monthly_plans[0].daily_routines.carried_from, '2026-12-01');
});

test('이어가기가 실패해도 다른 알림은 보낸다', async () => {
  const t = base(); t.routines = []; t.notification_prefs = [{ user_id: 'u1', morning_time: '22:00:00', evening_time: null }];
  const db = fakeDb(t); const get = db.get;
  db.get = async (p) => { if (p.startsWith('monthly_plans')) throw new Error('끊김'); return get(p); };
  assert.equal((await tick({ now, c, db, send: async () => {} })).picked, 1);
});

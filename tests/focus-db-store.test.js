import test from 'node:test';
import assert from 'node:assert/strict';
import { createDbStore } from '../src/features/focusTimer/timerDbStore.js';

// 아주 작은 가짜 supabase: focus_sessions select/insert만
function fakeSupabase({ rows = [], missing = false, failInsert = false } = {}) {
  const inserted = [];
  const q = (table) => {
    const st = { op: 'select', filters: [] };
    const api = {
      select() { return api; }, eq() { return api; }, gte() { return api; },
      insert(row) { st.op = 'insert'; st.row = row; return api; },
      then(res, rej) {
        return Promise.resolve().then(() => {
          if (missing) return { data: null, error: { code: 'PGRST205', message: `Could not find the table 'public.${table}'` } };
          if (st.op === 'insert') { if (failInsert) return { data: null, error: { code: '500', message: '네트워크' } }; inserted.push(st.row); return { data: null, error: null }; }
          return { data: rows, error: null };
        }).then(res, rej);
      },
    };
    return api;
  };
  return { from: q, inserted };
}
const memLocal = () => { const m = new Map(); return {
  addSpent(k, id, d, min) { const key = `${d}|${k}:${id}`; m.set(key, (m.get(key) || 0) + min); return m.get(key); },
  getSpent(k, id, d) { return m.get(`${d}|${k}:${id}`) || 0; },
  getDayTotal(d) { let s = 0; for (const [k, v] of m) if (k.startsWith(d)) s += v; return s; },
  loadRunning() { return null; }, saveRunning() {}, clearRunning() {}, getPref() {}, setPref() {}, keys: {},
}; };
const notMig = (e) => e?.code === 'PGRST205';
globalThis.localStorage ??= (() => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })();

test('ready: DB 기록으로 합계, free는 focus:free', async () => {
  const sb = fakeSupabase({ rows: [
    { kind: 'todo', item_id: 't1', day: '2026-11-29', minutes: 15 },
    { kind: 'todo', item_id: 't1', day: '2026-11-29', minutes: 25 },
    { kind: 'free', item_id: null, day: '2026-11-29', minutes: 10 },
  ] });
  let loaded = 0;
  const s = createDbStore({ supabase: sb, userId: 'u1', isNotMigrated: notMig, local: memLocal(), today: () => '2026-11-29', onLoad: () => loaded++ });
  await s.ready();
  assert.equal(s.getSpent('todo', 't1', '2026-11-29'), 40);
  assert.equal(s.getSpent('focus', 'free', '2026-11-29'), 10);
  assert.equal(s.getDayTotal('2026-11-29'), 50);
  assert.equal(loaded, 1);
});

test('addSpent: 캐시 즉시 반영 + DB 한 줄(kind 변환)', async () => {
  const sb = fakeSupabase();
  const s = createDbStore({ supabase: sb, userId: 'u1', isNotMigrated: notMig, local: memLocal(), today: () => '2026-11-29' });
  await s.ready();
  assert.equal(s.addSpent('routine', 'r1', '2026-11-29', 5), 5);
  assert.equal(s.addSpent('focus', 'free', '2026-11-29', 3), 3);
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(sb.inserted.map((r) => [r.kind, r.item_id, r.minutes]), [['routine', 'r1', 5], ['free', null, 3]]);
});

test('마이그레이션 전: 기기 저장으로 그대로 동작', async () => {
  const local = memLocal();
  const s = createDbStore({ supabase: fakeSupabase({ missing: true }), userId: 'u1', isNotMigrated: notMig, local, today: () => '2026-11-29' });
  await s.ready();
  s.addSpent('todo', 't1', '2026-11-29', 7);
  assert.equal(s.getSpent('todo', 't1', '2026-11-29'), 7);
  assert.equal(local.getSpent('todo', 't1', '2026-11-29'), 7);
});

test('저장 실패: 화면엔 남고, 보낼 것으로 모았다가 다음 ready에 다시 보냄', async () => {
  localStorage.setItem('led-focus-pending', '[]');
  const bad = fakeSupabase({ failInsert: true });
  const s = createDbStore({ supabase: bad, userId: 'u1', isNotMigrated: notMig, local: memLocal(), today: () => '2026-11-29' });
  await s.ready();
  s.addSpent('todo', 't9', '2026-11-29', 12);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(s.getSpent('todo', 't9', '2026-11-29'), 12);
  assert.equal(JSON.parse(localStorage.getItem('led-focus-pending')).length, 1);
  const good = fakeSupabase();
  const s2 = createDbStore({ supabase: good, userId: 'u1', isNotMigrated: notMig, local: memLocal(), today: () => '2026-11-29' });
  await s2.ready();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(s2.getSpent('todo', 't9', '2026-11-29'), 12); // 못 보낸 것도 합계에
  assert.equal(good.inserted.length, 1);
  assert.equal(JSON.parse(localStorage.getItem('led-focus-pending')).length, 0);
});

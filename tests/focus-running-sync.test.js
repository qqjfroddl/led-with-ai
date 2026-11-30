// 진행 중 집중 타이머 기기 간 잇기 (2026-11-30 소장님 결정) — 폰·PC·대시보드가 같은 타이머를 본다
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDbStore } from '../src/features/focusTimer/timerDbStore.js';

// 기기 하나 = 저장소(localStorage) 하나. 서버(DB)는 기기끼리 같이 쓴다
function makeServer() {
  let clock = Date.parse('2026-11-30T10:00:00Z');
  const db = { running: new Map(), sessions: [] };
  const now = () => new Date((clock += 1000)).toISOString();
  function client() {
    const from = (table) => {
      const st = { op: 'select', eqs: {} };
      const api = {
        select() { return api; }, gte() { return api; },
        eq(k, v) { st.eqs[k] = v; return api; },
        upsert(row) { st.op = 'upsert'; st.row = row; return api; },
        insert(row) { st.op = 'insert'; st.row = row; return api; },
        single() { st.one = true; return api; }, maybeSingle() { st.one = true; return api; },
        then(res, rej) {
          return Promise.resolve().then(() => {
            if (table === 'focus_running') {
              if (st.op === 'upsert') { const r = { ...st.row, updated_at: now() }; db.running.set(r.user_id, r); return { data: { updated_at: r.updated_at }, error: null }; }
              const r = db.running.get(st.eqs.user_id);
              return { data: r ? { run: r.run, updated_at: r.updated_at } : null, error: null };
            }
            if (st.op === 'insert') {
              if (st.row.run_id && db.sessions.some((x) => x.user_id === st.row.user_id && x.run_id === st.row.run_id)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
              db.sessions.push(st.row); return { data: null, error: null };
            }
            return { data: db.sessions.filter((x) => x.user_id === st.eqs.user_id), error: null };
          }).then(res, rej);
        },
      };
      return api;
    };
    return { from };
  }
  return { db, client };
}

function device() {
  const m = new Map();
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  let running = null;
  const local = {
    addSpent: () => 0, getSpent: () => 0, getDayTotal: () => 0, getPref() {}, setPref() {}, keys: {},
    loadRunning: () => running, saveRunning: (r) => { running = r; }, clearRunning: () => { running = null; },
  };
  return { storage, local };
}
// 이 파일의 store는 localStorage를 전역에서 읽는다 — 기기를 바꿀 때마다 그 기기 저장소로 갈아 끼운다
const on = (dev, fn) => { globalThis.localStorage = dev.storage; return fn(); };
const tick = () => new Promise((r) => setTimeout(r, 5));
const RUN = (id, status = 'running') => ({ v: 1, id, status, totalMs: 1500000, endAt: Date.now() + 1500000, date: '2026-11-30', target: null });

async function pair() {
  const server = makeServer();
  const A = device(), B = device();
  let remoteB = 0;
  const sA = on(A, () => createDbStore({ supabase: server.client(), userId: 'u1', local: A.local, autoSync: false, today: () => '2026-11-30' }));
  const sB = on(B, () => createDbStore({ supabase: server.client(), userId: 'u1', local: B.local, autoSync: false, today: () => '2026-11-30' }));
  sB.onRemoteRunning(() => remoteB++);
  await on(A, () => sA.ready()); await on(B, () => sB.ready());
  return { server, A, B, sA, sB, remote: () => remoteB };
}

test('폰(A)에서 시작한 타이머가 PC(B)에 들어오고, B 위젯에 알린다', async () => {
  const { A, B, sA, sB, remote } = await pair();
  on(A, () => sA.saveRunning(RUN('ft-1'))); await tick();
  await on(B, () => sB.syncRunning());
  assert.equal(B.local.loadRunning()?.id, 'ft-1');
  assert.equal(remote(), 1);
  await on(B, () => sB.syncRunning()); // 같은 값을 또 받으면 다시 알리지 않는다
  assert.equal(remote(), 1);
});

test('B에서 그만(비움)하면 A에서도 사라진다', async () => {
  const { A, B, sA, sB } = await pair();
  on(A, () => sA.saveRunning(RUN('ft-2'))); await tick();
  await on(B, () => sB.syncRunning());
  on(B, () => sB.clearRunning()); await tick();
  await on(A, () => sA.syncRunning());
  assert.equal(A.local.loadRunning(), null);
});

test('처음 열 때 이 기기에 남은 묵은 타이머가 다른 기기의 새 타이머를 덮지 않는다', async () => {
  const server = makeServer();
  const A = device(), B = device();
  const sA = on(A, () => createDbStore({ supabase: server.client(), userId: 'u1', local: A.local, autoSync: false, today: () => '2026-11-30' }));
  await on(A, () => sA.ready());
  on(A, () => sA.saveRunning(RUN('ft-new'))); await tick();
  // B: 며칠 전 타이머가 남아 있고, 열자마자(맞추기 전) 끝 처리로 저장을 시도한다
  B.local.saveRunning(RUN('ft-old', 'done'));
  const sB = on(B, () => createDbStore({ supabase: server.client(), userId: 'u1', local: B.local, autoSync: false, today: () => '2026-11-30' }));
  on(B, () => sB.saveRunning(RUN('ft-old', 'done')));
  await on(B, () => sB.ready());
  assert.equal(server.db.running.get('u1').run.id, 'ft-new', 'DB는 A의 새 타이머 그대로');
  assert.equal(B.local.loadRunning().id, 'ft-new', 'B는 A의 타이머를 받는다');
});

test('DB가 비어 있으면 이 기기 타이머를 올린다', async () => {
  const server = makeServer();
  const A = device();
  A.local.saveRunning(RUN('ft-only'));
  const sA = on(A, () => createDbStore({ supabase: server.client(), userId: 'u1', local: A.local, autoSync: false, today: () => '2026-11-30' }));
  await on(A, () => sA.ready());
  assert.equal(server.db.running.get('u1').run.id, 'ft-only');
});

test('같은 타이머가 두 기기에서 끝나도 집중 시간은 한 번만 쌓인다', async () => {
  const { server, A, B, sA, sB } = await pair();
  const sB2 = sB; // B 화면 합계는 다시 그리기(onLoad)로 바로잡힌다
  on(A, () => sA.addSpent('focus', 'free', '2026-11-30', 25, 'ft-9'));
  await tick();
  const before = on(B, () => sB2.addSpent('focus', 'free', '2026-11-30', 25, 'ft-9'));
  assert.equal(before, 25);
  await tick();
  assert.equal(server.db.sessions.filter((r) => r.run_id === 'ft-9').length, 1);
  assert.equal(on(B, () => sB2.getSpent('focus', 'free', '2026-11-30')), 0, 'B 화면 합계에서도 뺀다');
});

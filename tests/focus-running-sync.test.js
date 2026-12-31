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
  const sB2 = sB; // B는 「이미 기록됨」을 받으면 그날을 DB에서 다시 읽는다
  on(A, () => sA.addSpent('focus', 'free', '2026-11-30', 25, 'ft-9'));
  await tick();
  const before = on(B, () => sB2.addSpent('focus', 'free', '2026-11-30', 25, 'ft-9'));
  assert.equal(before, 25);
  await tick();
  assert.equal(server.db.sessions.filter((r) => r.run_id === 'ft-9').length, 1);
  // 2026-12-08 수정: 예전엔 B 화면에서 빼서 0이 됐다(A의 줄은 B 캐시에 없어 방금 한 시간이 사라짐 = 소장님 「누락」)
  assert.equal(on(B, () => sB2.getSpent('focus', 'free', '2026-11-30')), 25, 'B 화면에 DB 값(한 번)이 남는다');
});

// ── 2026-12-08 소장님 「종종 누락」 — 쌓인 집중 시간도 기기 사이에서 바로 맞춘다 ──
async function pairWithLoad() {
  const server = makeServer();
  const A = device(), B = device();
  const loads = { A: 0, B: 0 };
  const sA = on(A, () => createDbStore({ supabase: server.client(), userId: 'u1', local: A.local, autoSync: false, today: () => '2026-11-30', onLoad: () => loads.A++ }));
  const sB = on(B, () => createDbStore({ supabase: server.client(), userId: 'u1', local: B.local, autoSync: false, today: () => '2026-11-30', onLoad: () => loads.B++ }));
  await on(A, () => sA.ready()); await on(B, () => sB.ready());
  return { server, A, B, sA, sB, loads };
}

test('폰(A)에서 끝난 집중 시간이 다음 동기화(15초) 때 대시보드(B)에 보인다', async () => {
  const { A, B, sA, sB, loads } = await pairWithLoad();
  on(A, () => sA.addSpent('todo', 'baxter', '2026-11-30', 25, 'ft-10')); await tick();
  assert.equal(on(B, () => sB.getSpent('todo', 'baxter', '2026-11-30')), 0); // 아직 안 받음
  const before = loads.B;
  await on(B, () => sB.syncRunning());
  assert.equal(on(B, () => sB.getSpent('todo', 'baxter', '2026-11-30')), 25);
  assert.equal(loads.B, before + 1); // 배지를 다시 그리게 알림
  await on(B, () => sB.syncRunning()); // 바뀐 게 없으면 다시 그리지 않는다
  assert.equal(loads.B, before + 1);
});

test('같은 타이머가 두 기기에서 끝나도 늦은 쪽 화면에서 시간이 사라지지 않는다(한 번만 셈)', async () => {
  const { server, A, B, sA, sB } = await pairWithLoad();
  on(A, () => sA.addSpent('todo', 'baxter', '2026-11-30', 25, 'ft-11')); await tick();
  on(B, () => sB.addSpent('todo', 'baxter', '2026-11-30', 25, 'ft-11')); await tick(); await tick();
  assert.equal(server.db.sessions.length, 1);
  assert.equal(on(B, () => sB.getSpent('todo', 'baxter', '2026-11-30')), 25); // 예전엔 0으로 사라졌다
  assert.equal(on(A, () => sA.getSpent('todo', 'baxter', '2026-11-30')), 25);
});

test('보낼 것을 다시 보내는 사이 새로 실패한 기록을 지우지 않는다', async () => {
  const server = makeServer();
  const A = device();
  const base = server.client();
  let fail = true;
  const flaky = { from: (t) => {
    const q = base.from(t);
    const ins = q.insert;
    q.insert = (row) => { if (fail && t === 'focus_sessions') { const api = { then: (res) => Promise.resolve({ data: null, error: { code: '500', message: '네트워크' } }).then(res) }; return api; } return ins(row); };
    return q;
  } };
  const s = on(A, () => createDbStore({ supabase: flaky, userId: 'u1', local: A.local, autoSync: false, today: () => '2026-11-30' }));
  await on(A, () => s.ready());
  on(A, () => s.addSpent('todo', 't1', '2026-11-30', 10, 'r1')); await tick();
  assert.equal(JSON.parse(A.storage.getItem('led-focus-pending')).length, 1);
  fail = false;
  const sync = on(A, () => s.syncRunning()); // 보낼 것 다시 보내기 시작
  fail = true;
  on(A, () => s.addSpent('todo', 't2', '2026-11-30', 15, 'r2')); // 그 사이 새 기록 실패
  await sync; await tick();
  const left = JSON.parse(A.storage.getItem('led-focus-pending'));
  assert.ok(left.some((r) => r.run_id === 'r2'), '새로 실패한 기록이 남아 있어야 한다');
});

// 2026-12-11 소장님 「완료·정지를 눌러도 알람이 몇 초 더 울린다」 — 다른 창이 울리는 동안은 1초 주기를 기다리지 않는다
test('울리는 동안(watchRunning) 다른 기기에서 답하면 15초를 기다리지 않고 곧 받는다', async () => {
  const { A, B, sA, sB, remote } = await pair();
  on(A, () => sA.saveRunning(RUN('ft-w', 'done'))); await tick();
  await on(B, () => sB.syncRunning());
  const before = remote();
  globalThis.localStorage = B.storage;
  sB.watchRunning(500, 20); // B가 울리는 중
  on(A, () => sA.clearRunning()); await tick(); // A에서 「다 끝났어요」
  globalThis.localStorage = B.storage;
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(B.local.loadRunning(), null, 'B도 비워짐 → 위젯이 소리를 멈춘다');
  assert.ok(remote() > before, 'B 위젯에 알림');
  sB.unwatchRunning();
});

test('watchRunning은 울림 시간이 지나면 저절로 그친다', async () => {
  const { server, sB, B } = await pair();
  let pulls = 0;
  const orig = server.db.running.get.bind(server.db.running);
  server.db.running.get = (k) => { pulls++; return orig(k); };
  globalThis.localStorage = B.storage;
  sB.watchRunning(60, 10);
  await new Promise((r) => setTimeout(r, 150));
  const after = pulls;
  await new Promise((r) => setTimeout(r, 80));
  assert.ok(after > 0, '울리는 동안은 받는다');
  assert.equal(pulls, after, '지나면 더 받지 않는다');
});

test('실시간 알림: 답하는 순간 같은 사용자의 다른 창에 방송하고, 받는 쪽은 힌트를 받은 뒤 DB를 다시 읽는다', async () => {
  const server = makeServer();
  // 같은 이름 채널끼리 메시지를 나르는 가짜 실시간
  const subs = new Map();
  const withRealtime = (c) => ({
    ...c,
    channel(name) {
      const handlers = [];
      const ch = {
        on(_t, _f, fn) { handlers.push(fn); return ch; },
        subscribe(cb) { (subs.get(name) || subs.set(name, []).get(name)).push(ch); cb('SUBSCRIBED'); return ch; },
        send(msg) { for (const o of subs.get(name) || []) if (o !== ch) o._h.forEach((f) => f(msg)); return Promise.resolve('ok'); },
        _h: handlers,
      };
      return ch;
    },
    removeChannel() {},
  });
  const A = device(), B = device();
  const sA = on(A, () => createDbStore({ supabase: withRealtime(server.client()), userId: 'u1', local: A.local, autoSync: false, today: () => '2026-11-30' }));
  const sB = on(B, () => createDbStore({ supabase: withRealtime(server.client()), userId: 'u1', local: B.local, autoSync: false, today: () => '2026-11-30' }));
  await on(A, () => sA.ready()); await on(B, () => sB.ready());
  sA.openChannel(); sB.openChannel();
  const hints = [];
  sB.onRemoteHint((h) => hints.push(h));
  const hushed = { ...RUN('ft-rt', 'done'), hushed: true };
  on(A, () => sA.saveRunning(hushed));
  assert.deepEqual(hints.at(-1), { id: 'ft-rt', status: 'done', hushed: true, endAt: hushed.endAt }, '소리 멈추기가 곧바로 전해진다(끝 시각 포함 — 멈춤·재개 판정용)');
  on(A, () => sA.clearRunning());
  assert.deepEqual(hints.at(-1), { id: null, status: null, hushed: false, endAt: null }, '다 끝났어요(비움)도 곧바로');
  globalThis.localStorage = B.storage;
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(B.local.loadRunning(), null, '그 뒤 DB에서 받아 상태도 맞춘다');
  sA.dispose(); sB.dispose();
});

test('소리 설정 맞추기: 한 창에서 무음으로 하면 열린 다른 창에 바로 전해지고, 계정에 남아 나중에 연 창도 무음으로 시작한다', async () => {
  const server = makeServer();
  const subs = new Map();
  let meta = {}; // 계정 정보(user_metadata) — 기기끼리 같이 쓴다
  const withRealtime = (c) => ({
    ...c,
    channel(name) {
      const handlers = [];
      const ch = {
        on(_t, _f, fn) { handlers.push(fn); return ch; },
        subscribe(cb) { (subs.get(name) || subs.set(name, []).get(name)).push(ch); cb('SUBSCRIBED'); return ch; },
        send(msg) { for (const o of subs.get(name) || []) if (o !== ch) o._h.forEach((f) => f(msg)); return Promise.resolve('ok'); },
        _h: handlers,
      };
      return ch;
    },
    removeChannel() {},
    auth: {
      async updateUser({ data }) { meta = { ...meta, ...data }; return { data: { user: { user_metadata: meta } }, error: null }; },
      async getUser() { return { data: { user: { user_metadata: meta } }, error: null }; },
    },
  });
  // 설정을 실제로 저장하는 기기
  const dev = () => {
    const d = device();
    const prefs = {};
    d.local.getPref = (k) => prefs[k];
    d.local.setPref = (k, v) => { prefs[k] = v; };
    d.prefs = prefs;
    return d;
  };
  const A = dev(), B = dev();
  const sA = on(A, () => createDbStore({ supabase: withRealtime(server.client()), userId: 'u1', local: A.local, autoSync: false, today: () => '2026-11-30' }));
  const sB = on(B, () => createDbStore({ supabase: withRealtime(server.client()), userId: 'u1', local: B.local, autoSync: false, today: () => '2026-11-30' }));
  await on(A, () => sA.ready()); await on(B, () => sB.ready());
  sA.openChannel(); sB.openChannel();
  let told = 0;
  sB.onRemotePrefs(() => { told++; });
  B.prefs.soundCfg = { type: 'beep', volume: 70, repeat: true };
  on(A, () => { sA.setPref('soundCfg', { type: 'beep', volume: 0, repeat: true }); sA.setPref('sound', false); sA.setPref('lastMinutes', 25); });
  globalThis.localStorage = B.storage;
  await new Promise((r) => setTimeout(r, 320));
  assert.equal(B.prefs.soundCfg.volume, 0, '열린 다른 창도 무음이 된다');
  assert.equal(B.prefs.sound, false);
  assert.equal(B.prefs.lastMinutes, undefined, '마지막 분 같은 기기 설정은 옮기지 않는다');
  assert.equal(told, 1, '위젯에 한 번 알린다(소리 멈추기·다시 그리기)');
  assert.equal(meta.focus_prefs.soundCfg.volume, 0, '계정에 남는다');
  // 나중에 연 기기 C — 예전 설정(소리 켬)이 남아 있어도 계정의 더 늦은 설정을 따른다
  const C = dev();
  C.prefs.soundCfg = { type: 'bell', volume: 80, repeat: false };
  const sC = on(C, () => createDbStore({ supabase: withRealtime(server.client()), userId: 'u1', local: C.local, autoSync: false, today: () => '2026-11-30' }));
  await on(C, () => sC.pullPrefs({ force: true }));
  assert.equal(C.prefs.soundCfg.volume, 0, '나중에 연 창도 무음으로 시작한다');
  sA.dispose(); sB.dispose(); sC.dispose();
});

test('같은 폰에서 다른 계정으로 로그인하면 앞사람의 타이머가 넘어가지 않는다', async () => {
  const server = makeServer(); const dev = device();
  const open = (userId) => on(dev, () => createDbStore({ supabase: server.client(), userId, local: dev.local, autoSync: false, today: () => '2026-12-31' }));
  const s1 = open('u1'); await on(dev, () => s1.ready());
  on(dev, () => s1.saveRunning(RUN('ft-u1'))); await tick();
  const s2 = open('u2');
  assert.equal(dev.local.loadRunning(), null);
  await on(dev, () => s2.ready()); await tick();
  assert.equal(server.db.running.get('u2')?.run ?? null, null);
  assert.equal(server.db.running.get('u1').run.id, 'ft-u1'); // 앞사람 기록은 그대로
  const s3 = open('u1'); await on(dev, () => s3.ready());     // 다시 돌아오면 이어진다
  assert.equal(dev.local.loadRunning()?.id, 'ft-u1');
});

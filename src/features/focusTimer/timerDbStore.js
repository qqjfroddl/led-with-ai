// 집중 시간 DB 저장 어댑터(인생관리 2.0 2단계) — createLocalStore와 같은 동기 인터페이스.
// - 누적(addSpent)은 DB focus_sessions에 한 줄씩. 화면은 캐시로 즉시 답한다
// - 진행 중 타이머(2026-11-30 소장님 결정): 기기 저장을 정본으로 즉시 답하고, DB focus_running(사용자당 1줄)에
//   같이 올린다. 다른 기기(폰·PC·박소장 대시보드)가 바꾼 것은 화면이 보일 때·돌아올 때·15초마다 받아 온다
// - 같은 타이머 한 번이 두 기기에서 동시에 끝나도 run_id로 한 줄만 남는다(DB 고유 색인)
// - 쌓인 집중 시간도 15초마다 오늘 것을 다시 받는다(2026-12-08 소장님 「종종 누락」) — 폰에서 끝난 타이머가
//   대시보드에 바로 보이게. 「이미 기록됨」을 받으면 빼지 않고 DB에서 그날을 다시 읽는다(빼면 상대 기기 줄이
//   아직 캐시에 없어 방금 한 시간이 화면에서 사라졌다)
// - 테이블이 없거나(마이그레이션 전) 저장이 실패하면 기기에 「보낼 것」으로 모아 두고 다음 ready()에 다시 보낸다
import { createLocalStore } from './timerStore.js';

const PENDING_KEY = 'led-focus-pending';
const OWNER_KEY = 'led-focus-owner'; // 이 기기에 남은 타이머가 누구 것인지
const RUN_AT_KEY = 'led-focus-running-at'; // 이 기기가 마지막으로 맞춘 DB 시각(서버 시각)
const DAYS_BACK = 31;
const SYNC_EVERY_MS = 15000;
const PREFS_AT_KEY = 'led-focus-prefs-at'; // 이 기기 소리 설정을 마지막으로 바꾼(받은) 시각
const SHARED_PREFS = ['soundCfg', 'sound', 'notifyAlso', 'pushAlso']; // 기기 사이에 맞추는 설정 — 마지막 분·고르기 같은 건 기기마다

const kindToDb = (kind) => (kind === 'todo' || kind === 'routine' ? kind : 'free');
const kindFromDb = (kind) => (kind === 'free' ? 'focus' : kind);
const keyOf = (kind, id) => `${kind}:${id}`;
const isDuplicate = (e) => String(e?.code || '') === '23505';
const isRunIdMissing = (e) => /run_id/.test(String(e?.message || '')) && /column|schema cache/i.test(String(e?.message || ''));

function lsGet(key) { try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; } }
function lsSet(key, v) { try { globalThis.localStorage?.setItem(key, v); } catch { /* 무시 */ } }
function readPending() { try { return JSON.parse(lsGet(PENDING_KEY) || '[]'); } catch { return []; } }
function writePending(list) { lsSet(PENDING_KEY, JSON.stringify(list.slice(-500))); }

/**
 * @param {{ supabase, userId: string, isNotMigrated?: (e)=>boolean, local?: object, daysBack?: number, today?: () => string,
 *           onLoad?: () => void, syncEveryMs?: number, autoSync?: boolean }} o
 *   autoSync=false면 화면 이벤트·주기 받기를 걸지 않는다(테스트). syncRunning()으로 직접 부른다
 */
export function createDbStore({ supabase, userId, isNotMigrated = () => false, local = createLocalStore(), daysBack = DAYS_BACK, today, onLoad,
  syncEveryMs = SYNC_EVERY_MS, autoSync = true } = {}) {
  // 같은 폰에서 다른 계정으로 로그인했으면 앞사람의 진행 중 타이머를 버린다 — 새 계정 DB로 올라가지 않게 (2026-12-31)
  const owner = lsGet(OWNER_KEY);
  if (owner && owner !== userId) { local.clearRunning(); lsSet(RUN_AT_KEY, ''); }
  if (owner !== userId) lsSet(OWNER_KEY, userId);
  const cache = new Map(); // date → Map(key → minutes)
  let dbOk = true;
  let runIdOk = true;   // focus_sessions.run_id 칸이 있다
  let runOk = true;     // focus_running 표가 있다
  let remoteRunning = null; // 다른 기기가 바꾼 타이머를 받았을 때 부를 함수(위젯이 건다)
  let pushSeq = 0;      // 올리기 순번 — 받기 도중 올리기가 끼면 받은 값을 버린다
  let inflight = 0;
  let dirty = false;    // 올리기가 실패해 DB가 이 기기보다 뒤처져 있다
  let syncing = null;
  let synced = false;   // 처음 한 번 DB와 맞췄다 — 그 전에는 올리지 않는다(이 기기의 묵은 타이머가 다른 기기 것을 덮지 않게)
  let held = false;     // 맞추기 전에 이 기기에서 바뀐 것이 있다
  let sending = 0;      // 집중 시간 보내는 중 — 이 사이에 받은 값은 쓰지 않는다
  let sendSeq = 0;
  let loadedOnce = false;
  const unbind = [];
  const todayStr = () => today?.() || new Date().toISOString().slice(0, 10);

  const bump = (date, key, min) => {
    if (!cache.has(date)) cache.set(date, new Map());
    const m = cache.get(date);
    m.set(key, (m.get(key) || 0) + min);
    return m.get(key);
  };

  async function send(row) {
    let r = row;
    if (!runIdOk && 'run_id' in r) { const { run_id: _drop, ...rest } = r; r = rest; }
    const { error } = await supabase.from('focus_sessions').insert(r);
    if (!error) return 'ok';
    if (isDuplicate(error)) return 'duplicate'; // 다른 기기가 이 타이머를 이미 기록했다
    if ('run_id' in r && isRunIdMissing(error)) { runIdOk = false; return send(row); } // 칸 추가 전 — 옛 방식으로
    if (isNotMigrated(error)) dbOk = false;
    throw error;
  }

  async function flushPending() {
    const list = readPending();
    if (!list.length) return;
    const sent = new Map(); // 같은 내용 줄이 둘일 수 있어 개수로 센다
    sending++; sendSeq++; // 보내는 사이 다시 읽으면 DB 줄과 보낼 것이 겹쳐 두 번 세어진다
    try {
      for (const row of list) {
        try { await send(row); const k = JSON.stringify(row); sent.set(k, (sent.get(k) || 0) + 1); } catch { /* 남겨 둔다 */ }
      }
      // 보내는 사이 새로 쌓인 「보낼 것」을 지우지 않게, 지금 목록에서 보낸 것만 뺀다
      writePending(readPending().filter((r) => {
        const k = JSON.stringify(r);
        const n = sent.get(k) || 0;
        if (!n) return true;
        sent.set(k, n - 1);
        return false;
      }));
    } finally { sending--; sendSeq++; }
  }

  /** fromDay(포함) 이후 집중 기록을 DB에서 다시 읽어 그 날짜들의 캐시를 바꾼다. 보내는 중이면 건너뛴다 */
  async function loadSessions(fromDay) {
    if (!dbOk) return false;
    const seq = sendSeq;
    const { data, error } = await supabase.from('focus_sessions').select('kind, item_id, day, minutes')
      .eq('user_id', userId).gte('day', fromDay);
    if (error) { if (isNotMigrated(error)) dbOk = false; throw error; }
    if (seq !== sendSeq || sending > 0) return false; // 받는 사이에 이 기기가 보냈다 — 다음에 다시
    const before = sig(fromDay);
    for (const d of [...cache.keys()]) if (d >= fromDay) cache.delete(d);
    for (const r of data || []) bump(r.day, keyOf(kindFromDb(r.kind), r.item_id || 'free'), r.minutes);
    // 아직 못 보낸 것도 화면 합계에 넣는다
    for (const r of readPending()) if (r.day >= fromDay) bump(r.day, keyOf(kindFromDb(r.kind), r.item_id || 'free'), r.minutes);
    return sig(fromDay) !== before;
  }
  function sig(fromDay) {
    const out = [];
    for (const [d, m] of cache) if (d >= fromDay) for (const [k, v] of m) out.push(`${d}|${k}|${v}`);
    return out.sort().join(',');
  }
  async function refreshToday() {
    if (!loadedOnce || !dbOk) return;
    if (readPending().length) await flushPending().catch(() => {});
    if (await loadSessions(todayStr()).catch(() => false)) onLoad?.();
  }

  // ── 진행 중 타이머 잇기 ──
  async function pushRunning(run) {
    if (!runOk) return;
    pushSeq++;
    inflight++;
    try {
      const { data, error } = await supabase.from('focus_running')
        .upsert({ user_id: userId, run: run ?? null }, { onConflict: 'user_id' })
        .select('updated_at').single();
      if (error) {
        if (isNotMigrated(error)) runOk = false;
        else dirty = true;
        return;
      }
      dirty = false;
      if (data?.updated_at) lsSet(RUN_AT_KEY, data.updated_at);
    } catch {
      dirty = true;
    } finally {
      inflight--;
    }
  }

  /** DB의 타이머를 받아 이 기기보다 나중이면 이 기기에 덮는다. 바뀌었으면 위젯에 알린다 */
  async function pullRunning() {
    if (!runOk) return;
    if (dirty) { await pushRunning(local.loadRunning()); if (dirty) return; } // 못 올린 게 먼저다
    const seq = pushSeq;
    const { data, error } = await supabase.from('focus_running').select('run, updated_at').eq('user_id', userId).maybeSingle();
    if (error) { if (isNotMigrated(error)) runOk = false; return; }
    if (seq !== pushSeq || inflight > 0) return; // 받는 사이에 이 기기가 바꿨다 — 이 기기 값이 더 새롭다
    const first = !synced;
    synced = true;
    const cur = local.loadRunning();
    if (!data) { if (cur) await pushRunning(cur); held = false; return; } // DB에 아직 없음 — 이 기기 것을 올린다
    const at = lsGet(RUN_AT_KEY);
    if (at && Date.parse(data.updated_at) <= Date.parse(at)) { // DB가 이 기기보다 새롭지 않다
      if (first && held) { held = false; await pushRunning(cur); } // 맞추기 전에 이 기기에서 바뀐 것을 이제 올린다
      return;
    }
    held = false; // 다른 기기가 나중에 바꿨다 — 그쪽이 정본
    lsSet(RUN_AT_KEY, data.updated_at);
    if (JSON.stringify(cur ?? null) === JSON.stringify(data.run ?? null)) return;
    if (data.run) local.saveRunning(data.run); else local.clearRunning();
    try { remoteRunning?.(); } catch (e) { console.error('[focusTimer] 다른 기기 타이머 반영 오류', e); }
  }

  function syncRunning() {
    syncing ??= Promise.all([pullRunning().catch(() => {}), refreshToday()]).finally(() => { syncing = null; });
    return syncing;
  }

  // ── 실시간 알림(2026-12-11 소장님 「대시보드에서 완료를 눌러도 소리가 더 난다」) ──
  // 답하는 순간(다 끝났어요·닫기·소리 멈추기·그만) 같은 사용자의 다른 창·기기에 Supabase 실시간 방송으로 알린다(약 0.1초).
  // 방송에는 「어느 타이머가 어떻게 됐나」(id·상태)만 싣는다 — 받는 쪽은 소리만 끄고, 상태는 DB에서 다시 받아 맞춘다.
  // 그래서 누가 이 이름으로 가짜 방송을 보내도 할 수 있는 일은 「소리 끄기」뿐이다. DB 구조는 바꾸지 않는다.
  let chan = null;
  let chanReady = false;
  let remoteHint = null;
  function openChannel() {
    if (chan || typeof supabase.channel !== 'function') return;
    try {
      chan = supabase.channel(`focus-run:${userId}`, { config: { broadcast: { self: false } } });
      chan.on('broadcast', { event: 'run' }, (msg) => {
        if (msg?.event && msg.event !== 'run') return;
        try { remoteHint?.(msg?.payload || {}); } catch (e) { console.error('[focusTimer] 실시간 알림 처리 오류', e); }
        setTimeout(() => { pullRunning().catch(() => {}); }, 400); // 보낸 쪽 저장이 DB에 닿을 시간
      });
      // 다른 창·기기에서 소리 설정(무음 등)을 바꿨다 — 이 창 설정도 바로 바꾼다(2026-12-11)
      chan.on('broadcast', { event: 'prefs' }, (msg) => {
        if (msg?.event && msg.event !== 'prefs') return;
        const p = msg?.payload || {};
        applyPrefs(p.prefs, p.at);
      });
      chan.subscribe((status) => { chanReady = status === 'SUBSCRIBED'; });
      unbind.push(() => { chanReady = false; try { supabase.removeChannel?.(chan); } catch { /* 무시 */ } chan = null; });
    } catch { chan = null; /* 실시간이 안 되면 주기 받기로만 */ }
  }
  function announce(run) {
    if (!chan || !chanReady) return;
    const payload = { id: run?.id ?? null, status: run?.status ?? null, hushed: run?.hushed === true, endAt: Number.isFinite(run?.endAt) ? run.endAt : null };
    try { Promise.resolve(chan.send({ type: 'broadcast', event: 'run', payload })).catch(() => {}); } catch { /* 무시 */ }
  }

  function startAutoSync() {
    if (!autoSync || unbind.length) return;
    openChannel();
    const doc = globalThis.document;
    const visible = () => !doc || doc.visibilityState !== 'hidden';
    const onVis = () => { if (visible()) { syncRunning(); pullPrefs(); } };
    if (doc) { doc.addEventListener('visibilitychange', onVis); unbind.push(() => doc.removeEventListener('visibilitychange', onVis)); }
    if (globalThis.addEventListener) { globalThis.addEventListener('focus', onVis); unbind.push(() => globalThis.removeEventListener('focus', onVis)); }
    const h = setInterval(() => { if (visible()) syncRunning(); }, syncEveryMs);
    h?.unref?.(); // (node 테스트) 주기 받기가 프로세스를 붙잡지 않게
    unbind.push(() => clearInterval(h));
  }

  // ── 소리 설정을 기기·창 사이에 맞춘다 (2026-12-11 소장님 「무음으로 했는데도 소리난다」) ──
  // 설정은 기기 저장(localStorage)이라 사이트(주소)마다 따로였다 — 대시보드 안 앱에서 무음으로 해도 앱 탭·폰은 소리가 켜진 채였다.
  // 바꾸면 ① 열린 창에 실시간으로 알리고 ② 로그인 계정 정보(user_metadata)에 남겨 나중에 연 창·기기도 같은 설정으로 시작한다.
  // DB 표를 만들지 않는다(스키마 변경 없음). 더 늦게 바꾼 쪽(at)이 이긴다
  let remotePrefs = null;
  let prefsTimer = null;
  let prefsPulledAt = 0;
  const prefsAt = () => Number(lsGet(PREFS_AT_KEY) || 0);
  function sharedPrefs() {
    const o = {};
    for (const k of SHARED_PREFS) { const v = local.getPref(k); if (v !== undefined) o[k] = v; }
    return o;
  }
  function applyPrefs(p, at) {
    if (!p || typeof p !== 'object' || !(Number(at) > prefsAt())) return false;
    let changed = false;
    for (const k of SHARED_PREFS) {
      if (!(k in p) || JSON.stringify(local.getPref(k)) === JSON.stringify(p[k])) continue;
      local.setPref(k, p[k]);
      changed = true;
    }
    lsSet(PREFS_AT_KEY, String(Number(at)));
    if (changed) { try { remotePrefs?.(); } catch (e) { console.error('[focusTimer] 설정 받기 처리 오류', e); } }
    return changed;
  }
  function sharePrefs() {
    const at = Date.now();
    lsSet(PREFS_AT_KEY, String(at));
    clearTimeout(prefsTimer); // 소리 크기 막대는 끄는 동안 여러 번 바뀐다 — 손을 멈춘 뒤 한 번만 보낸다
    prefsTimer = setTimeout(() => {
      const prefs = sharedPrefs();
      if (chan && chanReady) { try { Promise.resolve(chan.send({ type: 'broadcast', event: 'prefs', payload: { prefs, at } })).catch(() => {}); } catch { /* 무시 */ } }
      try { Promise.resolve(supabase.auth?.updateUser?.({ data: { focus_prefs: { ...prefs, at } } })).catch(() => {}); } catch { /* 저장 실패여도 이 창은 그대로 */ }
    }, 250);
    prefsTimer?.unref?.();
  }
  async function pullPrefs({ force = false } = {}) {
    if (typeof supabase.auth?.getUser !== 'function') return false;
    if (!force && Date.now() - prefsPulledAt < 60000) return false;
    prefsPulledAt = Date.now();
    try {
      const { data } = await supabase.auth.getUser();
      const fp = data?.user?.user_metadata?.focus_prefs;
      return fp ? applyPrefs(fp, fp.at) : false;
    } catch { return false; }
  }

  // 알람이 울리는 동안만 1초마다 받는다(2026-12-11 소장님 「완료·정지를 눌러도 알람이 몇 초 더 울린다」).
  // 다른 창·기기(대시보드·폰)에서 답하면 이 창 소리가 15초 주기를 기다리지 않고 멈추게. 화면이 가려져 있어도 받는다 —
  // 소리는 가려진 창에서도 나기 때문이다. 울림 시간(한 번 ≈4초·반복 ≈32초)이 지나면 저절로 그친다
  let watchTimer = null;
  let watchUntil = 0;
  function watchRunning(ms, everyMs = 1000) {
    if (!runOk || !(ms > 0)) return;
    watchUntil = Math.max(watchUntil, Date.now() + ms);
    if (watchTimer) return;
    watchTimer = setInterval(() => {
      if (Date.now() >= watchUntil) { stopWatch(); return; }
      pullRunning().catch(() => {});
    }, everyMs);
    watchTimer?.unref?.();
  }
  function stopWatch() {
    if (watchTimer) clearInterval(watchTimer);
    watchTimer = null;
    watchUntil = 0;
  }

  return {
    /** 최근 한 달 기록을 불러 캐시를 채운다. 테이블이 없으면 기기 저장으로 돌아간다 */
    async ready() {
      const t = today?.() || new Date().toISOString().slice(0, 10);
      const from = new Date(`${t}T00:00:00Z`);
      from.setUTCDate(from.getUTCDate() - daysBack);
      // 진행 중 타이머는 집중 기록과 따로 — 한쪽 표가 없어도 다른 쪽은 동작한다
      const running = syncRunning().then(startAutoSync);
      pullPrefs({ force: true }).catch(() => {});
      try {
        await loadSessions(from.toISOString().slice(0, 10));
      } catch (e) {
        await running;
        if (!dbOk) return;
        throw e;
      }
      loadedOnce = true;
      flushPending().catch(() => {});
      await running;
      onLoad?.(); // 화면의 ⏱ 배지를 DB 값으로 다시 그리게
    },
    /** runId = 타이머 한 번의 id. 두 기기가 같은 타이머를 기록하려 하면 DB가 하나만 받는다 */
    addSpent(kind, id, date, minutes, runId) {
      if (!dbOk) return local.addSpent(kind, id, date, minutes);
      const key = keyOf(kind, id);
      const total = bump(date, key, minutes);
      const row = { user_id: userId, kind: kindToDb(kind), item_id: kindToDb(kind) === 'free' ? null : String(id), day: date, minutes, started_at: null };
      if (runId) row.run_id = String(runId);
      sending++; sendSeq++;
      send(row).then((r) => {
        sending--;
        if (r !== 'duplicate') return;
        // 이미 다른 기기가 쌓았다 — 그 줄은 이 캐시에 없을 수 있으니 빼지 말고 그날을 DB에서 다시 읽는다
        loadSessions(date).then((changed) => { if (changed) onLoad?.(); }).catch(() => {});
      }).catch(() => { sending--; writePending([...readPending(), row]); });
      return total;
    },
    getSpent(kind, id, date) {
      if (!dbOk) return local.getSpent(kind, id, date);
      return cache.get(date)?.get(keyOf(kind, id)) || 0;
    },
    getDayTotal(date) {
      if (!dbOk) return local.getDayTotal(date);
      let s = 0;
      for (const v of cache.get(date)?.values() || []) s += v;
      return s;
    },
    loadRunning: () => local.loadRunning(),
    saveRunning: (run) => { local.saveRunning(run); announce(run); if (synced) pushRunning(run); else held = true; },
    clearRunning: () => { local.clearRunning(); announce(null); if (synced) pushRunning(null); else held = true; },
    /** 위젯이 건다 — 다른 창·기기가 방금 답했다는 실시간 알림({ id, status, hushed }) */
    onRemoteHint(fn) { remoteHint = typeof fn === 'function' ? fn : null; },
    /** (테스트) 실시간 채널을 지금 연다 */
    openChannel,
    /** 위젯이 건다 — 다른 기기에서 바뀐 타이머가 이 기기 저장에 들어오면 부른다 */
    onRemoteRunning(fn) { remoteRunning = typeof fn === 'function' ? fn : null; },
    syncRunning,
    watchRunning,
    /** 이 창에서 답했다 — 더 받을 필요 없다 */
    unwatchRunning: stopWatch,
    dispose() { for (const f of unbind.splice(0)) f(); stopWatch(); remoteRunning = null; remoteHint = null; remotePrefs = null; },
    prune: (d) => local.prune?.(d),
    getPref: (name) => local.getPref(name),
    setPref: (name, value) => { local.setPref(name, value); if (SHARED_PREFS.includes(name)) sharePrefs(); },
    /** 위젯이 건다 — 다른 창·기기에서 소리 설정이 바뀌어 이 기기 설정에 들어왔을 때 */
    onRemotePrefs(fn) { remotePrefs = typeof fn === 'function' ? fn : null; },
    /** (테스트) 계정에 남은 설정을 지금 받는다 */
    pullPrefs,
    get keys() { return local.keys; }, // 여러 탭 동기화(storage 이벤트)용 저장 키
  };
}

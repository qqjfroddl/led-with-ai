// 집중 시간 DB 저장 어댑터(인생관리 2.0 2단계) — createLocalStore와 같은 동기 인터페이스.
// - 누적(addSpent)은 DB focus_sessions에 한 줄씩. 화면은 캐시로 즉시 답한다
// - 진행 중 타이머·소리 설정은 기기 저장 그대로(local에 위임)
// - 테이블이 없거나(마이그레이션 전) 저장이 실패하면 기기에 「보낼 것」으로 모아 두고 다음 ready()에 다시 보낸다
import { createLocalStore } from './timerStore.js';

const PENDING_KEY = 'led-focus-pending';
const DAYS_BACK = 31;

const kindToDb = (kind) => (kind === 'todo' || kind === 'routine' ? kind : 'free');
const kindFromDb = (kind) => (kind === 'free' ? 'focus' : kind);
const keyOf = (kind, id) => `${kind}:${id}`;

function readPending() { try { return JSON.parse(localStorage.getItem(PENDING_KEY) || '[]'); } catch { return []; } }
function writePending(list) { try { localStorage.setItem(PENDING_KEY, JSON.stringify(list.slice(-500))); } catch { /* 무시 */ } }

/**
 * @param {{ supabase, userId: string, isNotMigrated?: (e)=>boolean, local?: object, daysBack?: number, today?: () => string, onLoad?: () => void }} o
 */
export function createDbStore({ supabase, userId, isNotMigrated = () => false, local = createLocalStore(), daysBack = DAYS_BACK, today, onLoad } = {}) {
  const cache = new Map(); // date → Map(key → minutes)
  let dbOk = true;
  const bump = (date, key, min) => {
    if (!cache.has(date)) cache.set(date, new Map());
    const m = cache.get(date);
    m.set(key, (m.get(key) || 0) + min);
    return m.get(key);
  };

  async function send(row) {
    const { error } = await supabase.from('focus_sessions').insert(row);
    if (error) {
      if (isNotMigrated(error)) dbOk = false;
      throw error;
    }
  }

  async function flushPending() {
    const list = readPending();
    if (!list.length) return;
    const left = [];
    for (const row of list) { try { await send(row); } catch { left.push(row); } }
    writePending(left);
  }

  return {
    /** 최근 한 달 기록을 불러 캐시를 채운다. 테이블이 없으면 기기 저장으로 돌아간다 */
    async ready() {
      const t = today?.() || new Date().toISOString().slice(0, 10);
      const from = new Date(`${t}T00:00:00Z`);
      from.setUTCDate(from.getUTCDate() - daysBack);
      const { data, error } = await supabase.from('focus_sessions').select('kind, item_id, day, minutes')
        .eq('user_id', userId).gte('day', from.toISOString().slice(0, 10));
      if (error) { dbOk = !isNotMigrated(error) && dbOk; if (!dbOk) return; throw error; }
      cache.clear();
      for (const r of data || []) bump(r.day, keyOf(kindFromDb(r.kind), r.item_id || 'free'), r.minutes);
      // 아직 못 보낸 것도 화면 합계에 넣고, 다시 보내 본다
      for (const r of readPending()) bump(r.day, keyOf(kindFromDb(r.kind), r.item_id || 'free'), r.minutes);
      flushPending().catch(() => {});
      onLoad?.(); // 화면의 ⏱ 배지를 DB 값으로 다시 그리게
    },
    addSpent(kind, id, date, minutes) {
      if (!dbOk) return local.addSpent(kind, id, date, minutes);
      const total = bump(date, keyOf(kind, id), minutes);
      const row = { user_id: userId, kind: kindToDb(kind), item_id: kindToDb(kind) === 'free' ? null : String(id), day: date, minutes, started_at: null };
      send(row).catch(() => writePending([...readPending(), row]));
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
    saveRunning: (run) => local.saveRunning(run),
    clearRunning: () => local.clearRunning(),
    prune: (d) => local.prune?.(d),
    getPref: (name) => local.getPref(name),
    setPref: (name, value) => local.setPref(name, value),
    get keys() { return local.keys; }, // 여러 탭 동기화(storage 이벤트)용 저장 키
  };
}

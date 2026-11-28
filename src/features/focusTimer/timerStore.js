// 집중 타이머 저장 어댑터 (2026-11-29, 장준식)
// 1단계: 기기 저장(localStorage). 2단계에 DB로 바꿀 때는 같은 메서드를 가진 객체를 만들어 initFocusTimer({ store })로 넘긴다.
//
// 인터페이스 (위젯은 이것만 쓴다)
//   addSpent(kind, id, date, minutes) → 그 대상·그날 누적(분)
//   getSpent(kind, id, date)          → 분
//   getDayTotal(date)                 → 그날 합계(분)
//   loadRunning() / saveRunning(run) / clearRunning()
//   prune(today)                      → 90일 지난 누적 정리 (선택)
//   getPref(name) / setPref(name, v)  → 소리 끄기 같은 설정 (선택)
//   ready()                           → Promise (선택) — DB 어댑터는 여기서 캐시를 채우고, 나머지는 동기로 답한다
//
// 저장 키 (접두 led-focus-)
//   led-focus-spent   : { "2026-11-29": { "todo:42": 40, "routine:7": 15 } }
//   led-focus-running : 진행 중/끝 질문 대기 중 타이머 1개 (timerCore의 run 모양)
//   led-focus-prefs   : { "sound": true }
// 사생활 보호 모드·저장 공간 꽉 참에서는 읽기/쓰기가 던질 수 있다 → 전부 try/catch, 실패하면 메모리로만 동작.

import { addToDays, spentFrom, totalOf, pruneDays, targetKey, isValidRun } from './timerCore.js';

export const PREFIX = 'led-focus-';

export function createLocalStore({ storage, prefix = PREFIX } = {}) {
  const ls = storage !== undefined ? storage : safeLocalStorage();
  const K = { spent: `${prefix}spent`, running: `${prefix}running`, prefs: `${prefix}prefs` };
  const mem = {}; // 저장이 안 될 때의 대체 기억
  let degraded = !ls; // 쓰기가 한 번이라도 실패하면 이 탭에서는 메모리 값이 정본이다(저장소엔 옛 값이 남아 있을 수 있다)

  const read = (key) => {
    let raw = null;
    if (degraded && key in mem) raw = mem[key];
    else {
      try { raw = ls ? ls.getItem(key) : null; } catch { raw = null; degraded = true; }
    }
    if ((raw === null || raw === undefined) && degraded) raw = mem[key] ?? null; // 정상일 땐 저장소가 정본 — 다른 탭이 지운 값을 되살리지 않는다
    if (raw === null || raw === undefined) return null;
    try { return JSON.parse(raw); } catch { return null; }
  };
  const write = (key, value) => {
    const raw = JSON.stringify(value);
    mem[key] = raw;
    try { ls?.setItem(key, raw); } catch { degraded = true; /* 저장 실패 — 메모리 값으로 계속 */ }
  };
  const remove = (key) => {
    delete mem[key];
    try { ls?.removeItem(key); } catch { /* 무시 */ }
  };

  const days = () => {
    const d = read(K.spent);
    return d && typeof d === 'object' && !Array.isArray(d) ? d : {};
  };

  return {
    kind: 'local',
    keys: K,
    addSpent(kind, id, date, minutes) {
      const key = targetKey(kind, id);
      const next = addToDays(days(), date, key, minutes);
      write(K.spent, next);
      return spentFrom(next, date, key);
    },
    getSpent(kind, id, date) {
      return spentFrom(days(), date, targetKey(kind, id));
    },
    getDayTotal(date) {
      return totalOf(days(), date);
    },
    loadRunning() {
      const r = read(K.running);
      return isValidRun(r) ? r : null;
    },
    saveRunning(run) {
      write(K.running, run);
    },
    clearRunning() {
      remove(K.running);
    },
    prune(today) {
      const before = days();
      const after = pruneDays(before, today);
      if (Object.keys(after).length !== Object.keys(before).length) write(K.spent, after);
      return after;
    },
    getPref(name) {
      return (read(K.prefs) || {})[name];
    },
    setPref(name, value) {
      write(K.prefs, { ...(read(K.prefs) || {}), [name]: value });
    },
    async ready() {},
  };
}

function safeLocalStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null; // 일부 브라우저는 localStorage 접근 자체가 던진다
  }
}

// 루틴 세부 설정 — 순수 로직 (2026-11-29, 장준식)
// DOM·DB를 모른다. 패널(routineSettingsPanel.js)과 테스트(tests/routine-settings.test.js)가 함께 쓴다.
//   · 목표관리의 루틴 제목 배열 → 시간대별 줄 목록(주말 같은 제목은 한 줄로)
//   · 한 칸을 바꿨을 때의 새 설정(시각을 지우면 알림도 꺼진다 — DB 제약과 같은 규칙)
//   · 줄마다 「입력이 멈춘 뒤 묶어서 한 번, 동시에 하나만」 저장하는 저장기

export const SLOT_ORDER = ['morning', 'daytime', 'night'];
export const SLOT_LABELS = { morning: '모닝', daytime: '데이타임', night: '나이트' };
export const SAVE_DELAY_MS = 500;

/** 열쇠: routineSettingsRepo.settingKey 와 같은 모양(시간대 + NUL + 다듬은 제목) */
export const rowKey = (slot, title) => `${slot}\u0000${String(title ?? '').trim()}`;

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 'HH:MM' 또는 'HH:MM:SS' → 'HH:MM'. 형식이 아니면 null */
export function normalizeTime(v) {
  const m = String(v ?? '').trim().match(/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d(\.\d+)?)?$/);
  return m ? `${m[1]}:${m[2]}` : null;
}

const AREA_KEYS = ['work', 'job', 'self_dev', 'personal'];

/** DB 행(또는 없음) → 화면이 쓰는 설정. 영역 기본값은 「선택 안 함」(null) */
export function normalizeSetting(row) {
  const time = normalizeTime(row?.time_of_day);
  return {
    area: AREA_KEYS.includes(row?.area) ? row.area : null,
    time_of_day: time,
    remind: !!(row?.remind && time),
    reflection_link: !!row?.reflection_link,
  };
}

/**
 * 한 칸 바꾸기 → 새 설정(원본은 건드리지 않는다).
 * field: 'area' | 'time' | 'remind' | 'reflection'
 * 규칙: 시각이 없으면 알림은 켤 수 없고, 시각을 지우면 알림이 꺼진다.
 */
export function applyChange(setting, field, value) {
  const s = { ...normalizeSetting(setting) };
  if (field === 'area') s.area = AREA_KEYS.includes(value) ? value : null;
  else if (field === 'time') {
    s.time_of_day = normalizeTime(value);
    if (!s.time_of_day) s.remind = false;
  } else if (field === 'remind') s.remind = !!(value && s.time_of_day);
  else if (field === 'reflection') s.reflection_link = !!value;
  else throw new Error(`알 수 없는 칸: ${field}`);
  return s;
}

export const sameSetting = (a, b) => {
  const x = normalizeSetting(a); const y = normalizeSetting(b);
  return x.area === y.area && x.time_of_day === y.time_of_day && x.remind === y.remind && x.reflection_link === y.reflection_link;
};

const titlesOf = (v) => (Array.isArray(v) ? v : [])
  .map((t) => String(t ?? '').trim())
  .filter(Boolean);

/**
 * routines = { morning:[], daytime:[], night:[], weekend?: { morning:[], daytime:[], night:[] } }
 * → [{ slot, label, items: [{ key, slot, title, weekday, weekend }] }] (루틴이 있는 시간대만, 모닝→데이타임→나이트)
 * 주말 루틴은 시간대가 같으면 같은 설정을 쓰므로 같은 제목은 한 줄로 합친다. 평일 순서 먼저, 주말에만 있는 것은 뒤에.
 */
export function buildRows(routines) {
  const r = routines || {};
  const groups = [];
  for (const slot of SLOT_ORDER) {
    const items = new Map();
    for (const title of titlesOf(r[slot])) {
      const key = rowKey(slot, title);
      if (!items.has(key)) items.set(key, { key, slot, title, weekday: true, weekend: false });
    }
    for (const title of titlesOf(r.weekend?.[slot])) {
      const key = rowKey(slot, title);
      const cur = items.get(key);
      if (cur) cur.weekend = true;
      else items.set(key, { key, slot, title, weekday: false, weekend: true });
    }
    if (items.size) groups.push({ slot, label: SLOT_LABELS[slot], items: [...items.values()] });
  }
  return groups;
}

export const countRows = (groups) => groups.reduce((n, g) => n + g.items.length, 0);

/**
 * 줄 하나의 저장기. 바뀔 때마다 schedule(value) → delay 동안 조용하면 저장.
 * 저장 중에 또 바뀌면 끝난 뒤 마지막 값만 한 번 더 저장한다(동시 저장 없음, 순서 뒤집힘 없음).
 * 실패하면 값은 남겨 두고 'error' — retry()로 바로 다시.
 * 상태: 'idle' | 'waiting' | 'saving' | 'saved' | 'error'
 * 시계는 주입(setTimer/clearTimer) — 테스트가 가짜 시계를 넣는다.
 */
export function createRowSaver({ save, delay = SAVE_DELAY_MS, onStatus = () => {}, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let pending = null; // 아직 저장 안 된 최신 값(없으면 null)
  let hasPending = false;
  let timer = null;
  let inflight = null; // 진행 중인 저장 Promise
  let status = 'idle';
  let lastError = null;
  let closed = false;

  const setStatus = (s) => { status = s; onStatus(s, lastError); };

  async function run() {
    timer = null;
    if (inflight || !hasPending) return inflight;
    const value = pending;
    hasPending = false;
    lastError = null;
    setStatus('saving');
    inflight = (async () => {
      await null; // 저장 함수가 곧바로 throw 해도 아래 줄은 inflight 대입 뒤에 돈다
      let failed = null;
      try { await save(value); } catch (e) { failed = e || new Error('저장 실패'); }
      inflight = null; // 상태 알림보다 먼저 — 알림을 받은 쪽이 busy=false 를 본다
      if (failed) {
        lastError = failed;
        if (!hasPending) { pending = value; hasPending = true; }
        setStatus('error');
        return;
      }
      if (hasPending) { await run(); return; }
      setStatus('saved');
    })();
    return inflight;
  }

  return {
    schedule(value) {
      pending = value; hasPending = true;
      if (timer) clearTimer(timer);
      if (closed) return;
      if (status !== 'saving') setStatus('waiting');
      timer = setTimer(run, delay);
    },
    /** 실패 뒤 다시 — 저장 중이면 무시(중복 클릭 방지) */
    retry() {
      if (inflight || !hasPending) return inflight;
      if (timer) { clearTimer(timer); timer = null; }
      return run();
    },
    /** 기다리던 저장을 바로 보낸다(패널을 뗄 때 잃지 않게) */
    flush() {
      if (timer) { clearTimer(timer); timer = null; }
      if (!hasPending || status === 'error') return inflight;
      return run();
    },
    close() { closed = true; if (timer) { clearTimer(timer); timer = null; } },
    get status() { return status; },
    get error() { return lastError; },
    get busy() { return !!inflight; },
  };
}

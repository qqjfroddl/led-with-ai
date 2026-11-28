// 집중 타이머 순수 로직 (2026-11-29, 장준식)
// DOM·localStorage·Date.now()를 쓰지 않는다. 시각(now, epoch ms)과 날짜('YYYY-MM-DD')는 전부 인자로 받는다 —
// 그래야 테스트에서 시계를 고정할 수 있고, 2단계에 저장소를 DB로 바꿔도 이 파일은 그대로다.
//
// 핵심 결정
// 1) 진행 중 타이머는 「남은 초」가 아니라 「끝나는 시각(endAt)」으로 들고 있는다.
//    매 틱마다 endAt - now로 다시 계산하므로 탭이 백그라운드로 가서 setTimeout이 늦게 와도 시간이 밀리지 않고,
//    새로고침·화면 꺼짐 뒤에도 저장된 endAt만 있으면 이어 갈 수 있다.
// 2) 누적은 분 단위 정수다. 끝까지 하면 설정한 분 전체, 중간에 그만두면 「한 시간을 분 단위로 버림」.
//    60초 미만은 0분(쌓지 않음), 1분 59초는 1분. → creditedMinutes()와 테스트로 고정.
// 3) 누적 날짜는 타이머를 「시작한 날」이다. 23:50에 시작해 00:15에 끝나도 시작한 날에 쌓인다.

export const PRESETS = [3, 5, 7, 10, 15, 20, 25, 30, 50];
export const EXTEND_OPTIONS = [5, 10];
export const MIN_MINUTES = 1;
export const MAX_MINUTES = 180;
export const KEEP_DAYS = 90;
export const KINDS = ['todo', 'routine'];

const MINUTE = 60_000;

/** 직접 입력 값 → 1~180 정수분. 범위 밖·숫자 아님이면 null (자르지 않는다 — 200을 180으로 바꾸면 사용자가 모른다) */
export function clampMinutes(value) {
  const n = typeof value === 'string' ? Number(value.trim()) : Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return null;
  if (n < MIN_MINUTES || n > MAX_MINUTES) return null;
  return n;
}

/** 대상 정규화. 「그냥 집중」은 null */
export function normalizeTarget(t) {
  if (!t || typeof t !== 'object') return null;
  if (!KINDS.includes(t.kind)) return null;
  if (t.id === undefined || t.id === null || String(t.id) === '') return null;
  return { kind: t.kind, id: String(t.id), title: String(t.title ?? '') };
}

/** 누적 저장 키: 'todo:ID' */
export function targetKey(kind, id) {
  if (kind && typeof kind === 'object') return targetKey(kind.kind, kind.id);
  return `${kind}:${id}`;
}

export function sameTarget(a, b) {
  if (!a || !b) return !a && !b;
  return a.kind === b.kind && String(a.id) === String(b.id);
}

// ───────────────────────── 진행 상태 ─────────────────────────
// run = { v:1, id, status:'running'|'paused'|'done', target, totalMs, endAt, leftMs, date, minutes }
//   running: endAt 기준으로 남은 시간 계산
//   paused : leftMs에 남은 시간을 얼려 둔다 (endAt은 의미 없음)
//   done   : 끝났고 누적도 끝난 상태. 「다 끝났나요?」 질문을 기다린다. minutes = 쌓인 분

export function startRun({ target = null, minutes, now, date, id }) {
  const min = clampMinutes(minutes);
  if (min === null) throw new RangeError(`분은 ${MIN_MINUTES}~${MAX_MINUTES} 사이 정수여야 합니다: ${minutes}`);
  if (!Number.isFinite(now)) throw new TypeError('now(epoch ms)가 필요합니다');
  if (!isDate(date)) throw new TypeError(`date는 YYYY-MM-DD여야 합니다: ${date}`);
  const totalMs = min * MINUTE;
  return {
    v: 1,
    id: id || `ft-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    status: 'running',
    target: normalizeTarget(target),
    totalMs,
    endAt: now + totalMs,
    leftMs: totalMs,
    date,
    minutes: 0,
  };
}

/** 남은 ms. 기기 시계가 뒤로 가도 전체 시간을 넘지 않는다 */
export function remainingMs(run, now) {
  if (!run) return 0;
  if (run.status === 'done') return 0;
  if (run.status === 'paused') return clamp(run.leftMs, 0, run.totalMs);
  return clamp(run.endAt - now, 0, run.totalMs);
}

export function elapsedMs(run, now) {
  if (!run) return 0;
  return run.totalMs - remainingMs(run, now);
}

/** 진행 중이고 끝 시각을 지났나 (멈춤 상태는 끝나지 않는다) */
export function isDue(run, now) {
  return !!run && run.status === 'running' && run.endAt <= now;
}

export function pauseRun(run, now) {
  if (!run || run.status !== 'running') return run;
  return { ...run, status: 'paused', leftMs: remainingMs(run, now) };
}

export function resumeRun(run, now) {
  if (!run || run.status !== 'paused') return run;
  return { ...run, status: 'running', endAt: now + run.leftMs };
}

/** 중간에 그만둘 때 쌓을 분: 분 단위 버림. 59초 → 0, 60초 → 1, 119초 → 1 */
export function creditedMinutes(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.floor(ms / MINUTE);
}

/** 끝까지 했다 → done 상태 + 쌓을 분(설정한 분 전체) */
export function finishRun(run) {
  const minutes = Math.round(run.totalMs / MINUTE);
  return { ...run, status: 'done', leftMs: 0, minutes };
}

/** 중간 그만 → 쌓을 분. 상태는 호출부가 지운다 */
export function stopRun(run, now) {
  if (!run || run.status === 'done') return { minutes: 0, elapsedMs: 0 };
  const ms = elapsedMs(run, now);
  return { minutes: creditedMinutes(ms), elapsedMs: ms };
}

/** 끝난 뒤 「○분 더」: 같은 대상으로 새 타이머. 새 타이머는 새로 쌓인다 */
export function extendRun(done, minutes, now, date) {
  return startRun({ target: done?.target ?? null, minutes, now, date });
}

/**
 * 저장된 상태를 다시 열었을 때 판정.
 * @returns {{ run: object|null, due: boolean }} due=true면 닫혀 있는 동안 끝났다 → 호출부가 누적하고 끝 질문을 띄운다
 */
export function resolveOnLoad(saved, now) {
  if (!isValidRun(saved)) return { run: null, due: false };
  if (isDue(saved, now)) return { run: finishRun(saved), due: true };
  return { run: saved, due: false };
}

/** 저장소에서 꺼낸 값이 우리 형식인가 (깨진 JSON·옛 형식은 버린다) */
export function isValidRun(r) {
  return !!r && typeof r === 'object' && r.v === 1
    && ['running', 'paused', 'done'].includes(r.status)
    && Number.isFinite(r.totalMs) && r.totalMs > 0
    && (r.status !== 'running' || Number.isFinite(r.endAt))
    && (r.status !== 'paused' || Number.isFinite(r.leftMs))
    && isDate(r.date);
}

// ───────────────────────── 표시 ─────────────────────────

/** 남은 ms → 'MM:SS' (60분 이상은 'H:MM:SS'). 초는 올림 — 0.2초 남았을 때 00:00이 먼저 보이지 않게 */
export function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

/** 분 → '40분' / '1시간' / '1시간 5분' */
export function formatMinutes(min) {
  const m = Math.max(0, Math.round(Number(min) || 0));
  if (m < 60) return `${m}분`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}시간 ${m % 60}분` : `${h}시간`;
}

// ───────────────────────── 날짜별 누적 ─────────────────────────
// days = { 'YYYY-MM-DD': { 'todo:ID': 분, ... }, ... }  — 저장소에 그대로 들어가는 모양

export function addToDays(days, date, key, minutes) {
  const add = Math.max(0, Math.floor(Number(minutes) || 0));
  if (!add) return days || {};
  const next = { ...(days || {}) };
  const day = { ...(next[date] || {}) };
  day[key] = (Number(day[key]) || 0) + add;
  next[date] = day;
  return next;
}

export function spentFrom(days, date, key) {
  return Number(days?.[date]?.[key]) || 0;
}

export function totalOf(days, date) {
  const day = days?.[date];
  if (!day) return 0;
  return Object.values(day).reduce((a, v) => a + (Number(v) || 0), 0);
}

/** 90일 지난 날짜 정리. 오늘 기준 90일 전까지 남기고 91일 전부터 지운다. 형식이 틀린 키도 지운다 */
export function pruneDays(days, today, keep = KEEP_DAYS) {
  if (!days || typeof days !== 'object') return {};
  const base = dayNumber(today);
  if (base === null) return days;
  const out = {};
  for (const [date, v] of Object.entries(days)) {
    const n = dayNumber(date);
    if (n === null || !v || typeof v !== 'object') continue;
    if (base - n > keep) continue;
    out[date] = v;
  }
  return out;
}

/** 시간대 기준 오늘 'YYYY-MM-DD'. luxon 없이 Intl로 — node 테스트에서도 같은 결과 */
export function dateInZone(now, timeZone = 'Asia/Seoul') {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(now));
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function isDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && dayNumber(s) !== null;
}

function dayNumber(s) {
  if (typeof s !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(t);
  if (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null; // 2월 30일 같은 값 거름
  return Math.round(t / 86_400_000);
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, Number(n) || 0));
}

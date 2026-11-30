// 리뷰 달력(인생관리 2.0, 2026-11-30 소장님 확정) — 순수 로직. DB·DOM 없음(테스트 대상)
// 주간: 월요일부터 날짜별 「해낸 일」 목록 / 월간: 달력 칸에 작게. 오늘 이후는 「예정」(시각 있는 할일 = 일정)

export const DOW = ['일', '월', '화', '수', '목', '금', '토'];

/** 'YYYY-MM-DD' 더하기(UTC 기준 — 날짜 문자열만 다룬다) */
export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const dowOf = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();
export function rangeDays(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** 달력 칸: 그 달 1일이 있는 주의 일요일부터 6주(42칸) 대신 필요한 주만 */
export function monthGrid(monthStart) {
  const first = monthStart.slice(0, 7) + '-01';
  const last = addDays(addDays(first.slice(0, 8) + '28', 4).slice(0, 8) + '01', -1);
  const start = addDays(first, -dowOf(first));
  const end = addDays(last, 6 - dowOf(last));
  return { first, last, cells: rangeDays(start, end) };
}

const hhmm = (t) => (/^\d{2}:\d{2}/.test(String(t || '')) ? String(t).slice(0, 5) : '');
const byTime = (a, b) => (a.time || '99:99').localeCompare(b.time || '99:99');

/** 성찰 한 줄: 잘한 일 → 감사 → 아쉬움 순으로 첫 문장 */
export function reflectionLine(r) {
  const text = [r?.well_done, r?.grateful, r?.regret, r?.tomorrow_promise].map((x) => String(x || '').trim()).find(Boolean) || '';
  const first = text.split(/\n|(?<=[.!?。])\s/)[0].trim();
  return first.length > 60 ? `${first.slice(0, 58)}…` : first;
}

/**
 * 날짜별 묶음
 * @returns {Array<{date, dow, isToday, isFuture, done:[], planned:[], routineChecks, reflection, focusMin}>}
 *   done: 그날 할일 중 완료(시각 있으면 시각순 앞), planned: 오늘 이후·미완료(이월·포기 제외)
 */
export function buildDays({ from, to, today, todos = [], routineLogs = [], reflections = [], focus = [] }) {
  const map = new Map(rangeDays(from, to).map((d) => [d, {
    date: d, dow: dowOf(d), isToday: d === today, isFuture: d > today,
    done: [], planned: [], routineChecks: 0, reflection: '', focusMin: 0,
  }]));
  for (const t of todos) {
    const day = map.get(t.date);
    if (!day || t.deleted_at) continue;
    const item = { id: t.id, title: t.title, category: t.category, time: hhmm(t.due_time) };
    if (t.is_done) day.done.push(item);
    else if (!t.carried_over_at && !t.skipped_at && t.date >= today) day.planned.push(item);
  }
  for (const l of routineLogs) { const day = map.get(l.date); if (day && l.checked) day.routineChecks++; }
  for (const r of reflections) { const day = map.get(r.date); if (day) day.reflection = reflectionLine(r); }
  for (const f of focus) { const day = map.get(f.day); if (day) day.focusMin += Number(f.minutes) || 0; }
  for (const day of map.values()) { day.done.sort(byTime); day.planned.sort(byTime); }
  return [...map.values()];
}

/** 위쪽 숫자: 완료 개수·성찰 쓴 날·집중 시간 */
export function summarize(days) {
  return {
    done: days.reduce((n, d) => n + d.done.length, 0),
    reflectionDays: days.filter((d) => d.reflection).length,
    focusMin: days.reduce((n, d) => n + d.focusMin, 0),
    activeDays: days.filter((d) => d.done.length).length,
  };
}

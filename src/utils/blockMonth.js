// 블록별 이번 달 실적 — 순수 로직(DB·화면 없음, 테스트 대상). 2026-11-30 소장님 결정 A+C
//  A: 9블록 상세 화면에 걸린 루틴 실천일·프로젝트 끝낸 할일·반복업무 한 횟수
//  C: 월간 리뷰 「블록별 한 달」과 월간 성찰 AI가 같은 숫자를 읽는다
// 지도 칸에는 숫자를 넣지 않는다(지도는 나침반, 현황판 아님 — 2026-11-28 세중·도영·소장님)
import { matchesDayType } from './routineDayType.js';

export const SLOT_LABEL = { morning: '모닝', daytime: '데이', night: '나이트' };

/** 루틴 설정과 같은 열쇠: 시간대 + 제목(routineSettingsRepo.settingKey와 같은 모양) */
export const routineKey = (slot, title) => `${slot}\u0000${String(title ?? '').trim()}`;

const parseSchedule = (r) => {
  const s = r?.schedule;
  if (typeof s !== 'string') return s || null;
  try { return JSON.parse(s); } catch { return null; }
};
export const routineSlot = (r) => parseSchedule(r)?.category || 'morning';

/** 그 날짜에 해야 하는 루틴인가 — 통계 화면(monthlyStats 등)의 isRoutineDue와 같은 규칙 */
export function routineDueOn(routine, date) {
  const s = parseSchedule(routine);
  if (!s) return false;
  const from = s.active_from_date || routine.created_at?.slice(0, 10);
  if (!from || from > date) return false;
  const deleted = routine.deleted_at?.slice(0, 10);
  if (deleted && deleted <= date) return false;
  if (!matchesDayType(s, date)) return false;
  if (s.type === 'daily') return true;
  if (s.type === 'weekly') {
    const [y, m, d] = date.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return (s.days || []).includes(dow === 0 ? 7 : dow);
  }
  if (s.type === 'monthly') return s.month === `${date.slice(0, 7)}-01`;
  return false;
}

/** from~to(포함) 날짜 목록 */
export function daysBetween(from, to) {
  const out = [];
  const [y, m, d] = from.split('-').map(Number);
  for (let t = Date.UTC(y, m - 1, d); ; t += 86400000) {
    const s = new Date(t).toISOString().slice(0, 10);
    if (s > to) break;
    out.push(s);
  }
  return out;
}

/** 그 달 말일 */
export function monthEndOf(monthStart) {
  const [y, m] = monthStart.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** 이번 달 실적을 셀 마지막 날 — 지난달은 말일, 이번 달은 오늘, 다음 달은 셀 날 없음(null) */
export function countUntil(monthStart, today) {
  if (today < monthStart) return null;
  const end = monthEndOf(monthStart);
  return today < end ? today : end;
}

/**
 * 그 달에 하루라도 해야 했던 루틴(시간대+제목으로 한 번씩) — 블록에 걸 후보
 * @returns {{key, slot, title}[]} 모닝 → 데이 → 나이트, 제목 순
 */
export function monthRoutines(routines = [], monthStart) {
  const days = daysBetween(monthStart, monthEndOf(monthStart));
  const seen = new Map();
  for (const r of routines) {
    const title = String(r.title ?? '').trim();
    if (!title) continue;
    const slot = routineSlot(r);
    const key = routineKey(slot, title);
    if (seen.has(key)) continue;
    if (days.some((d) => routineDueOn(r, d))) seen.set(key, { key, slot, title });
  }
  const order = { morning: 0, daytime: 1, night: 2 };
  return [...seen.values()].sort((a, b) => (order[a.slot] - order[b.slot]) || a.title.localeCompare(b.title, 'ko'));
}

/**
 * 블록별 그 달 실적
 * @param {object} p
 * @param {object[]} p.blocks 사용 중 블록
 * @param {object[]} p.routines 루틴 행(같은 제목이 여러 행일 수 있음 — 달마다 다시 만들어짐)
 * @param {object[]} p.logs 체크한 routine_logs(routine_id, date)
 * @param {object[]} p.settings block_id가 있는 routine_settings(slot, title, block_id)
 * @param {object[]} p.projects 프로젝트(id, name, block_id)
 * @param {object[]} p.projectTasks project_tasks(project_id, is_done, done_at, deleted_at)
 * @param {object[]} p.recurring 반복업무(id, title, block_id)
 * @param {object[]} p.recurringTodos 반복업무로 생긴 할일(recurring_task_id, date, is_done, deleted_at)
 * @param {string} p.monthStart 'YYYY-MM-01'
 * @param {string} p.today 'YYYY-MM-DD'
 * @returns {Map<string, {routines, projects, recurring}>}
 */
export function blockMonthSummary({ blocks = [], routines = [], logs = [], settings = [], projects = [], projectTasks = [], recurring = [], recurringTodos = [], monthStart, today }) {
  const until = countUntil(monthStart, today);
  const days = until ? daysBetween(monthStart, until) : [];
  const monthEnd = monthEndOf(monthStart);
  const active = new Set(blocks.map((b) => b.id));
  const out = new Map(blocks.map((b) => [b.id, { routines: [], projects: [], recurring: [] }]));

  // 루틴: 같은 시간대+제목의 행을 묶어 센다
  const byKey = new Map();
  for (const r of routines) {
    const key = routineKey(routineSlot(r), r.title);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(r);
  }
  const keyOfRoutineId = new Map(routines.map((r) => [r.id, routineKey(routineSlot(r), r.title)]));
  for (const s of settings) {
    if (!s.block_id || !active.has(s.block_id)) continue;
    const key = routineKey(s.slot, s.title);
    const rows = byKey.get(key) || [];
    const due = days.filter((d) => rows.some((r) => routineDueOn(r, d))).length;
    const checkedDays = new Set(logs.filter((l) => l.date >= monthStart && l.date <= (until || '') && keyOfRoutineId.get(l.routine_id) === key).map((l) => l.date));
    out.get(s.block_id).routines.push({ key, slot: s.slot, title: String(s.title).trim(), checks: checkedDays.size, due, rate: due ? Math.round((checkedDays.size / due) * 100) : null });
  }

  for (const p of projects) {
    if (!p.block_id || !active.has(p.block_id)) continue;
    const tasks = projectTasks.filter((t) => t.project_id === p.id && !t.deleted_at);
    const doneThisMonth = tasks.filter((t) => t.is_done && t.done_at && t.done_at.slice(0, 10) >= monthStart && t.done_at.slice(0, 10) <= monthEnd).length;
    out.get(p.block_id).projects.push({ id: p.id, name: p.name, doneThisMonth, open: tasks.filter((t) => !t.is_done).length });
  }

  for (const t of recurring) {
    if (!t.block_id || !active.has(t.block_id)) continue;
    const mine = recurringTodos.filter((x) => x.recurring_task_id === t.id && !x.deleted_at && x.date >= monthStart && x.date <= (until || ''));
    out.get(t.block_id).recurring.push({ id: t.id, title: t.title, done: mine.filter((x) => x.is_done).length, total: mine.length });
  }
  return out;
}

/** 화면·AI 공통 한 줄 */
export function routineLine(r) {
  return r.due ? `${r.checks}/${r.due}일` : '이번 달 할 날 없음';
}

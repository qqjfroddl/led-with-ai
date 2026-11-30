// 폰 알림(인생관리 2.0 3단계) — 「지금 누구에게 무엇을 보낼지」 고르는 순수 규칙. DB·네트워크 없음(테스트 대상).
// 예약 실행(pg_cron, 1분마다)이 밀려도 놓치지 않게 「정한 시각부터 WINDOW분 안」이면 고르고,
// 같은 날 같은 알림은 push_log의 고유 키(user, kind, ref, day)로 한 번만 보낸다(발송 쪽 책임).
import { isRoutineDue, parseSchedule } from './led-rules.js';

export const WINDOW_MIN = 5;
const SLOT_LABEL = { morning: '모닝', daytime: '데이타임', night: '나이트' };

/** now(UTC Date)를 사용자 시간대의 날짜·분으로 */
export function clockIn(now, timeZone = 'Asia/Seoul') {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const g = (t) => parts.find((p) => p.type === t)?.value;
  const hour = Number(g('hour')) % 24;
  return { date: `${g('year')}-${g('month')}-${g('day')}`, minutes: hour * 60 + Number(g('minute')) };
}

/** 'HH:MM[:SS]' → 분. 형식이 아니면 null */
export function toMinutes(t) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
  if (!m) return null;
  const h = Number(m[1]); const mi = Number(m[2]);
  return h < 24 && mi < 60 ? h * 60 + mi : null;
}

/** 지금이 정한 시각부터 window분 안인가(자정 넘김 없음 — 23:58 알림은 그날 23:58~23:59만) */
export function isDueNow(nowMin, target, windowMin = WINDOW_MIN) {
  const t = toMinutes(target);
  if (t == null) return false;
  const d = nowMin - t;
  return d >= 0 && d < windowMin;
}

/**
 * @param {object} p
 * @param {Date} p.now
 * @param {Array} p.settings  routine_settings 중 remind=true 행 {user_id, slot, title, time_of_day}
 * @param {Array} p.prefs     notification_prefs 행 {user_id, morning_time, evening_time}
 * @param {(userId)=>string} p.tzOf
 * @param {(userId)=>Array} p.routinesOf   그 사용자의 routines 행(title, schedule, created_at, deleted_at, is_active)
 * @param {(userId, routineId, date)=>boolean} p.isChecked  그날 이미 체크했나
 * @param {(userId, date)=>boolean} p.hasReflection         그날 성찰을 이미 썼나
 * @returns {Array<{user_id, kind, ref, day, title, body, url}>}
 */
export function planReminders({ now, settings = [], prefs = [], tzOf = () => 'Asia/Seoul', routinesOf = () => [], isChecked = () => false, hasReflection = () => false }) {
  const out = [];
  for (const s of settings) {
    const { date, minutes } = clockIn(now, tzOf(s.user_id));
    if (!isDueNow(minutes, s.time_of_day)) continue;
    // 그 루틴이 오늘 해야 하는 날인가(주중·주말, 적용 기간) + 아직 안 했나
    const routine = routinesOf(s.user_id).find((r) => r.is_active !== false && String(r.title).trim() === s.title
      && parseSchedule(r)?.category === s.slot && isRoutineDue(r, date));
    if (!routine || isChecked(s.user_id, routine.id, date)) continue;
    out.push({
      user_id: s.user_id, kind: 'routine', ref: `${s.slot}:${s.title}`, day: date,
      title: s.title, body: `${SLOT_LABEL[s.slot] || ''} 루틴 시간이에요 · ${String(s.time_of_day).slice(0, 5)}`, url: '/#/today',
    });
  }
  for (const p of prefs) {
    const { date, minutes } = clockIn(now, tzOf(p.user_id));
    if (isDueNow(minutes, p.morning_time)) {
      out.push({ user_id: p.user_id, kind: 'morning', ref: 'plan', day: date, title: '오늘 할일을 정해 볼까요', body: '오늘 꼭 할 일 세 가지만 적어 보세요.', url: '/#/today' });
    }
    if (isDueNow(minutes, p.evening_time) && !hasReflection(p.user_id, date)) {
      out.push({ user_id: p.user_id, kind: 'evening', ref: 'reflect', day: date, title: '오늘 하루를 돌아볼 시간이에요', body: '감사한 일 하나만 적어도 충분합니다.', url: '/#/today' });
    }
  }
  return out;
}


/** 알림 문구에 쓸 「몇 분 전」 */
function beforeLabel(m) {
  if (!m) return '지금 시작할 시간이에요';
  if (m % 60 === 0) return `${m / 60}시간 뒤 시작해요`;
  return `${m}분 뒤 시작해요`;
}

/**
 * 할일 시각 알림(2026-11-30): 오늘 할일 중 「시각 - remind_before분」이 지금(5분 창)인 것.
 * 알림 시각이 자정 전으로 넘어가면(예 00:10에 30분 전) 보내지 않는다 — 날짜가 바뀌는 알림은 다루지 않는다.
 * @param {{now: Date, todos: Array<{id,user_id,title,date,due_time,remind_before,is_done}>, tzOf: (u)=>string}} p
 */
export function planTodoReminders({ now, todos = [], tzOf = () => 'Asia/Seoul' }) {
  const out = [];
  for (const t of todos) {
    if (t.is_done || t.remind_before == null) continue;
    const due = toMinutes(t.due_time);
    if (due == null) continue;
    const { date, minutes } = clockIn(now, tzOf(t.user_id));
    if (t.date !== date) continue;
    const target = due - Number(t.remind_before);
    if (target < 0) continue;
    const d = minutes - target;
    if (d < 0 || d >= WINDOW_MIN) continue;
    const hhmm = String(t.due_time).slice(0, 5);
    out.push({
      user_id: t.user_id, kind: 'todo', ref: `${t.id}@${hhmm}-${t.remind_before}`, day: date,
      title: `${hhmm} ${t.title}`, body: beforeLabel(Number(t.remind_before)), url: '/#/today',
    });
  }
  return out;
}

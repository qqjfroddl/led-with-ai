// 앱에서 새 달 루틴 이어가기 — 화면을 그리기 전 라우터가 부른다. 규칙은 utils/routineCarry.js
import { supabase } from '../config/supabase.js';
import { getToday } from '../utils/date.js';
import { carryRoutines } from '../utils/routineCarry.js';

const must = ({ data, error }) => { if (error) throw error; return data; };
const WAIT_MS = 4000; // 느리면 화면을 먼저 보여 주고 뒤에서 마저 한다
let done = null;      // { key, from } — 이 달은 확인 끝
let running = null;   // { key, work }

function clientStore(userId) {
  const plans = () => supabase.from('monthly_plans');
  const mine = (q, month) => q.eq('user_id', userId).eq('month_start', month).eq('source', 'manual');
  return {
    plan: async (month) => must(await mine(plans().select('daily_routines'), month).maybeSingle()),
    pastPlans: async (month) => must(await plans().select('month_start, daily_routines').eq('user_id', userId).eq('source', 'manual')
      .lt('month_start', month).not('daily_routines', 'is', null).order('month_start', { ascending: false }).limit(60)) || [],
    activeIds: async (month) => (must(await supabase.from('routines').select('id').eq('user_id', userId)
      .eq('schedule->>type', 'monthly').eq('schedule->>month', month).is('deleted_at', null)) || []).map((r) => r.id),
    insertRows: async (rows) => (must(await supabase.from('routines')
      .upsert(rows, { onConflict: 'id', ignoreDuplicates: true }).select('id')) || []).map((r) => r.id),
    async savePlan(month, before, daily) {
      if (!before) {
        return !!must(await plans().upsert({ user_id: userId, month_start: month, source: 'manual', status: 'draft', daily_routines: daily },
          { onConflict: 'user_id,month_start,source', ignoreDuplicates: true }).select('month_start'))?.length;
      }
      // 읽은 뒤로 바뀌지 않았을 때만 쓴다. 같은 줄의 월간 계획 글은 건드리지 않는다
      const q = mine(plans().update({ daily_routines: daily }), month);
      const old = before.daily_routines;
      return !!must(await (old == null ? q.is('daily_routines', null) : q.eq('daily_routines', JSON.stringify(old))).select('month_start'))?.length;
    },
    retire: async (ids) => { must(await supabase.from('routines').update({ is_active: false, deleted_at: new Date().toISOString() }).in('id', ids)); },
  };
}

/** 오늘이 속한 달의 루틴이 비었으면 이어 준다. 실패해도 화면은 그대로 연다(다음 화면에서 다시) */
export async function ensureMonthRoutines(profile, store = null) {
  const monthStart = `${getToday(profile.timezone || 'Asia/Seoul').slice(0, 7)}-01`;
  const key = `${profile.id}|${monthStart}`;
  if (done?.key === key) return;
  if (running?.key !== key) {
    const work = carryRoutines(store || clientStore(profile.id), { userId: profile.id, monthStart })
      .then((r) => { done = { key, monthStart, from: r.from }; })
      .catch((e) => console.warn('[routineCarry] 새 달 루틴 이어가기 실패', e))
      .finally(() => { running = null; });
    running = { key, work };
  }
  let timer;
  await Promise.race([running.work, new Promise((r) => { timer = setTimeout(r, WAIT_MS); })]);
  clearTimeout(timer);
}

const noteKey = (month) => `led-carry-note:${month}`;
/** 오늘 화면 안내 — 이어 온 달의 첫 7일만, 닫거나 고치면 사라진다 */
export function carryNote(date) {
  if (!done?.from || date.slice(0, 7) !== done.monthStart.slice(0, 7) || Number(date.slice(8, 10)) > 7) return null;
  try { if (localStorage.getItem(noteKey(done.monthStart))) return null; } catch { /* 저장소 막힘 — 보여 준다 */ }
  return `${Number(done.from.slice(5, 7))}월 루틴을 이어서 씁니다.`;
}
export function closeCarryNote() {
  try { if (done) localStorage.setItem(noteKey(done.monthStart), '1'); } catch { /* 무시 */ }
}
/** 이 달 루틴을 직접 고쳤다 */
export function forgetCarry() { if (done) done.from = null; }

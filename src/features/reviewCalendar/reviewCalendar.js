// 리뷰 달력 화면 — 주간: 날짜별 해낸 일 목록 / 월간: 달력 칸에 작게 + 날짜를 누르면 그날 전체 (2026-11-30)
// 데이터: todos(완료·예정·시각) · routine_logs(체크 수) · daily_reflections(한 줄) · focus_sessions(집중 분, 없으면 0)
import './reviewCalendar.css';
import { supabase } from '../../config/supabase.js';
import { DOW, addDays, monthGrid, buildDays, summarize } from './reviewDays.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CAT = { work: 'Work', job: 'Job', self_dev: 'Growth', personal: 'Personal' };
const mmdd = (iso) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`);

async function loadRange(userId, from, to) {
  const q = (p) => p.then((r) => (r.error ? [] : r.data || []), () => []);
  const [todos, routineLogs, reflections, focus] = await Promise.all([
    q(supabase.from('todos').select('id, title, category, date, is_done, due_time, deleted_at, carried_over_at, skipped_at')
      .eq('user_id', userId).gte('date', from).lte('date', to).is('deleted_at', null)),
    q(supabase.from('routine_logs').select('date, checked').eq('user_id', userId).gte('date', from).lte('date', to)),
    q(supabase.from('daily_reflections').select('date, grateful, well_done, regret, tomorrow_promise').eq('user_id', userId).gte('date', from).lte('date', to)),
    q(supabase.from('focus_sessions').select('day, minutes').eq('user_id', userId).gte('day', from).lte('day', to)), // 표가 없으면 []
  ]);
  return { todos, routineLogs, reflections, focus };
}

function itemHtml(it, planned) {
  return `<li class="rc-it${planned ? ' is-plan' : ''}${it.time ? ' has-time' : ''}">
    <span class="rc-ck" aria-hidden="true">${planned ? '' : '✓'}</span>
    ${it.time ? `<span class="rc-tm">${it.time}</span>` : `<span class="rc-cat" data-cat="${esc(it.category)}" title="${CAT[it.category] || ''}"></span>`}
    <span class="rc-t">${esc(it.title)}</span>
  </li>`;
}

function metaHtml(d) {
  const parts = [];
  if (d.routineChecks) parts.push(`<span>루틴 ${d.routineChecks}개</span>`);
  if (d.focusMin) parts.push(`<span>⏱ ${fmtMin(d.focusMin)}</span>`);
  if (d.reflection) parts.push(`<q class="rc-refl">${esc(d.reflection)}</q>`);
  return parts.length ? `<div class="rc-meta">${parts.join('')}</div>` : '';
}

function statsHtml(s) {
  return `<div class="rc-stats">
    <div><b>${s.done}개</b><small>해낸 일</small></div>
    <div><b>${s.activeDays}일</b><small>뭔가 해낸 날</small></div>
    <div><b>${s.reflectionDays}일</b><small>성찰 쓴 날</small></div>
    ${s.focusMin ? `<div><b>${fmtMin(s.focusMin)}</b><small>집중 타이머</small></div>` : ''}
  </div>`;
}

/** 주간: 월요일부터 날짜별 해낸 일 */
export async function mountWeekReview(el, { userId, weekStart, today }) {
  if (!el) return;
  el.innerHTML = '<div class="rc-card"><p class="rc-loading">불러오는 중…</p></div>';
  const to = addDays(weekStart, 6);
  const data = await loadRange(userId, weekStart, to);
  const days = buildDays({ from: weekStart, to, today, ...data });
  el.innerHTML = `<section class="rc-card" aria-label="이번 주 해낸 일">
    <h2 class="rc-title">날짜별 해낸 일</h2>
    ${statsHtml(summarize(days))}
    <ol class="rc-week">${days.map((d) => `
      <li class="rc-day${d.isToday ? ' is-today' : ''}${d.isFuture ? ' is-future' : ''}">
        <div class="rc-dname"><b>${DOW[d.dow]}</b><small>${mmdd(d.date)}</small>${d.isToday ? '<span class="rc-badge">오늘</span>' : ''}</div>
        <div class="rc-dbody">
          ${d.done.length || d.planned.length
            ? `<ul class="rc-items">${d.done.map((x) => itemHtml(x, false)).join('')}${d.planned.map((x) => itemHtml(x, true)).join('')}</ul>`
            : `<p class="rc-empty">${d.isFuture ? '예정 없음' : '기록 없음'}</p>`}
          ${metaHtml(d)}
        </div>
      </li>`).join('')}</ol>
  </section>`;
}

/** 월간: 달력 칸에 작게(최대 3개 + n), 날짜를 누르면 그날 전체 */
export async function mountMonthReview(el, { userId, monthStart, today }) {
  if (!el) return;
  el.innerHTML = '<div class="rc-card"><p class="rc-loading">불러오는 중…</p></div>';
  const g = monthGrid(monthStart);
  const data = await loadRange(userId, g.cells[0], g.cells.at(-1));
  const days = buildDays({ from: g.cells[0], to: g.cells.at(-1), today, ...data });
  const inMonth = days.filter((d) => d.date >= g.first && d.date <= g.last);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const pick = inMonth.find((d) => d.isToday) || inMonth.filter((d) => d.done.length).at(-1) || inMonth[0];
  const cell = (d) => {
    const out = d.date < g.first || d.date > g.last;
    const items = [...d.done.map((x) => ({ ...x, k: 'done' })), ...d.planned.map((x) => ({ ...x, k: 'plan' }))];
    const shown = items.slice(0, 3).map((x) => `<span class="rc-chip is-${x.k}${x.time ? ' has-time' : ''}">${x.time ? `${x.time} ` : ''}${esc(x.title)}</span>`).join('');
    return `<button type="button" class="rc-cell${out ? ' is-out' : ''}${d.isToday ? ' is-today' : ''}${d.isFuture ? ' is-future' : ''}" data-rc-day="${d.date}" aria-label="${mmdd(d.date)} 해낸 일 ${d.done.length}개${d.planned.length ? `, 예정 ${d.planned.length}개` : ''}">
      <span class="rc-n">${Number(d.date.slice(8))}${!out && d.done.length ? `<em>${d.done.length}</em>` : ''}</span>
      ${out ? '' : shown}${!out && items.length > 3 ? `<span class="rc-more">+${items.length - 3}</span>` : ''}
      ${!out && d.done.length ? `<span class="rc-dots" aria-hidden="true">${'•'.repeat(Math.min(d.done.length, 5))}</span>` : ''}
    </button>`;
  };
  el.innerHTML = `<section class="rc-card" aria-label="이번 달 달력">
    <h2 class="rc-title">이번 달 달력</h2>
    ${statsHtml(summarize(inMonth))}
    <div class="rc-legend"><span><i class="is-done"></i>해낸 일</span><span><i class="is-time"></i>시각 있는 일정</span><span><i class="is-plan"></i>예정</span><span>숫자 = 그날 해낸 개수</span></div>
    <div class="rc-mrow">
      <div class="rc-cal" role="grid">${DOW.map((w) => `<div class="rc-wd">${w}</div>`).join('')}${g.cells.map((d) => cell(byDate.get(d))).join('')}</div>
      <aside class="rc-panel" aria-live="polite"></aside>
    </div>
  </section>`;
  const panel = el.querySelector('.rc-panel');
  const show = (iso) => {
    const d = byDate.get(iso);
    el.querySelectorAll('.rc-cell').forEach((c) => c.classList.toggle('is-picked', c.dataset.rcDay === iso));
    panel.innerHTML = `<h3>${mmdd(iso)} (${DOW[d.dow]})</h3>
      ${d.done.length || d.planned.length ? `<ul class="rc-items">${d.done.map((x) => itemHtml(x, false)).join('')}${d.planned.map((x) => itemHtml(x, true)).join('')}</ul>` : `<p class="rc-empty">${d.isFuture ? '예정 없음' : '기록 없음'}</p>`}
      ${metaHtml(d)}`;
  };
  el.addEventListener('click', (e) => { const c = e.target.closest('[data-rc-day]'); if (c) show(c.dataset.rcDay); });
  if (pick) show(pick.date);
}

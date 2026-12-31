// 월간 리뷰 「관심 지도로 본 한 달」(C) — 9블록마다 이번 달 계획 + 걸어 둔 루틴·프로젝트·반복업무 실적 (2026-11-30 소장님 결정)
// 숫자 계산은 9블록 상세(A)와 같은 blockMonthSummary를 쓴다. 9블록이 없으면 9블록으로 가는 안내 한 줄만.
import './blockMonthReview.css';
import { DOMAINS, buildGrid, currentGoal, goalOneLine, planFor } from '../../utils/lifeBlocks.js';
import { blockMonthSummary, monthEndOf, SLOT_LABEL, routineLine } from '../../utils/blockMonth.js';
import * as repo from '../../services/lifeBlocksRepo.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 블록 한 칸 — 화면과 시험이 같이 쓴다 */
export function blockReviewHtml(b, { goal, plan, sum, counting }) {
  const chips = [
    ...sum.routines.map((r) => `<li><span class="bm-k">${SLOT_LABEL[r.slot] || '루틴'}</span>${esc(r.title)} <b>${counting ? routineLine(r) : ''}</b></li>`),
    ...sum.projects.map((p) => `<li><span class="bm-k">프로젝트</span>${esc(p.name)} <b>${counting ? `끝낸 할일 ${p.doneThisMonth}` : ''}</b></li>`),
    ...sum.recurring.map((t) => `<li><span class="bm-k">반복업무</span>${esc(t.title)} <b>${counting && t.total ? `${t.done}/${t.total}번` : ''}</b></li>`),
  ];
  return `<article class="bm-block" data-domain="${b.domain}">
    <h4>${esc(b.keyword)}</h4>
    ${goal ? `<p class="bm-goal"><em>올해</em> ${esc(goalOneLine(goal.goal))}</p>` : ''}
    <p class="bm-plan${plan?.plan_text ? '' : ' is-none'}">${plan?.plan_text ? esc(plan.plan_text) : '이번 달은 쉬어 간 블록'}</p>
    ${chips.length ? `<ul class="bm-acts">${chips.join('')}</ul>` : '<p class="bm-none">걸어 둔 루틴·프로젝트 없음</p>'}
  </article>`;
}

export async function mountBlockMonthReview(host, { userId, monthStart, today }) {
  if (!host) return;
  const year = Number(monthStart.slice(0, 4));
  let data;
  try { data = await repo.loadPlanData(userId, { year, monthStart }); } catch (e) {
    if (e.notMigrated) return; // 9블록 표가 없으면 이 칸은 아예 안 보인다
    throw e;
  }
  const blocks = data.blocks.filter((b) => b.status === 'active');
  if (!blocks.length) {
    host.innerHTML = `<section class="bm-card"><h3 class="bm-title">관심 지도로 본 한 달</h3>
      <p class="bm-sub">9블록을 채우면 블록마다 이번 달 계획과 실천을 여기서 돌아볼 수 있습니다. <a href="#/plan">계획 › 관심·목표 관리</a></p></section>`;
    return;
  }
  const act = await repo.loadMonthActivity(userId, { monthStart, monthEnd: monthEndOf(monthStart) });
  const summary = blockMonthSummary({ ...act, blocks, projects: data.projects, recurring: data.recurring, monthStart, today });
  const counting = today >= monthStart;
  const grid = buildGrid(blocks);
  const cols = DOMAINS.map((d) => {
    const items = grid[d.key].filter(Boolean);
    if (!items.length) return '';
    return `<div class="bm-col" data-domain="${d.key}"><h3 class="bm-dom">${d.label}</h3>
      ${items.map((b) => blockReviewHtml(b, { goal: currentGoal(data.goals, b.id, year), plan: planFor(data.plans, b.id, monthStart), sum: summary.get(b.id), counting })).join('')}</div>`;
  }).join('');
  host.innerHTML = `<section class="bm-card">
    <h3 class="bm-title">관심 지도로 본 한 달</h3>
    <p class="bm-sub">9블록마다 이번 달 실천계획과, 블록에 걸어 둔 루틴·프로젝트·반복업무의 실적입니다. 걸기는 <a href="#/plan">관심·목표 관리</a>에서 합니다.</p>
    <div class="bm-cols">${cols}</div>
  </section>`;
}

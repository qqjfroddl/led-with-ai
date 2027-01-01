// 계획 › 관심·목표 관리 — 내 관심 지도(9블록) · 올해 목표 · 이번 달 실천계획 · 프로젝트 · 반복업무 (인생관리 2.0)
// 시안: AI-Team/_preview/인생관리_계획화면_9블록_시안_v0.2_20261128_준식.html
// 원칙(세중·도영·소장님 2026-11-28):
//  - 지도 칸에는 키워드·의미 한 줄만, 올해 목표는 바로 아래 같은 자리의 「올해 목표」 카드에(2026-12-31 소장님). 숫자·달성률·걸린 일 꼬리표 없음(지도는 나침반, 현황판 아님)
//  - 블록은 지우지 않고 「내려놓기」, 목표는 이룸·바꿈으로 닫아 이력을 남긴다
//  - 모든 일이 블록에 속할 필요는 없다 — 프로젝트·반복업무는 걸고 싶을 때만
import '../styles/plan.css';
import { toast } from '../utils/toast.js';
import { confirmDialog } from '../utils/confirm.js';
import { getCurrentProfile } from '../utils/auth.js';
import { getToday } from '../utils/date.js';
import { ensureMonthRoutines } from '../services/routineCarry.js';
import { supabase } from '../config/supabase.js';
import {
  rollDay, DOMAINS, PROMPTS, LIMITS, buildGrid, orderedBlocks, hasAnyBlock, currentGoal, goalHistory, goalLines, goalOneLine, planFor,
  monthStartOf, shiftMonth, cleanKeyword, cleanMeaning, cleanGoal, cleanPlan, splitByBlock,
  isRecurringActive, describeRepeat, formatMonthDay, keywordExamples, neighborPosition, planExamples,
} from '../utils/lifeBlocks.js';
import * as repo from '../services/lifeBlocksRepo.js';
import { suggest } from '../features/blockAi/blockAi.js';
import { newExample, restoreFlow, introHtml, flowHtml, resumeHtml, afterFlowRender, submitFlow, onFlowClick, onFlowInput, onFlowKey, COPY_LABEL, goalsFull, copyList } from '../features/blockFlow/blockFlow.js';
import { applyPick } from '../features/blockFlow/flowModel.js';
import { blockMonthSummary, monthRoutines, monthEndOf, SLOT_LABEL, routineKey, routineLine } from '../utils/blockMonth.js';
import { readsByBlock, readSummary, summaryLine, canCountRead } from '../utils/planReads.js';
import { REVIEW_FIELDS, REVIEW_OPEN_DAY, parseReview, cleanReview, isReviewed, reviewRows, reviewProgress, carryLines, appendPlanLine, reviewView } from '../utils/monthReview.js';

const INTRO_KEY = 'led-v2-intro-seen';
const REVIEW_SKIP_KEY = (ms) => `led-v2-review-skip-${ms}`; // 「지난달 돌아보기」 권유를 건너뛴 달
const DOMAIN_LABEL = Object.fromEntries(DOMAINS.map((d) => [d.key, d.label]));
const CATEGORY_LABEL = { work: 'Work', job: 'Job', self_dev: 'Growth', personal: 'Personal' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const monthLabel = (ms) => `${Number(ms.slice(0, 4))}년 ${Number(ms.slice(5, 7))}월`;

// 화면 상태 — 한 페이지 한 벌. 렌더 함수들은 이것만 읽는다
let S = null;
let keyBound = false; // Esc 처리는 문서에 한 번만 건다(페이지를 다시 그려도 중복 등록 안 함)

export async function renderPlan() {
  const profile = await getCurrentProfile();
  if (!profile) return '<div class="error">로그인이 필요합니다.</div>';
  const today = getToday();
  S = {
    profile, today,
    year: Number(today.slice(0, 4)),
    month: monthStartOf(today),
    data: null, taskCounts: new Map(), legacyGoals: null,
    selected: null,          // 선택한 블록 id 또는 빈 칸 {domain, position}
    editing: null,           // 'block' = 상세 창에서 블록 이름·의미 고치는 중
    goalEdit: null,          // 「올해 목표」 칸에서 바로 고치는 중 {id, mode: 'edit' | 'done' | 'dropped'}
    planEdit: null,          // 아래 「이번 달 실천계획」에서 바로 고치는 블록 id
    activity: null,          // 블록별 그 달 실적(blockMonthSummary) · 루틴 후보 · 루틴 연결
    reads: null,             // 이번 달 실천계획 블록별 되새김 줄 [{block_id, read_at}] (null = 표 없음·못 읽음)
    prevPlans: [],           // 보고 있는 달의 지난달 계획·돌아보기 행(「이어갈 것」 붙이기·지난달 돌아보기)
    review: { mode: 'none' }, // 돌아보기 카드 상태(reviewView) + plans·reads·activity
    reviewEdit: null,        // 돌아보기를 쓰고 있는 블록 id
    reviewForce: false,      // 접힌 달에 「미리 쓰기」를 눌렀다
    unlinkedOpen: false,     // 「블록에 안 걸린 것」 — 들어올 때마다 접힘, 이 화면 안에서는 펼친 상태 유지(2026-12-01 소장님)
    flow: null,              // 한 걸음씩 쓰기·한 번에 고치기 중(features/blockFlow)
    example: newExample(),   // 완성된 예시 보기
    carryLines: (id, text) => carryFor({ id }, text),
    busy: false, notMigrated: false, loadError: null,
  };
  restoreFlow(S);

  const html = `
    <div class="plan-page" id="plan-root">
      <header class="plan-head">
        <div>
          <h1 class="plan-title">관심·목표 관리</h1>
          <p class="plan-lead">내 관심 지도(9블록)에서 올해 목표, 이번 달 실천계획, 월간 성찰까지 한 화면에서 잇습니다.</p>
        </div>
        <div class="plan-year" role="group" aria-label="연도 선택">
          <button type="button" class="plan-icon-btn" data-act="year" data-delta="-1" aria-label="이전 해">‹</button>
          <b id="plan-year-label">${S.year}년</b>
          <button type="button" class="plan-icon-btn" data-act="year" data-delta="1" aria-label="다음 해">›</button>
        </div>
      </header>
      <div id="plan-intro"></div>
      <div id="plan-body"><div class="plan-loading" role="status">불러오는 중…</div></div>
    </div>`;

  return {
    html,
    onMount: async () => {
      const root = document.getElementById('plan-root');
      root.addEventListener('click', onClick);
      root.addEventListener('change', onChange);
      root.addEventListener('input', (e) => onFlowInput(e, S));
      root.addEventListener('keydown', onFlowKey);
      root.addEventListener('submit', onSubmit);
      root.addEventListener('toggle', (e) => { if (e.target.classList?.contains('plan-unlinked')) S.unlinkedOpen = e.target.open; }, true); // toggle은 버블링하지 않아 잡기(capture)로
      if (!keyBound) {
        document.addEventListener('keydown', onKey); keyBound = true;
        document.addEventListener('visibilitychange', checkDay); setInterval(checkDay, 60000);
      }
      renderIntro();
      await reload();
    },
  };
}

/** 켜 둔 채 해·달이 바뀌면 새 해·달로. 무언가 적고 있으면 기다린다(쓰던 글을 지우지 않는다) */
async function checkDay() {
  const root = document.getElementById('plan-root');
  if (!root || document.visibilityState === 'hidden' || S.busy) return;
  const now = getToday();
  if (now === S.today || !S.data || S.flow || root.querySelector('form, textarea') || document.querySelector('dialog[open]')) return;
  Object.assign(S, rollDay(S, now));
  await ensureMonthRoutines(S.profile);
  await reload();
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 데이터
async function reload({ keepSelection = true } = {}) {
  const prevSel = S.selected;
  try {
    S.data = await repo.loadPlanData(S.profile.id, { year: S.year, monthStart: S.month });
    S.notMigrated = false;
    S.loadError = null;
    const projectIds = S.data.projects.map((p) => p.id);
    S.taskCounts = await repo.loadOpenTaskCounts(S.profile.id, projectIds).catch(() => new Map());
    S.activity = await loadActivity().catch((e) => { console.warn('[plan] 실적', e); return null; });
    S.reads = await repo.loadPlanReads(S.profile.id, S.month).catch((e) => { console.warn('[plan] 되새김', e); return null; });
    S.prevPlans = await repo.loadMonthPlans(S.profile.id, shiftMonth(S.month, -1)).catch((e) => { console.warn('[plan] 지난달 계획', e); return []; });
    S.review = await loadReview().catch((e) => { console.warn('[plan] 돌아보기', e); return { mode: 'none' }; });
    S.legacyGoals = await loadLegacyGoals().catch(() => null);
    S.legacyPlan = await loadLegacyPlan().catch(() => null);
  } catch (e) {
    console.error('[plan] load', e);
    S.notMigrated = !!e.notMigrated;
    S.loadError = e;
    S.data = null;
  }
  if (!keepSelection) S.selected = null;
  else if (prevSel && typeof prevSel === 'string' && !S.data?.blocks.some((b) => b.id === prevSel)) S.selected = null;
  renderBody();
}

/** 블록별 그 달 실적(A) — 걸린 루틴 실천일, 프로젝트 끝낸 할일, 반복업무 한 횟수 */
async function loadActivity(month = S.month) {
  const raw = await repo.loadMonthActivity(S.profile.id, { monthStart: month, monthEnd: monthEndOf(month) });
  const blocks = S.data.blocks.filter((b) => b.status === 'active');
  const summary = blockMonthSummary({ ...raw, blocks, projects: S.data.projects, recurring: S.data.recurring, monthStart: month, today: S.today });
  const linkOf = new Map(raw.settings.filter((x) => blocks.some((b) => b.id === x.block_id)).map((x) => [routineKey(x.slot, x.title), x.block_id]));
  return { summary, routines: monthRoutines(raw.routines, month), linkOf };
}

/** 돌아보기 카드 — 어느 달을 어떻게 보일지 정하고, 지난달이면 그 달 되새김·실적을 따로 읽는다 */
async function loadReview() {
  const blocks = activeBlocks();
  const prevMonth = shiftMonth(S.month, -1);
  const prev = reviewProgress(reviewRows(blocks, S.prevPlans, prevMonth));
  let skipped = false;
  try { skipped = localStorage.getItem(REVIEW_SKIP_KEY(prevMonth)) === '1'; } catch { /* 저장소 막힘 — 권유를 보인다 */ }
  const view = reviewView({ today: S.today, viewMonth: S.month, prevPending: prev.done < prev.total, prevSkipped: skipped });
  if (view.mode === 'none') return view;
  if (view.month === S.month) return { ...view, plans: S.data.plans, reads: S.reads, activity: S.activity };
  const [reads, activity] = await Promise.all([
    repo.loadPlanReads(S.profile.id, view.month).catch(() => null),
    loadActivity(view.month).catch(() => null),
  ]);
  return { ...view, plans: S.prevPlans, reads, activity };
}

const activeBlocks = () => (S.data?.blocks || []).filter((b) => b.status === 'active')
  .sort((a, b) => DOMAINS.findIndex((d) => d.key === a.domain) - DOMAINS.findIndex((d) => d.key === b.domain) || a.position - b.position);

/** 예전 월간 실천계획 글(9블록 이전 방식) — 읽기 전용으로 맨 아래 「예전 기록」에 */
async function loadLegacyPlan() {
  const { data } = await supabase.from('monthly_plans').select('plan_content')
    .eq('user_id', S.profile.id).eq('month_start', S.month).eq('source', 'manual').maybeSingle();
  const text = String(data?.plan_content || '').trim();
  return text || null;
}

/** 「예전 기록」: 9블록 이전에 쓰던 연간 목표·월간 계획 — 지우지 않고 읽기 전용(2026-11-30 소장님 결정) */
function legacyHtml() {
  const g = S.legacyGoals; const p = S.legacyPlan;
  if (!g && !p) return '';
  const goals = g ? [['self_dev', '자기계발'], ['relationship', '가족/관계'], ['work_finance', '업무/재정']]
    .filter(([k]) => g[k]).map(([k, l]) => `<div class="plan-oldmemo-row"><span>${l}</span><p>${esc(g[k])}</p></div>`).join('') : '';
  return `<details class="plan-card plan-legacy">
      <summary><b>예전 기록</b> <small>9블록 이전에 쓰던 연간 목표·월간 계획 (읽기 전용)</small></summary>
      ${goals ? `<h3>${S.year} 연간 목표</h3>${goals}` : ''}
      ${p ? `<h3>${monthLabel(S.month)} 월간 실천계획</h3><p class="plan-legacy-text">${esc(p)}</p>` : ''}
      <small>필요한 내용은 블록의 올해 목표·이번 달 실천계획으로 옮겨 적으세요. 이 기록은 지워지지 않습니다.</small>
    </details>`;
}

async function loadLegacyGoals() {
  const { data } = await supabase.from('yearly_goals').select('self_dev, relationship, work_finance')
    .eq('user_id', S.profile.id).eq('year', S.year).maybeSingle();
  return data && (data.self_dev || data.relationship || data.work_finance) ? data : null;
}

/** 저장 작업 공통 — 중복 클릭 막기, 실패 안내, 성공 후 다시 불러오기 */
function setBusy(on) {
  S.busy = on;
  document.getElementById('plan-root')?.classList.toggle('is-busy', on);
}
const flowCtx = () => ({ S, render: renderBody, reload, busy: setBusy, errorMessage: saveErrorMessage });

async function run(action, okMsg) {
  if (S.busy) return;
  setBusy(true);
  try {
    await action();
    S.editing = null;
    if (okMsg) toast(okMsg, 'success');
    await reload();
  } catch (e) {
    console.error('[plan] save', e);
    toast(saveErrorMessage(e), 'error');
  } finally {
    setBusy(false);
  }
}

function saveErrorMessage(e) {
  const msg = String(e?.cause?.message || e?.message || '');
  if (/duplicate|unique/i.test(msg)) return '이미 그 자리에 블록이 있거나, 진행 중인 목표가 있습니다. 화면을 새로 불러왔어요.';
  if (/move_life_block|PGRST202/i.test(msg)) return '자리 옮기기는 아직 준비 중입니다. 잠시 뒤 다시 시도해 주세요.';
  if (/row-level security|permission/i.test(msg)) return '저장 권한이 없습니다. 승인 기간을 확인해 주세요.';
  return '저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 그리기
function closeIntro() {
  try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* 무시 */ }
  renderIntro();
}

function renderIntro() {
  const host = document.getElementById('plan-intro');
  if (!host) return;
  let seen = false;
  try { seen = localStorage.getItem(INTRO_KEY) === '1'; } catch { /* 저장소 막힘 — 그냥 보여 준다 */ }
  host.innerHTML = seen ? '' : `
    <section class="plan-intro" aria-label="인생관리 2.0 소개">
      <div>
        <div class="plan-intro-kicker">인생관리 2.0</div>
        <p class="plan-intro-text"><b>내 관심 지도</b>가 생겼습니다. 오래 붙들고 갈 관심 아홉 개를 적고, 거기서 올해 목표와 이번 달 계획을 이어 갑니다. 지금까지 쓴 연간 목표·월간 계획은 이 화면 맨 아래 「예전 기록」에 그대로 있습니다. 루틴은 계획 › 루틴 관리에서 정합니다.</p>
      </div>
      <button type="button" class="plan-btn plan-btn-ghost" data-act="intro-close">알겠어요</button>
    </section>`;
}

function renderBody() {
  const body = document.getElementById('plan-body');
  if (!body) return;
  document.getElementById('plan-year-label').textContent = `${S.year}년`;

  if (S.notMigrated) {
    body.innerHTML = `<section class="plan-card plan-empty-state">
      <h2>내 관심 지도를 준비하고 있습니다</h2>
      <p>인생관리 2.0 공개와 함께 열립니다. 지금까지 쓴 루틴은 <a href="#/goals">루틴 관리</a>에서 그대로 보실 수 있어요.</p>
    </section>`;
    return;
  }
  if (S.loadError || !S.data) {
    body.innerHTML = `<section class="plan-card plan-empty-state">
      <h2>불러오지 못했습니다</h2>
      <p>인터넷 연결을 확인하고 다시 시도해 주세요.</p>
      <button type="button" class="plan-btn" data-act="retry">다시 불러오기</button>
    </section>`;
    return;
  }
  // 다른 칸을 눌러 다시 그려도 쓰던 글은 남긴다(같은 칸·같은 상태의 입력칸이 다시 나올 때만)
  const formKey = (f) => [f.dataset.form, f.dataset.block, f.dataset.mode, S.year, S.month].join('|');
  const editors = () => [...body.querySelectorAll('form[data-form="goal"], form[data-form="plan"]')];
  const drafts = new Map(editors().map((f) => [formKey(f), f.querySelector('textarea').value]));
  const first = !S.flow && !hasAnyBlock(S.data.blocks);
  const root = document.getElementById('plan-root');
  root?.classList.toggle('is-flow', !!S.flow);
  root?.classList.toggle('is-first', first);
  body.innerHTML = S.flow ? flowHtml(S) : first ? introHtml(S) : filledHtml();
  afterFlowRender(S);
  for (const f of editors()) if (drafts.has(formKey(f))) f.querySelector('textarea').value = drafts.get(formKey(f));
  if (window.lucide?.createIcons) window.lucide.createIcons();
}

function chainHtml() {
  return `<div class="plan-chain" aria-label="흐름">
    <span><b>9블록</b> 나침반 키워드</span><i aria-hidden="true">→</i>
    <span><b>올해 목표</b> 블록마다</span><i aria-hidden="true">→</i>
    <span><b>이번 달 실천계획</b></span><i aria-hidden="true">→</i>
    <span><b>오늘 할일</b></span><i aria-hidden="true">→</i>
    <span><b>월간 성찰</b> 성취·아쉬움</span>
  </div>`;
}

/** 예시 키워드 칩 — 누르면 키워드 칸에 들어간다. 처음 채우기 어려운 사람용(2026-11-30 소장님 피드백) */
function kwExamplesHtml(domain, blocks = []) {
  const list = keywordExamples(domain, blocks);
  if (!list.length) return '';
  return `<div class="plan-kw-ex" data-domain="${domain}"><span class="plan-kw-ex-l">예시</span>${list.map((k) =>
    `<button type="button" class="plan-kw-chip" data-act="kw-pick" data-domain="${domain}" data-text="${esc(k)}">${esc(k)}</button>`).join('')}</div>`;
}

/** 월 실천계획 예시 — 누르면 한 줄씩 더한다. 「언제·얼마나」가 들어간 행동 문장 */
function planExamplesHtml(b, written) {
  const list = planExamples(b.domain, b.keyword, written);
  if (!list.length) return '';
  return `<div class="plan-kw-ex plan-plan-ex"><span class="plan-kw-ex-l">예시 · 누르면 한 줄 더해요</span>${list.map((l) =>
    `<button type="button" class="plan-kw-chip" data-act="plan-ex" data-text="${esc(l)}">${esc(l)}</button>`).join('')}</div>`;
}

function firstPlaceholder(domain, p) {
  const ex = { self_dev: ['예: 건강', '예: 독서', '예: 글쓰기'], relationship: ['예: 가족', '예: 아이', '예: 친구'], work_finance: ['예: 지금 하는 일', '예: 배우고 싶은 일', '예: 돈 관리'] };
  return ex[domain][p - 1];
}

function filledHtml() {
  const { blocks } = S.data;
  const grid = buildGrid(blocks);
  const rows = DOMAINS.map((d) => `
    <div class="plan-rowh" data-domain="${d.key}"><span>${d.label}</span><small>${d.sub}</small></div>
    ${grid[d.key].map((b, i) => (b ? blockCellHtml(b) : emptyCellHtml(d.key, i + 1))).join('')}`).join('');

  return `
    ${chainHtml()}
    ${resumeHtml(S, monthStartOf(S.today))}
    <div class="plan-grid2 ${S.selected ? 'has-detail' : ''}">
      <section class="plan-card" id="plan-map-card">
        <div class="plan-card-headrow"><h2 class="plan-card-title">내 관심 지도</h2>
          <div class="bf-heads">${bulkBtn(0, '키워드 고치기')}${bulkBtn(1, '의미 고치기')}</div></div>
        <p class="plan-card-sub">블록은 해가 바뀌어도 그대로 갑니다. 목표는 해마다 다시 정합니다. 칸을 누르면 자세히 봅니다.</p>
        <div class="plan-map" role="list">${rows}</div>
      </section>
      <aside class="plan-card plan-detail ${S.selected ? 'is-open' : ''}" id="plan-detail" aria-live="polite"${selectedDomainAttr()}>${detailHtml()}</aside>
    </div>
    ${yearGoalsHtml()}
    ${monthHtml()}
    ${reviewHtml()}
    ${legacyHtml()}
    ${unlinkedHtml()}`;
}

/** 9칸을 한 화면에서 고치기 — step: 0 키워드 · 1 의미 · 2 올해 목표 · 3 이번 달 */
const bulkBtn = (step, label) => `<button type="button" class="plan-btn plan-btn-ghost" data-act="fl-edit" data-v="${step}">${label}</button>`;

/** 비어 있는 칸에 작년 목표·지난달 계획을 한 번에 — 복사할 것이 있을 때만 보인다(2027-01-01 소장님) */
const copyBtn = (kind) => (kind === 'goal' && goalsFull(S) ? `<span class="bf-allset">${S.year}년 목표가 모두 적혀 있습니다</span>` : copyList(S, kind).length ? `<button type="button" class="plan-btn plan-btn-ghost" data-act="copy-last" data-kind="${kind}">${COPY_LABEL[kind]}</button>` : '');

function selectedDomainAttr() {
  if (!S.selected) return '';
  const domain = typeof S.selected === 'object' ? S.selected.domain : S.data.blocks.find((b) => b.id === S.selected)?.domain;
  return domain ? ` data-domain="${domain}"` : '';
}

function blockCellHtml(b) {
  const sel = S.selected === b.id ? ' is-sel' : '';
  return `<button type="button" role="listitem" class="plan-cell${sel}" data-domain="${b.domain}" data-act="select" data-id="${b.id}">
    <span class="plan-cell-kw">${esc(b.keyword)}</span>
    ${b.meaning ? `<span class="plan-cell-mn">${esc(b.meaning)}</span>` : ''}
  </button>`;
}

function emptyCellHtml(domain, position) {
  const sel = S.selected && typeof S.selected === 'object' && S.selected.domain === domain && S.selected.position === position ? ' is-sel' : '';
  return `<button type="button" role="listitem" class="plan-cell plan-cell-empty${sel}" data-domain="${domain}" data-act="select-empty" data-pos="${position}" aria-label="${DOMAIN_LABEL[domain]} 빈 칸 채우기">
    <span>+ 칸 채우기</span>
  </button>`;
}

function detailHtml() {
  if (!S.selected) return `<p class="plan-detail-hint">칸을 누르면 그 블록의 올해 목표, 이번 달 계획, 걸린 프로젝트·반복업무가 여기에 나옵니다.</p>`;
  if (typeof S.selected === 'object') return newBlockFormHtml(S.selected);

  const b = S.data.blocks.find((x) => x.id === S.selected);
  if (!b) return '';
  const goal = currentGoal(S.data.goals, b.id, S.year);
  const history = goalHistory(S.data.goals, b.id, S.year);
  const plan = planFor(S.data.plans, b.id, S.month);
  const { byBlock: projByBlock, unlinked: projFree } = splitByBlock(S.data.projects, S.data.blocks);
  const recActive = S.data.recurring.filter((t) => isRecurringActive(t, S.today));
  const { byBlock: recByBlock, unlinked: recFree } = splitByBlock(recActive, S.data.blocks);
  const projs = projByBlock.get(b.id) || [];
  const recs = recByBlock.get(b.id) || [];

  const head = S.editing === 'block' ? blockEditFormHtml(b) : `
    <div class="plan-dhead" data-domain="${b.domain}">
      <div class="plan-dhead-dom">${DOMAIN_LABEL[b.domain]}
        <span class="plan-move" role="group" aria-label="같은 영역 안에서 자리 옮기기">
          <button type="button" class="plan-move-btn" data-act="block-move" data-delta="-1" ${neighborPosition(b.position, -1) ? '' : 'disabled'} aria-label="앞 칸으로">‹ 앞으로</button>
          <button type="button" class="plan-move-btn" data-act="block-move" data-delta="1" ${neighborPosition(b.position, 1) ? '' : 'disabled'} aria-label="뒤 칸으로">뒤로 ›</button>
        </span>
      </div>
      <div class="plan-dhead-kwrow"><span class="plan-dhead-kw">${esc(b.keyword)}</span><button type="button" class="plan-link" data-act="block-edit">고치기</button></div>
      <div class="plan-dhead-mn ${b.meaning ? '' : 'is-none'}">${b.meaning ? esc(b.meaning) : PROMPTS.meaning}</div>
    </div>`;

  return `
    <div class="plan-dtop">${head}<button type="button" class="plan-close" data-act="close" aria-label="닫기">닫기</button></div>
    <section class="plan-sec">
      <h3>${S.year} 올해 목표 <button type="button" class="plan-link" data-act="goal-open" data-id="${b.id}">아래에서 ${goal ? '고치기' : '적기'} ↓</button></h3>
      ${goal ? `<div class="plan-goal">${esc(goalLines(goal.goal).join('\n'))}</div>` : '<p class="plan-none">아직 적지 않았습니다</p>'}
      ${history.length ? `<ul class="plan-hist">${history.map((h) => `<li><span class="plan-hist-st is-${h.status}">${h.status === 'done' ? '이룸' : '바꿈'}</span><s>${esc(goalOneLine(h.goal))}</s><span>${formatMonthDay(h.finished_at, S.profile.timezone || 'Asia/Seoul')}</span></li>`).join('')}</ul>` : ''}
    </section>
    <section class="plan-sec">
      <h3>${monthLabel(S.month)} 실천계획 <button type="button" class="plan-link" data-act="plan-jump">아래에서 고치기 ↓</button></h3>
      ${plan?.plan_text ? `<div class="plan-plan">${esc(plan.plan_text)}</div>` : '<p class="plan-none">이번 달은 비워 두었습니다</p>'}
    </section>
    ${linkedSectionsHtml(b, projs, recs, projFree, recFree)}
    <div class="plan-dfoot">
      <span class="plan-dfoot-note">이 관심을 더 붙들지 않기로 했다면</span>
      <button type="button" class="plan-link is-danger" data-act="block-release">블록 내려놓기</button>
    </div>`;
}

/** 올해 목표 카드 — 지도와 같은 자리 9칸. 칸을 누르면 그 자리에서 적는다(2026-12-31 소장님: B안) */
function yearGoalsHtml() {
  const grid = buildGrid(S.data.blocks);
  const rows = DOMAINS.map((d) => `
    <div class="plan-rowh" data-domain="${d.key}"><span>${d.label}</span><small>${d.sub}</small></div>
    ${grid[d.key].map((b) => (b ? goalCellHtml(b) : '<div class="plan-ycell is-void" aria-hidden="true"></div>')).join('')}`).join('');
  return `<section class="plan-card plan-ygoals" id="plan-goals">
    <div class="plan-card-headrow"><h2 class="plan-card-title">올해 목표</h2><div class="bf-heads">${copyBtn('goal')}${bulkBtn(2, '9칸 한 번에 고치기')}</div></div>
    <p class="plan-card-sub">위 지도와 같은 자리입니다. 칸을 눌러 ${S.year}년에 이룰 것을 한 줄에 하나씩 적어요.</p>
    <div class="plan-ymap" role="list">${rows}</div>
  </section>`;
}

function goalCellHtml(b) {
  const goal = currentGoal(S.data.goals, b.id, S.year);
  const kw = `<span class="plan-ycell-kw">${esc(b.keyword)}</span>`;
  if (S.goalEdit?.id === b.id) return goalFormHtml(b, goal, kw);
  const past = goalHistory(S.data.goals, b.id, S.year);
  const hist = past.map((h) => `<span class="plan-ycell-hist"><span class="plan-hist-st is-${h.status}">${h.status === 'done' ? '이룸' : '바꿈'}</span> ${esc(goalOneLine(h.goal))}</span>`).join('');
  const body = goal ? goalLines(goal.goal).map((l) => `<span class="plan-ycell-line">${esc(l)}</span>`).join('')
    : `<span class="plan-ycell-add">+ ${past.length ? '다음 목표 적기' : '목표 적기'}</span>`;
  return `<div role="listitem" class="plan-ycell-wrap" data-domain="${b.domain}">
    <button type="button" class="plan-ycell${goal ? '' : ' is-empty'}" data-act="goal-open" data-id="${b.id}">${kw}${body}${hist}</button></div>`;
}

function goalFormHtml(b, goal, kw) {
  const { mode } = S.goalEdit; // edit | done | dropped
  const actions = (label) => `<div class="plan-actions"><button type="button" class="plan-btn plan-btn-ghost" data-act="goal-cancel">취소</button><button type="submit" class="plan-btn">${label}</button></div>`;
  const open = `<form role="listitem" class="plan-ycell plan-form is-editing" data-domain="${b.domain}" data-form="goal" data-mode="${mode}" data-block="${b.id}">${kw}`;
  if (mode !== 'edit') {
    const done = mode === 'done';
    return `${open}
      <div class="plan-goal">${esc(goalLines(goal.goal).join('\n'))}</div>
      <p class="plan-form-note">${done ? '이 목표를 「이룸」으로 남깁니다. 이어서 집중할 다음 목표가 있으면 적어 주세요. 비워도 됩니다.' : '지금 목표는 「바꿈」으로 남기고, 새 목표로 이어 갑니다.'}</p>
      <textarea name="goal" rows="2" maxlength="${LIMITS.goal}" placeholder="${done ? '다음 목표 (선택)' : '새 목표를 한 줄에 하나씩'}" aria-label="${esc(b.keyword)} 다음 목표"></textarea>
      ${aiHostHtml('goal', '누르면 목표 후보 3개를 드립니다')}
      ${actions(done ? '이룸으로 남기기' : '바꾸기')}
    </form>`;
  }
  const mine = goal ? goalLines(goal.goal) : [];
  const last = goalLines(currentGoal(S.data.goals, b.id, S.year - 1)?.goal).filter((l) => !mine.includes(l));
  return `${open}
      <textarea name="goal" rows="${Math.max(3, mine.length + 1)}" maxlength="${LIMITS.goal}" placeholder="이 블록에서 ${S.year}년에 정말 집중할 것은? 한 줄에 하나씩 적어요" aria-label="${esc(b.keyword)} ${S.year}년 목표">${esc(mine.join('\n'))}</textarea>
      ${last.length ? `<div class="plan-kw-ex"><span class="plan-kw-ex-l">${S.year - 1}년 목표에서 가져오기</span>${last.map((l) => `<button type="button" class="plan-kw-chip" data-act="goal-last" data-text="${esc(l)}">${esc(l)}</button>`).join('')}</div>` : ''}
      ${aiHostHtml('goal', '비어 있으면 목표 후보 3개, 적어 두었으면 평가하고 다듬은 안을 드립니다')}
      <div class="plan-ycell-foot">${goal ? `<button type="button" class="plan-link" data-act="goal-close" data-status="done">이뤘어요</button>
        <button type="button" class="plan-link" data-act="goal-close" data-status="dropped">다른 목표로 바꾸기</button>` : ''}${actions('저장')}</div>
    </form>`;
}

function blockEditFormHtml(b) {
  return `<form data-form="block" class="plan-form plan-dhead" data-domain="${b.domain}">
    <div class="plan-dhead-dom">${DOMAIN_LABEL[b.domain]}</div>
    <input name="keyword" maxlength="${LIMITS.keyword}" value="${esc(b.keyword)}" aria-label="키워드" required>
    <input name="meaning" maxlength="${LIMITS.meaning}" value="${esc(b.meaning || '')}" placeholder="${PROMPTS.meaning} (선택)" aria-label="의미 한 줄">
    ${aiHostHtml('meaning', '키워드를 적고 누르면 한 줄 후보 3개를 드립니다')}
    <div class="plan-actions"><button type="button" class="plan-btn plan-btn-ghost" data-act="cancel">취소</button><button type="submit" class="plan-btn">저장</button></div>
  </form>`;
}

function newBlockFormHtml({ domain, position }) {
  return `<div class="plan-dtop"><div class="plan-dhead" data-domain="${domain}"><div class="plan-dhead-dom">${DOMAIN_LABEL[domain]} · 새 블록</div></div>
    <button type="button" class="plan-close" data-act="close" aria-label="닫기">닫기</button></div>
    <form data-form="new-block" data-domain="${domain}" data-pos="${position}" class="plan-form">
      <input name="keyword" maxlength="${LIMITS.keyword}" placeholder="${esc(firstPlaceholder(domain, position))}" aria-label="키워드" required autocomplete="off">
      ${kwExamplesHtml(domain, S.data.blocks)}
      <input name="meaning" maxlength="${LIMITS.meaning}" placeholder="${PROMPTS.meaning} (선택)" aria-label="의미 한 줄" autocomplete="off">
    ${aiHostHtml('meaning', '키워드를 적고 누르면 한 줄 후보 3개를 드립니다')}
      <div class="plan-actions"><button type="button" class="plan-btn plan-btn-ghost" data-act="close">취소</button><button type="submit" class="plan-btn">블록 만들기</button></div>
    </form>`;
}

function linkedRowHtml(kind, item, icon, title, sub, stat = '') {
  const ids = kind === 'routine' ? `data-slot="${item.slot}" data-title="${esc(item.title)}"` : `data-id="${item.id}"`;
  return `<div class="plan-item">
    <span class="plan-item-ico"><i data-lucide="${icon}" aria-hidden="true"></i></span>
    <div class="plan-item-text"><div class="plan-item-t">${esc(title)}</div><div class="plan-item-s">${esc(sub)}</div></div>
    ${stat ? `<span class="plan-item-stat">${esc(stat)}</span>` : ''}
    <button type="button" class="plan-link" data-act="unlink" data-kind="${kind}" ${ids} aria-label="${esc(title)} 블록에서 떼기">떼기</button>
  </div>`;
}

const SLOT_ICON = { morning: 'sunrise', daytime: 'sun', night: 'moon' };

/** 블록 상세의 걸린 것 3묶음 + 그 달 실적(A) */
function linkedSectionsHtml(b, projs, recs, projFree, recFree) {
  const sum = S.activity?.summary.get(b.id) || { routines: [], projects: [], recurring: [] };
  const stat = (list, id) => list.find((x) => x.id === id);
  const freeRoutines = (S.activity?.routines || []).filter((r) => !S.activity.linkOf.has(r.key));
  const counting = S.today >= S.month;
  return `
    <p class="plan-sec-note">${counting ? `숫자는 ${monthLabel(S.month)} 실적입니다` : '아직 오지 않은 달이라 실적은 없습니다'}</p>
    <section class="plan-sec">
      <h3>걸린 루틴</h3>
      ${sum.routines.map((r) => linkedRowHtml('routine', r, SLOT_ICON[r.slot] || 'sunrise', r.title, SLOT_LABEL[r.slot] || '', counting ? routineLine(r) : '')).join('') || '<p class="plan-none">없음</p>'}
      ${S.activity ? pickerHtml('routine', b.id, freeRoutines.map((r) => [`${r.slot}|${r.title}`, `${SLOT_LABEL[r.slot]} · ${r.title}`])) : ''}
    </section>
    <section class="plan-sec">
      <h3>걸린 프로젝트</h3>
      ${projs.map((p) => { const x = stat(sum.projects, p.id); return linkedRowHtml('project', p, 'folder-kanban', p.name, openTasksLabel(p.id), x && counting ? `이번 달 끝낸 할일 ${x.doneThisMonth}` : ''); }).join('') || '<p class="plan-none">없음</p>'}
      ${pickerHtml('project', b.id, projFree.map((p) => [p.id, p.name]))}
    </section>
    <section class="plan-sec">
      <h3>걸린 반복업무</h3>
      ${recs.map((t) => { const x = stat(sum.recurring, t.id); return linkedRowHtml('recurring', t, 'repeat', t.title, `${describeRepeat(t)} · ${CATEGORY_LABEL[t.category] || ''}`, x && counting && x.total ? `이번 달 ${x.done}/${x.total}번` : ''); }).join('') || '<p class="plan-none">없음</p>'}
      ${pickerHtml('recurring', b.id, recFree.map((t) => [t.id, t.title]))}
    </section>`;
}

function pickerHtml(kind, blockId, options) {
  if (!options.length) return '';
  const label = kind === 'project' ? '프로젝트 걸기' : kind === 'routine' ? '루틴 걸기' : '반복업무 걸기';
  return `<select class="plan-picker" data-act="link" data-kind="${kind}" data-block="${blockId}" aria-label="${label}">
    <option value="">+ ${label}</option>
    ${options.map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('')}
  </select>`;
}

function openTasksLabel(projectId) {
  const n = S.taskCounts.get(projectId) || 0;
  return n ? `남은 할일 ${n}개` : '남은 할일 없음';
}

function monthHtml() {
  const grid = buildGrid(S.data.blocks);
  const rows = DOMAINS.map((d) => `
    <div class="plan-rowh" data-domain="${d.key}"><span>${d.label}</span><small>${d.sub}</small></div>
    ${grid[d.key].map((b) => (b ? monthCellHtml(b) : '<div class="plan-mcell is-void" aria-hidden="true"></div>')).join('')}`).join('');
  return `<section class="plan-card plan-month" id="plan-month">
    <div class="plan-card-headrow">
      <h2 class="plan-card-title">이번 달 실천계획</h2>
      <div class="plan-year" role="group" aria-label="달 선택">
        <button type="button" class="plan-icon-btn" data-act="month" data-delta="-1" aria-label="이전 달">‹</button>
        <b>${monthLabel(S.month)}</b>
        <button type="button" class="plan-icon-btn" data-act="month" data-delta="1" aria-label="다음 달">›</button>
        <div class="bf-heads">${copyBtn('plan')}${bulkBtn(3, '9칸 한 번에 고치기')}</div>
      </div>
    </div>
    <p class="plan-card-sub">위 지도와 같은 자리입니다. 칸을 눌러 이번 달 행동을 한 줄씩 적어요. 비워 두면 「이번 달은 쉬어 가는 블록」입니다.</p>
    ${reviewNudgeHtml()}
    ${readHtml()}
    <div class="plan-mmap" role="list">${rows}</div>
  </section>`;
}

/** 되새김 — 목표·계획은 자주 읽어야 한다. 블록마다 읽고 그 칸의 ✓를 누르면 1번(2026-12-02 소장님: 9블록별로 따로) */
const isThisMonth = () => S.month === monthStartOf(S.today);
const tz = () => S.profile?.timezone || 'Asia/Seoul';
const readMap = () => readsByBlock(S.reads || [], S.today, tz());
const activeBlockIds = () => (S.data?.blocks || []).filter((b) => b.status === 'active').map((b) => b.id);

/** 위 요약 줄 — 오늘 되새긴 블록 수 · 이번 달 합계 */
function readHtml() {
  if (S.reads === null) return '';
  const now = isThisMonth();
  const sum = readSummary(readMap(), activeBlockIds());
  return `<div class="plan-read" id="plan-read" aria-live="polite">
      <span class="plan-read-ico" aria-hidden="true">✓</span>
      <span class="plan-read-n"><b>${summaryLine(sum, now)}</b>${now ? '<small>블록 하나라도 좋아요. 그 칸의 올해 목표와 실천계획을 읽고 칸 아래 「✓ 되새김」을 눌러 주세요</small>' : ''}</span>
    </div>`;
}

/** 칸 아래 블록별 되새김 — 이번 달은 버튼, 지난달은 숫자만 */
function cellReadHtml(b) {
  if (S.reads === null) return '';
  const c = readMap().get(b.id) || { month: 0, today: 0 };
  if (!isThisMonth()) return c.month ? `<span class="plan-mread is-past">되새김 ${c.month}번</span>` : '';
  const label = c.today ? `오늘 ${c.today}번 · 이번 달 ${c.month}번` : (c.month ? `이번 달 ${c.month}번` : '아직');
  return `<button type="button" class="plan-mread${c.today ? ' is-done' : ''}" data-act="read" data-block="${b.id}" aria-label="${esc(b.keyword)} 되새김 — ${label}">
      <span aria-hidden="true">✓</span> 되새김 <small>${label}</small></button>`;
}

async function onRead(btn) {
  const blockId = btn.dataset.block;
  const c = readMap().get(blockId);
  if (!canCountRead(c?.last)) { toast('방금 되새겼어요. 1분 뒤에 다시 셀 수 있어요', 'info'); return; }
  btn.disabled = true;
  try {
    await repo.addPlanRead(S.profile.id, S.month, blockId);
    S.reads = [...(S.reads || []), { block_id: blockId, read_at: new Date().toISOString() }];
    const n = readMap().get(blockId);
    const kw = S.data?.blocks.find((x) => x.id === blockId)?.keyword || '';
    const top = document.getElementById('plan-read');
    if (top) top.outerHTML = readHtml();
    const cellBtn = document.querySelector(`#plan-month [data-act="read"][data-block="${blockId}"]`);
    if (cellBtn) cellBtn.outerHTML = cellReadHtml({ id: blockId, keyword: kw });
    toast(`「${kw}」 되새김 — 오늘 ${n.today}번째`, 'success');
  } catch (e) {
    console.error('[plan] 되새김', e);
    toast('저장하지 못했습니다. 잠시 뒤 다시 눌러 주세요', 'error');
    btn.disabled = false;
  }
}

/** 이번 달 실천계획 한 칸 — 보기 / 바로 고치기 */
function monthCellHtml(b) {
  const p = planFor(S.data.plans, b.id, S.month);
  const goal = currentGoal(S.data.goals, b.id, Number(S.month.slice(0, 4))); // 보는 달의 해 목표(1월에 12월 계획을 봐도 맞게)
  const goalLine = goal ? `<span class="plan-mcell-goal"><em>올해</em> ${esc(goalOneLine(goal.goal))}</span>` : '';
  if (S.planEdit === b.id) {
    return `<form role="listitem" class="plan-mcell is-editing" data-domain="${b.domain}" data-form="plan" data-block="${b.id}">
      <span class="plan-mcell-top"><b class="plan-mcell-kw">${esc(b.keyword)}</b>${goalLine}</span>
      <textarea name="plan" rows="5" maxlength="${LIMITS.plan}" placeholder="이번 달 이 블록에서 할 행동을 한 줄씩 적어 보세요" aria-label="${esc(b.keyword)} 이번 달 실천계획">${esc(p?.plan_text || '')}</textarea>
      ${carryChipsHtml(b, p?.plan_text)}
      ${planExamplesHtml(b, p?.plan_text)}
      ${aiHostHtml('plan', '비어 있으면 행동 후보 3개, 적어 두었으면 평가하고 막연한 줄을 행동으로 다듬어 드립니다')}
      <div class="plan-actions"><button type="button" class="plan-btn plan-btn-ghost" data-act="plan-cancel">취소</button><button type="submit" class="plan-btn">저장</button></div>
    </form>`;
  }
  const routines = S.activity?.summary.get(b.id)?.routines || [];
  const acts = S.today >= S.month && routines.length
    ? `<span class="plan-mcell-acts">${routines.map((r) => `<span>${esc(r.title)} ${routineLine(r)}</span>`).join('')}</span>` : '';
  // 칸 = 「눌러서 고치기」 버튼 + 아래 「✓ 되새김」 버튼(버튼 안에 버튼을 둘 수 없어 나란히 둔다 — 2026-12-02)
  return `<div role="listitem" class="plan-mcell ${p?.plan_text ? '' : 'is-blank'}" data-domain="${b.domain}">
    <button type="button" class="plan-mcell-open" data-act="plan-open" data-id="${b.id}" aria-label="${esc(b.keyword)} 이번 달 실천계획 고치기">
      <span class="plan-mcell-top"><b class="plan-mcell-kw">${esc(b.keyword)}</b>${goalLine}</span>
      <span class="plan-mcell-plan">${p?.plan_text ? esc(p.plan_text) : '이번 달은 쉬어 감 · 눌러서 쓰기'}</span>
      ${acts}
    </button>
    ${cellReadHtml(b)}
    ${p?.plan_text ? '' : carryButtonsHtml(b)}
  </div>`;
}

function unlinkedHtml() {
  const { unlinked: projFree } = splitByBlock(S.data.projects, S.data.blocks);
  const recActive = S.data.recurring.filter((t) => isRecurringActive(t, S.today));
  const { unlinked: recFree } = splitByBlock(recActive, S.data.blocks);
  const blocks = orderedBlocks(S.data.blocks);
  const blockSelect = (kind, id, title) => `<select class="plan-picker plan-picker-sm" data-act="link-to" data-kind="${kind}" data-id="${id}" aria-label="${esc(title)} 블록에 걸기">
      <option value="">블록에 걸기</option>${blocks.map((b) => `<option value="${b.id}">${DOMAIN_LABEL[b.domain]} · ${esc(b.keyword)}</option>`).join('')}</select>`;
  const linkOf = S.activity?.linkOf || new Map();
  const routineFree = (S.activity?.routines || []).filter((r) => !linkOf.has(r.key));
  const routineSelect = (r) => `<select class="plan-picker plan-picker-sm" data-act="link-to" data-kind="routine" data-slot="${r.slot}" data-title="${esc(r.title)}" aria-label="${esc(r.title)} 블록에 걸기">
      <option value="">블록에 걸기</option>${blocks.map((b) => `<option value="${b.id}">${DOMAIN_LABEL[b.domain]} · ${esc(b.keyword)}</option>`).join('')}</select>`;
  const rows = [
    ...routineFree.map((r) => `<li><span class="plan-item-ico"><i data-lucide="${SLOT_ICON[r.slot] || 'sunrise'}" aria-hidden="true"></i></span><div class="plan-item-text"><div class="plan-item-t">${esc(r.title)}</div><div class="plan-item-s">루틴 · ${SLOT_LABEL[r.slot]} · ${monthLabel(S.month)}</div></div>${routineSelect(r)}</li>`),
    ...projFree.map((p) => `<li><span class="plan-item-ico"><i data-lucide="folder-kanban" aria-hidden="true"></i></span><div class="plan-item-text"><div class="plan-item-t">${esc(p.name)}</div><div class="plan-item-s">프로젝트 · ${DOMAIN_LABEL[p.category] || ''}</div></div>${blockSelect('project', p.id, p.name)}</li>`),
    ...recFree.map((t) => `<li><span class="plan-item-ico"><i data-lucide="repeat" aria-hidden="true"></i></span><div class="plan-item-text"><div class="plan-item-t">${esc(t.title)}</div><div class="plan-item-s">반복업무 · ${CATEGORY_LABEL[t.category] || ''} · ${describeRepeat(t)}</div></div>${blockSelect('recurring', t.id, t.title)}</li>`),
  ];
  // 2026-12-01 소장님: 펼쳐 있으면 해야 할 일처럼 압박 → 접어 두고, 「안 걸어도 된다」 설명은 제목 옆에 늘 보이게
  return `<details class="plan-card plan-unlinked"${S.unlinkedOpen ? ' open' : ''}>
    <summary class="plan-unlinked-sum">
      <span class="plan-unlinked-title"><span class="plan-card-title">블록에 안 걸린 것</span><span class="plan-unlinked-n">${rows.length}개</span></span>
      <span class="plan-unlinked-desc">모든 일이 블록에 속할 필요는 없습니다. 걸고 싶을 때만 거세요.</span>
    </summary>
    <div class="plan-unlinked-body">
      <p class="plan-card-sub">루틴은 <a href="#/goals">계획 › 루틴 관리</a>에서 정합니다.</p>
      ${rows.length ? `<ul class="plan-outl">${rows.join('')}</ul>` : '<p class="plan-none">없습니다. 루틴·프로젝트·반복업무 화면에서 새로 만들 수 있어요.</p>'}
    </div>
  </details>`;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 이벤트
/** 「AI 추천」 칸 — kind: meaning | goal | plan */
function aiHostHtml(kind, note) {
  return `<div class="plan-ai" data-ai-host data-ai-kind="${kind}">
      <button type="button" class="plan-ai-btn" data-act="ai-suggest"><i data-lucide="sparkles" aria-hidden="true"></i>AI 추천</button>
      <span class="plan-ai-note">${note}</span>
      <div class="plan-ai-list" aria-live="polite"></div>
    </div>`;
}

const selectedBlock = () => (typeof S.selected === 'string' ? S.data?.blocks.find((b) => b.id === S.selected) : null);

// 9블록 AI 추천 — 후보만 보여 주고, 고르면 입력칸에 채운다(저장은 사람이)
async function aiSuggest(btn) {
  const form = btn.closest('form');
  const host = btn.closest('[data-ai-host]');
  const kind = host.dataset.aiKind || 'meaning';
  const list = host.querySelector('.plan-ai-list');
  const note = host.querySelector('.plan-ai-note');
  const b = form?.dataset.block ? S.data.blocks.find((x) => x.id === form.dataset.block) : selectedBlock();
  const keyword = (kind === 'meaning' ? form?.keyword?.value : b?.keyword)?.trim();
  if (!keyword) { note.textContent = '키워드를 먼저 적어 주세요'; form?.keyword?.focus(); return; }
  const domain = kind === 'meaning' ? form.dataset.domain : b.domain;
  const goal = kind === 'plan' ? (currentGoal(S.data.goals, b.id, S.year)?.goal || '') : '';
  // 써 둔 의미·목표·계획이 있으면 AI가 그것을 평가하고 다듬은 안을 준다(2026-12-01 소장님 요청)
  const draft = kind === 'goal' ? (form?.goal?.value || '').trim() : kind === 'plan' ? (form?.plan?.value || '').trim() : (form?.meaning?.value || '').trim();
  btn.disabled = true; btn.setAttribute('aria-busy', 'true');
  note.textContent = draft ? '적어 둔 내용을 살펴보는 중…' : '문장을 고르는 중…';
  list.innerHTML = '';
  host.querySelector('.plan-ai-feedback')?.remove();
  const r = await suggest({
    kind, domain, keyword, goal, year: S.year, month: monthLabel(S.month), draft,
    meaning: kind === 'meaning' ? form.meaning?.value || '' : b?.meaning || '',
  });
  btn.disabled = false; btn.removeAttribute('aria-busy');
  if (!r.ok) { note.textContent = r.message; return; }
  if (r.review && r.feedback) list.insertAdjacentHTML('beforebegin', `<p class="plan-ai-feedback"><b>AI 한마디</b> ${esc(r.feedback)}</p>`);
  const picks = r.items?.length ? r.items : r.suggestions.map((x) => ({ line: x, replaces: '' }));
  list.innerHTML = picks.map((x) => `<button type="button" class="plan-ai-pick" data-act="ai-pick" data-text="${esc(x.line)}" data-replaces="${esc(x.replaces || '')}" aria-pressed="false">${x.replaces ? `<small class="plan-ai-was">「${esc(x.replaces)}」 →</small> ` : ''}${esc(x.line)}</button>`).join('');
  const how = kind === 'plan' ? (r.review ? '누르면 그 줄을 바꾸거나(→ 표시) 새 줄로 더합니다' : '누르면 계획에 한 줄씩 더해집니다')
    : kind === 'goal' ? '누르면 한 줄씩 쌓이고, 다시 누르면 빠집니다'
    : r.review ? '적어 둔 글을 다듬은 안입니다. 골라서 내 말로 고쳐 쓰세요' : '골라서 내 말로 고쳐 쓰세요';
  note.textContent = how; // 남은 횟수는 작은 알림(aiQuota.noteAiDaily)으로 — 모든 AI 공용 하루 10번
  btn.lastChild.textContent = '다른 후보';
}

function onClick(e) {
  const t = e.target.closest('[data-act]');
  if (!t || t.tagName === 'SELECT' || S.busy) return;
  const act = t.dataset.act;
  if (act.startsWith('fl-')) {
    if (act === 'fl-begin') closeIntro(); // 한 걸음씩 쓴 사람에게 「관심 지도가 생겼습니다」 안내를 다시 보이지 않는다
    return onFlowClick(t, flowCtx());
  }
  if (act === 'intro-close') closeIntro();
  else if (act === 'retry') reload();
  else if (act === 'year') { S.year += Number(t.dataset.delta); S.editing = null; S.goalEdit = null; reload(); }
  else if (act === 'copy-last') copyLast(t.dataset.kind);
  else if (act === 'read') onRead(t);
  else if (act === 'carry') onCarry(t);
  else if (act === 'review-jump') jumpToReview();
  else if (act === 'review-skip') skipPrevReview();
  else if (act === 'review-force') { S.reviewForce = true; renderBody(); jumpToReview(); }
  else if (act === 'review-open') { S.reviewEdit = t.dataset.id; renderBody(); focusReview(); }
  else if (act === 'review-cancel') { S.reviewEdit = null; renderBody(); }
  else if (act === 'month') { S.month = shiftMonth(S.month, Number(t.dataset.delta)); S.editing = null; S.planEdit = null; S.reviewEdit = null; S.reviewForce = false; reload(); }
  else if (act === 'select') {
    S.selected = t.dataset.id;
    S.editing = null;
    renderBody();
    focusDetail();
  } else if (act === 'plan-open' || act === 'plan-jump') {
    S.planEdit = act === 'plan-open' ? t.dataset.id : S.selected;
    S.goalEdit = null;
    if (act === 'plan-open') { S.selected = S.planEdit; S.editing = null; }
    renderBody();
    focusPlanCell();
  } else if (act === 'plan-cancel') {
    S.planEdit = null; renderBody();
  } else if (act === 'select-empty') {
    S.selected = { domain: t.closest('[data-domain]').dataset.domain, position: Number(t.dataset.pos) };
    S.editing = null;
    renderBody();
    focusDetail();
  } else if (act === 'close') { S.selected = null; S.editing = null; renderBody(); }
  else if (act === 'cancel') { S.editing = null; renderBody(); }
  else if (act === 'block-edit') { S.editing = 'block'; renderBody(); focusDetail(); }
  else if (act === 'goal-open') openGoal(t.dataset.id);
  else if (act === 'goal-close') openGoal(S.goalEdit.id, t.dataset.status);
  else if (act === 'goal-cancel') closeGoalForm();
  else if (act === 'goal-last') {
    const field = t.closest('form').goal;
    const lines = goalLines(field.value);
    if (!lines.includes(t.dataset.text)) field.value = [...lines, t.dataset.text].join('\n');
    t.setAttribute('aria-pressed', 'true');
    field.focus();
  }
  else if (act === 'block-release') releaseSelected();
  else if (act === 'block-move') moveSelected(Number(t.dataset.delta));
  else if (act === 'kw-pick') pickKeyword(t);
  else if (act === 'plan-ex') {
    const field = t.closest('form')?.plan;
    if (!field) return;
    const lines = field.value.split('\n').map((x) => x.trim()).filter(Boolean);
    if (!lines.includes(t.dataset.text)) field.value = [...lines, t.dataset.text].join('\n');
    t.setAttribute('aria-pressed', 'true');
    field.focus();
  }
  else if (act === 'ai-suggest') aiSuggest(t);
  else if (act === 'ai-pick') {
    const form = t.closest('form');
    const kind = t.closest('[data-ai-host]')?.dataset.aiKind;
    const field = kind === 'goal' ? form?.goal : kind === 'plan' ? form?.plan : form?.meaning;
    if (field) {
      const picks = [...t.closest('.plan-ai-list').querySelectorAll('[data-act="ai-pick"]')];
      field.value = applyPick({ kind, value: field.value, text: t.dataset.text, replaces: t.dataset.replaces, offered: picks.map((b) => b.dataset.text) });
      if (kind === 'goal') { // 이어서 고르는 중 — 폰 자판이 후보를 가리지 않게 초점은 두고, 쌓인 줄이 다 보이게 칸만 늘린다
        const need = field.scrollHeight + field.offsetHeight - field.clientHeight;
        if (need > field.offsetHeight) field.style.height = `${need}px`;
      } else field.focus();
      if (kind === 'meaning') field.select?.();
      const has = field.value.split('\n').map((x) => x.replace(/^[\s·•\-*]+/, '').trim());
      picks.forEach((b) => b.setAttribute('aria-pressed', String(has.includes(b.dataset.text))));
    }
  }
  else if (act === 'unlink' && t.dataset.kind === 'routine') run(() => repo.linkRoutine(S.profile.id, { slot: t.dataset.slot, title: t.dataset.title, blockId: null }), '블록에서 뗐습니다');
  else if (act === 'unlink') run(() => repo.linkItem(S.profile.id, t.dataset.kind, t.dataset.id, null), '블록에서 뗐습니다');
}

function onChange(e) {
  const t = e.target;
  if (t.tagName !== 'SELECT' || !t.value || S.busy) return;
  if (t.dataset.kind === 'routine') {
    const [slot, ...rest] = t.dataset.act === 'link' ? t.value.split('|') : [t.dataset.slot, t.dataset.title];
    const blockId = t.dataset.act === 'link' ? t.dataset.block : t.value;
    run(() => repo.linkRoutine(S.profile.id, { slot, title: rest.join('|'), blockId }), '루틴을 블록에 걸었습니다');
    return;
  }
  if (t.dataset.act === 'link') run(() => repo.linkItem(S.profile.id, t.dataset.kind, t.value, t.dataset.block), '블록에 걸었습니다');
  if (t.dataset.act === 'link-to') run(() => repo.linkItem(S.profile.id, t.dataset.kind, t.dataset.id, t.value), '블록에 걸었습니다');
}

function onSubmit(e) {
  e.preventDefault();
  if (S.busy) return;
  const f = e.target;
  const kind = f.dataset.form;
  if (kind === 'flow') return submitFlow(flowCtx());
  if (kind === 'new-block') return submitNewBlock(f);
  if (kind === 'block') return submitBlockEdit(f);
  if (kind === 'goal') return submitGoal(f);
  if (kind === 'plan') return submitPlan(f);
  if (kind === 'review') return submitReview(f);
}

function onKey(e) {
  if (e.key === 'Escape' && !e.isComposing && S?.goalEdit && !S.busy && document.getElementById('plan-root')) { closeGoalForm(); return; }
  if (e.key === 'Escape' && S?.selected && document.getElementById('plan-root')) {
    S.selected = null; S.editing = null; renderBody();
  }
}

function focusDetail() {
  const d = document.getElementById('plan-detail');
  if (!d) return;
  const field = d.querySelector('input, textarea');
  if (field) field.focus({ preventScroll: true });
  if (matchMedia('(max-width: 1100px)').matches) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** 「올해 목표」 칸 입력 열기 — 한 번에 한 칸만 연다 */
function openGoal(id, mode = 'edit') {
  S.goalEdit = { id, mode };
  S.planEdit = null;
  renderBody();
  const f = document.querySelector('#plan-goals form textarea');
  if (!f) return;
  f.focus({ preventScroll: true });
  f.setSelectionRange(f.value.length, f.value.length);
  const cell = f.closest('form');
  const r = cell.getBoundingClientRect();
  if (r.top < 60 || r.bottom > innerHeight) cell.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function closeGoalForm() {
  const { id } = S.goalEdit;
  S.goalEdit = null;
  renderBody();
  document.querySelector(`#plan-goals [data-act="goal-open"][data-id="${id}"]`)?.focus({ preventScroll: true });
}

/** 아래 실천계획 칸 입력칸으로 — 화면 밖이면 그 칸이 보이게 */
function focusPlanCell() {
  const f = document.querySelector('#plan-month form[data-form="plan"] textarea');
  if (!f) return;
  f.focus({ preventScroll: true });
  const r = f.closest('.plan-mcell').getBoundingClientRect();
  if (r.top < 60 || r.bottom > innerHeight) f.closest('.plan-mcell').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 저장
async function submitNewBlock(form) {
  const kw = cleanKeyword(form.keyword.value);
  const mn = cleanMeaning(form.meaning.value);
  if (!kw.ok) return toast(kw.message, 'warn');
  if (!mn.ok) return toast(mn.message, 'warn');
  const { domain, pos } = form.dataset;
  let created = null;
  await run(async () => {
    created = await repo.createBlock(S.profile.id, { domain, position: Number(pos), keyword: kw.value, meaning: mn.value });
  }, '블록을 만들었습니다');
  if (created) { S.selected = created.id; openGoal(created.id); }
}

async function submitBlockEdit(form) {
  const kw = cleanKeyword(form.keyword.value);
  const mn = cleanMeaning(form.meaning.value);
  if (!kw.ok) return toast(kw.message, 'warn');
  if (!mn.ok) return toast(mn.message, 'warn');
  await run(() => repo.updateBlock(S.profile.id, S.selected, { keyword: kw.value, meaning: mn.value }), '블록을 고쳤습니다');
}

async function submitGoal(form) {
  const { mode, block: blockId } = form.dataset;
  const goal = currentGoal(S.data.goals, blockId, S.year);
  const g = cleanGoal(form.goal.value);
  const skipNext = mode === 'done' && !form.goal.value.trim(); // 이룸은 다음 목표 없이도 남길 수 있다
  if (!g.ok && !skipNext) { toast(g.message, 'warn'); form.goal.focus(); return; }
  // 실패하면 입력칸이 그대로 남아 있어야 하므로 저장이 끝난 뒤에 닫는다
  const save = (action, msg) => run(async () => { await action(); S.goalEdit = null; }, msg);
  if (mode === 'edit') {
    return goal ? save(() => repo.editGoal(S.profile.id, goal.id, g.value), '목표를 고쳤습니다')
      : save(() => repo.createGoal(S.profile.id, { blockId, year: S.year, goal: g.value }), `${S.year}년 목표를 적었습니다`);
  }
  if (skipNext) return save(() => repo.closeGoal(S.profile.id, goal, 'done', null), '「이룸」으로 남겼습니다');
  return save(() => repo.closeGoal(S.profile.id, goal, mode, g.value), mode === 'done' ? '이룸으로 남기고 다음 목표를 적었습니다' : '새 목표로 바꿨습니다');
}

/** 작년 목표·지난달 계획 복사 — 빈 칸만 채우고 바로 저장한다. 쓰고 있던 칸은 건드리지 않는다 */
async function copyLast(kind) {
  const isGoal = kind === 'goal';
  const open = document.querySelector(`#plan-root form[data-form="${kind}"]`);
  const writing = open?.querySelector('textarea').value.trim() ? open.dataset.block : null;
  const list = () => copyList(S, kind).filter((c) => c.id !== writing);
  const from = isGoal ? `${S.year - 1}년 목표` : `${monthLabel(shiftMonth(S.month, -1))} 실천계획`;
  const n = list().length;
  if (!n) return toast('쓰고 있는 칸을 먼저 저장해 주세요', 'info');
  const ok = await confirmDialog({
    title: `${from} ${n}칸을 복사할까요?`,
    message: `${isGoal ? `${S.year}년` : monthLabel(S.month)}의 빈 칸에만 들어갑니다. 이미 적은 칸은 그대로 있고, 복사한 뒤 칸마다 고칠 수 있습니다.`,
    confirmText: '복사하기',
  });
  if (!ok) return;
  let saved = 0;
  await run(async () => {
    // 다른 기기에서 그 사이 적었을 수 있어 최신 자료로 빈 칸을 다시 고른다
    [S.data, S.prevPlans] = await Promise.all([
      repo.loadPlanData(S.profile.id, { year: S.year, monthStart: S.month }),
      repo.loadMonthPlans(S.profile.id, shiftMonth(S.month, -1)),
    ]);
    const now = list();
    if (now.length) await (isGoal ? repo.createGoals(S.profile.id, S.year, now) : repo.savePlans(S.profile.id, S.month, now));
    saved = now.length;
    if (now.some((c) => c.id === open?.dataset.block)) S[isGoal ? 'goalEdit' : 'planEdit'] = null; // 비어 있던 입력칸이 복사한 글을 가리지 않게
    toast(saved ? `${from} ${saved}칸을 복사했습니다` : '이미 다 적혀 있어 복사할 칸이 없습니다', saved ? 'success' : 'info');
  });
  if (saved) document.getElementById(isGoal ? 'plan-goals' : 'plan-month')?.scrollIntoView({ block: 'start' });
}

async function submitPlan(form) {
  const p = cleanPlan(form.plan.value);
  if (!p.ok) return toast(p.message, 'warn');
  const blockId = form.dataset.block || S.selected;
  S.planEdit = null;
  await run(() => repo.savePlan(S.profile.id, { blockId, monthStart: S.month, planText: p.value }), p.value ? '실천계획을 저장했습니다' : '이번 달은 쉬어 가는 블록으로 두었습니다');
}

/** 예시 키워드 넣기(새 블록 폼) */
function pickKeyword(chip) {
  const form = chip.closest('form');
  if (!form?.keyword) return;
  form.keyword.value = chip.dataset.text;
  form.querySelectorAll('[data-act="kw-pick"]').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
  form.meaning.focus();
}

/** 같은 영역 안에서 한 칸 앞·뒤로 — 그 자리에 블록이 있으면 맞바꾼다 */
async function moveSelected(delta) {
  const b = S.data.blocks.find((x) => x.id === S.selected);
  const to = b && neighborPosition(b.position, delta);
  if (!to) return;
  await run(() => repo.moveBlock(b.id, to), '자리를 옮겼습니다');
  document.querySelector(`.plan-move-btn[data-delta="${delta}"]:not(:disabled)`)?.focus();
}

async function releaseSelected() {
  const b = S.data.blocks.find((x) => x.id === S.selected);
  if (!b) return;
  const ok = await confirmDialog({
    title: `「${b.keyword}」 블록을 내려놓을까요?`,
    message: '지도에서 빠지고 그 자리가 비워집니다. 지금까지의 목표·계획 기록은 지워지지 않고 남습니다. 걸려 있던 프로젝트·반복업무는 「블록에 안 걸린 것」으로 옮겨집니다.',
    confirmText: '내려놓기',
    danger: true,
  });
  if (!ok) return;
  await run(() => repo.releaseBlock(S.profile.id, b.id), '블록을 내려놓았습니다');
  S.selected = null;
  renderBody();
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 월간 성찰(돌아보기) — 시안 C(2026-12-10 소장님 결정: 세 칸 · 25일부터 펼침)
const monthNo = (ms) => Number(ms.slice(5, 7));

/** 실천계획 카드 안 안내 — 마지막 주 「○일 남았어요」 / 다음 달 초 「지난달 돌아볼까요?」 */
function reviewNudgeHtml() {
  const v = S.review;
  if (!v?.nudge) return '';
  const { total, done } = reviewProgress(reviewRows(activeBlocks(), v.plans, v.month));
  if (!total || done >= total) return '';
  if (v.nudge === 'end') {
    const left = v.daysLeft ? `${monthNo(v.month)}월이 ${v.daysLeft}일 남았어요` : `오늘이 ${monthNo(v.month)}월 마지막 날이에요`;
    return `<div class="mr-nudge">
      <span class="mr-nudge-ico" aria-hidden="true">✎</span>
      <span class="mr-nudge-t"><b>${left}</b><small>계획을 적은 ${total}블록을 돌아볼 때입니다. 쓰고 싶은 블록만 적어도 됩니다.</small></span>
      <button type="button" class="plan-btn" data-act="review-jump">이달 돌아보기 ↓</button>
    </div>`;
  }
  const pm = monthNo(v.month);
  return `<div class="mr-nudge">
      <span class="mr-nudge-ico" aria-hidden="true">↺</span>
      <span class="mr-nudge-t"><b>${monthNo(S.month)}월 계획 전에 ${pm}월을 돌아볼까요?</b><small>${pm}월에 계획을 적은 ${total}블록 중 ${done}블록을 돌아봤어요. 「이어갈 것」은 ${monthNo(S.month)}월 칸에 바로 붙일 수 있습니다.</small></span>
      <button type="button" class="plan-btn" data-act="review-jump">${pm}월 돌아보기 ↓</button>
      <button type="button" class="plan-btn plan-btn-ghost" data-act="review-skip">이번엔 건너뛰기</button>
    </div>`;
}

/** 돌아보기 카드 — 펼침 / 한 줄로 접힘 */
function reviewHtml() {
  const v = S.review;
  if (!v || v.mode === 'none') return '';
  const m = monthNo(v.month);
  if (v.mode === 'quiet' && !S.reviewForce) {
    return `<section class="plan-card mr-quiet" id="plan-review">
      <span><b>${m}월 돌아보기</b>는 ${REVIEW_OPEN_DAY}일부터 열려요. 이달 계획과 되새김·실천 기록을 보며 성취·아쉬움을 적는 자리입니다.</span>
      <button type="button" class="plan-btn plan-btn-ghost" data-act="review-force">지금 미리 쓰기</button>
    </section>`;
  }
  const blocks = activeBlocks();
  const rows = reviewRows(blocks, v.plans, v.month);
  const { total, done } = reviewProgress(rows);
  const skipped = blocks.filter((b) => !rows.some((r) => r.block.id === b.id)).map((b) => b.keyword);
  const pct = total ? Math.round((done / total) * 100) : 0;
  const body = total ? `
    <div class="mr-prog" aria-live="polite">
      <div class="mr-prog-bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
      <span><b>${total}블록 중 ${done}블록</b> 돌아봤어요</span>
    </div>
    <ol class="mr-list">${rows.map(reviewRowHtml).join('')}</ol>
    ${skipped.length ? `<p class="mr-skip">계획을 적지 않은 블록(${skipped.map(esc).join(', ')})은 돌아볼 것이 없어 뺐습니다.</p>` : ''}`
    : `<p class="mr-skip">${m}월에는 실천계획을 적은 블록이 없어 돌아볼 것이 없습니다.</p>`;
  return `<section class="plan-card mr-card" id="plan-review">
    <h2 class="plan-card-title">${monthLabel(v.month)} 돌아보기</h2>
    <p class="plan-card-sub">그달 실천계획을 적은 블록만 모았습니다. 기록을 보고 쓰고 싶은 블록만 적어도 됩니다.</p>
    ${body}
  </section>`;
}

/** 블록 옆 그달 기록 — 되새김 · 걸린 루틴 · 프로젝트 · 반복업무 (이미 있는 기록만, 새로 입력할 것 없음) */
function evidenceHtml(blockId) {
  const v = S.review;
  const chips = [];
  if (v.reads) {
    const n = readsByBlock(v.reads, S.today, tz()).get(blockId)?.month || 0;
    chips.push(`✓ 되새김 ${n}번`);
  }
  const sum = v.activity?.summary.get(blockId);
  for (const r of sum?.routines || []) chips.push(`${r.title} ${routineLine(r)}${r.rate != null ? ` · ${r.rate}%` : ''}`);
  for (const p of sum?.projects || []) chips.push(`프로젝트 「${p.name}」 할일 ${p.doneThisMonth}개 끝냄`);
  for (const t of sum?.recurring || []) if (t.total) chips.push(`반복업무 「${t.title}」 ${t.done}/${t.total}번`);
  if (v.activity && !(sum?.routines.length || sum?.projects.length || sum?.recurring.length)) chips.push('걸린 루틴·프로젝트 없음');
  return chips.length ? `<div class="mr-ev" aria-label="그달 기록">${chips.map((c) => `<span>${esc(c)}</span>`).join('')}</div>` : '';
}

const nl2br = (t) => esc(t).replace(/\n/g, '<br>');

function reviewRowHtml({ block: b, plan }) {
  const v = S.review;
  const goal = currentGoal(S.data.goals, b.id, Number(v.month.slice(0, 4)));
  const r = parseReview(plan.result_text);
  const editing = S.reviewEdit === b.id;
  const meta = `<div class="mr-meta">
      <b class="mr-kw">${esc(b.keyword)}</b>
      ${goal ? `<span class="mr-goal"><em>올해</em> ${esc(goalOneLine(goal.goal))}</span>` : ''}
      ${plan.plan_text ? `<details class="mr-plan"${editing ? ' open' : ''}><summary>${monthNo(v.month)}월 계획 보기</summary><p>${nl2br(plan.plan_text)}</p></details>` : ''}
      ${evidenceHtml(b.id)}
    </div>`;
  const cls = { good: 'is-good', miss: 'is-miss', next: 'is-next' };
  if (editing) {
    const ph = { good: '계획대로 해낸 것, 기대보다 나아진 것', miss: '계획대로 안 된 것, 그 이유', next: '한 줄이면 충분해요' };
    const nextMonth = monthNo(shiftMonth(v.month, 1));
    return `<li class="mr-row is-editing" data-domain="${b.domain}">${meta}
      <form class="mr-res" data-form="review" data-block="${b.id}" data-month="${v.month}">
        ${REVIEW_FIELDS.map(({ key, label }) => `<label class="mr-field ${cls[key]}"><h4>${label}${key === 'next' ? ` <small>선택 · ${nextMonth}월 칸에 붙일 수 있어요</small>` : ''}</h4>
          <textarea name="${key}" rows="${key === 'next' ? 2 : 3}" placeholder="${ph[key]}">${esc(r[key])}</textarea></label>`).join('')}
        <div class="mr-acts"><button type="button" class="plan-btn plan-btn-ghost" data-act="review-cancel">취소</button><button type="submit" class="plan-btn">저장</button></div>
      </form></li>`;
  }
  if (!isReviewed(plan)) {
    return `<li class="mr-row is-blank" data-domain="${b.domain}">${meta}
      <div class="mr-res"><button type="button" class="mr-open" data-act="review-open" data-id="${b.id}">돌아보기 쓰기 <small>성취 · 아쉬움 · 이어갈 것</small></button></div></li>`;
  }
  return `<li class="mr-row is-done" data-domain="${b.domain}">${meta}
    <div class="mr-res">
      ${REVIEW_FIELDS.filter(({ key }) => r[key]).map(({ key, label }) => `<div class="mr-field ${cls[key]}"><h4>${label}</h4><p>${nl2br(r[key])}</p></div>`).join('')}
      <div class="mr-acts"><button type="button" class="plan-btn plan-btn-ghost" data-act="review-open" data-id="${b.id}">고치기</button></div>
    </div></li>`;
}

/** 지난달 「이어갈 것」 — 이번 달·앞으로 올 달 칸에서만(지난 달에 붙이는 건 어색하다) */
function carryFor(b, planText) {
  if (S.month < monthStartOf(S.today)) return [];
  const prev = S.prevPlans.find((p) => p.block_id === b.id);
  return carryLines(prev?.result_text, planText).slice(0, 3);
}

/** 빈 칸 아래 「＋ 붙이기」 — 누르면 바로 이번 달 계획에 들어간다 */
function carryButtonsHtml(b) {
  const pm = monthNo(shiftMonth(S.month, -1));
  return carryFor(b, '').map((l) => `<button type="button" class="mr-carry" data-act="carry" data-block="${b.id}" data-text="${esc(l)}">
      <small>${pm}월에서 이어갈 것</small>${esc(l)}<b>＋ 붙이기</b></button>`).join('');
}

/** 고치는 칸 안 — 누르면 입력칸에 한 줄 더한다(예시 칩과 같은 동작) */
function carryChipsHtml(b, planText) {
  const list = carryFor(b, planText);
  if (!list.length) return '';
  const pm = monthNo(shiftMonth(S.month, -1));
  return `<div class="plan-kw-ex plan-plan-ex mr-carry-ex"><span class="plan-kw-ex-l">${pm}월에서 이어갈 것 · 누르면 한 줄 더해요</span>${list.map((l) =>
    `<button type="button" class="plan-kw-chip" data-act="plan-ex" data-text="${esc(l)}">${esc(l)}</button>`).join('')}</div>`;
}

function onCarry(btn) {
  const blockId = btn.dataset.block;
  const cur = planFor(S.data.plans, blockId, S.month)?.plan_text || '';
  const next = appendPlanLine(cur, btn.dataset.text);
  const p = cleanPlan(next);
  if (!p.ok) return toast(p.message, 'warn');
  run(() => repo.savePlan(S.profile.id, { blockId, monthStart: S.month, planText: p.value }), '이번 달 계획에 붙였습니다');
}

function jumpToReview() {
  document.getElementById('plan-review')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function focusReview() {
  const f = document.querySelector('#plan-review form[data-form="review"] textarea');
  if (!f) return;
  f.focus({ preventScroll: true });
  const row = f.closest('.mr-row');
  const r = row.getBoundingClientRect();
  if (r.top < 60 || r.bottom > innerHeight) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function skipPrevReview() {
  try { localStorage.setItem(REVIEW_SKIP_KEY(shiftMonth(S.month, -1)), '1'); } catch { /* 저장소 막힘 — 이번 화면에서만 접는다 */ }
  S.review = await loadReview().catch(() => ({ mode: 'quiet', month: S.month }));
  if (S.review.nudge === 'prev') S.review = { mode: 'quiet', month: S.month, plans: S.data.plans, reads: S.reads, activity: S.activity };
  renderBody();
}

async function submitReview(form) {
  const fields = Object.fromEntries(REVIEW_FIELDS.map(({ key }) => [key, form[key].value]));
  const c = cleanReview(fields);
  if (!c.ok) return toast(c.message, 'warn');
  const blockId = form.dataset.block;
  const monthStart = form.dataset.month;
  await run(async () => {
    await repo.saveReview(S.profile.id, { blockId, monthStart, resultText: c.value });
    S.reviewEdit = null;
  }, c.value ? '돌아보기를 저장했습니다' : '돌아보기를 비웠습니다');
  if (S.reviewEdit === null) document.querySelector(`#plan-review [data-act="review-open"][data-id="${blockId}"]`)?.closest('.mr-row')?.scrollIntoView({ block: 'nearest' });
}

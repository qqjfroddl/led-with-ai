// 9블록 한 걸음씩 쓰기 · 9칸 한 번에 고치기 — 화면과 저장 (2026-12-31 소장님 승인 시안 v0.4)
// 상태는 plan.js의 S 한 벌을 같이 쓴다: S.flow(쓰는 중), S.example(예시 보기). 계산은 flowModel.js, DB는 lifeBlocksRepo.js
// 원칙: 「다음」마다 저장한다. 저장 전 글은 이 탭에 보관해 다른 메뉴에 다녀와도 남는다. 저장이 중간에 끊기면 남은 칸만 다시 저장한다
import './blockFlow.css';
import { toast } from '../../utils/toast.js';
import { confirmDialog } from '../../utils/confirm.js';
import { DOMAINS, LIMITS, currentGoal, planFor, shiftMonth } from '../../utils/lifeBlocks.js';
import * as repo from '../../services/lifeBlocksRepo.js';
import { suggestCells } from '../blockAi/blockAi.js';
import { STEPS, PEOPLE, cellsFrom, cellsForStep, areasForStep, countFilled, nextStep, valueOf, changesFrom, copyable, applyPick, aiFresh, keywordChips, askText } from './flowModel.js';

const DRAFT_KEY = 'led-v2-flow-draft';
const HINTS = { keyword: '', meaning: '되고 싶은 모습이나 이유를 한 줄로 적습니다. 막히면 AI 추천을 눌러 보세요.', goal: '한 줄에 하나씩 적습니다.', plan: '언제, 얼마나 할지 적으면 하기 쉽습니다.' };
const SAVED_NEXT = ['이제 이 단어가 나에게 왜 중요한지 한 줄씩 적습니다.', '이제 올해 이루고 싶은 것을 적습니다.', '이제 이번 달에 할 일만 남았습니다.'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lines = (t) => esc(t).replace(/\n/g, '<br>');
const cellsOf = (S) => cellsFrom(S.data, { year: S.year, month: S.month, prevPlans: S.prevPlans });
const keyOf = (S) => STEPS[S.flow.step].key;
const monthNo = (S) => Number(S.month.slice(5, 7));

// 작년 목표·지난달 계획 복사 — 지도 화면(저장까지)과 쓰는 중 화면(칸에만 넣기)이 같은 목록을 쓴다
export const COPY_LABEL = { goal: '작년 목표 복사하기', plan: '지난달 계획 복사하기' };
export const copyList = (S, key) => copyable(cellsOf(S), key, { year: S.year, month: S.month, today: S.today, draft: S.flow?.draft });
/** 키워드가 있는 칸에 그해 목표가 다 있나 — 복사 단추가 말없이 사라지지 않게 알려 준다 */
export const goalsFull = (S) => { const c = cellsOf(S).filter((x) => x.id); return c.length > 0 && c.every((x) => x.goal.trim()); };
const flowCopyBtn = (S) => (COPY_LABEL[keyOf(S)] && copyList(S, keyOf(S)).length
  ? `<button type="button" class="plan-btn plan-btn-ghost bf-copy" data-act="fl-copy">${COPY_LABEL[keyOf(S)]}</button>` : '');

/** 예시 보기 상태(누구·무엇·누른 칸·전체 창) */
export const newExample = () => ({ who: 'work', lay: 0, pick: -1, sheet: false });
const newFlow = (view, step, area = 0) => ({ view, step, area, draft: {}, created: [], ai: {}, open: null, loading: null, aiError: null });

// ━━━━━━━━━━━━━━━━ 쓰던 글 보관 (이 탭에서만, 본인 것만)
function keep(S) {
  try {
    const f = S.flow;
    if (!f || !Object.keys(f.draft).length) { sessionStorage.removeItem(DRAFT_KEY); return; }
    const { view, step, area, draft, created } = f;
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ user: S.profile.id, year: S.year, month: S.month, who: S.example.who, view, step, area, draft, created }));
  } catch { /* 저장소 막힘 — 이 화면을 떠나지 않으면 글은 남아 있다 */ }
}

/** 화면을 새로 열 때 — 저장하지 않은 글이 있으면 쓰던 자리로 */
export function restoreFlow(S) {
  let v = null;
  try { v = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); } catch { /* 없던 것으로 */ }
  if (!v) return;
  if (v.user !== S.profile.id) { try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* 무시 */ } return; } // 앞사람 글은 보이지 않게 지운다
  S.year = v.year; S.month = v.month; S.example.who = v.who;
  S.flow = { ...newFlow(v.view, v.step, v.area), draft: v.draft, created: v.created || [] };
}

// ━━━━━━━━━━━━━━━━ 그리기
const seg = (S) => `<div class="bf-seg" role="group" aria-label="예시 고르기">${Object.entries(PEOPLE).map(([k, p]) =>
  `<button type="button" data-act="fl-who" data-v="${k}" aria-pressed="${S.example.who === k}">${p.tab}</button>`).join('')}</div>`;
const layTabs = (S) => `<div class="bf-lay" role="group" aria-label="무엇을 볼까요">${STEPS.map((s, i) =>
  `<button type="button" data-act="fl-lay" data-v="${i}" aria-pressed="${S.example.lay === i}">${s.label}</button>`).join('')}</div>`;

/** 폰용 작은 9칸 — pickable이면 눌러서 자세히 */
function smallGrid(rows, lay, { pick = -1, pickable = false, dimArea = null } = {}) {
  const key = STEPS[lay].key;
  return `<div class="bf-g9">${DOMAINS.map((d, a) => `<div class="bf-gh${dimArea !== null && dimArea !== a ? ' is-dim' : ''}" data-domain="${d.key}">${d.label}</div>
    ${[0, 1, 2].map((k) => {
      const i = a * 3 + k; const c = rows[i];
      const inner = `<b>${esc(c.keyword) || '비어 있음'}</b>${lay && c[key] ? `<span>${lines(c[key])}</span>` : ''}`;
      const cls = `bf-gc${pick === i ? ' is-sel' : ''}${dimArea !== null && dimArea !== a ? ' is-dim' : ''}${c.keyword ? '' : ' is-none'}`;
      return pickable ? `<button type="button" class="${cls}" data-domain="${d.key}" data-act="fl-pick" data-i="${i}" aria-pressed="${pick === i}">${inner}</button>` : `<div class="${cls}" data-domain="${d.key}">${inner}</div>`;
    }).join('')}`).join('')}</div>`;
}

/** 넓은 화면용 9칸 — 네 가지를 한 칸에 */
const fullGrid = (rows) => `<div class="bf-full">${DOMAINS.map((d, a) => `<div class="bf-gh" data-domain="${d.key}">${d.label}</div>
  ${[0, 1, 2].map((k) => { const c = rows[a * 3 + k]; return `<div class="bf-fc${c.keyword ? '' : ' is-none'}" data-domain="${d.key}"><b>${esc(c.keyword) || '비어 있음'}</b>
    ${c.meaning ? `<span>${esc(c.meaning)}</span>` : ''}${c.goal ? `<p><i>올해</i>${lines(c.goal)}</p>` : ''}${c.plan ? `<p><i>이번 달</i>${lines(c.plan)}</p>` : ''}</div>`; }).join('')}`).join('')}</div>`;

function pickedHtml(S) {
  const c = PEOPLE[S.example.who].cells[S.example.pick];
  if (!c) return '';
  return `<div class="bf-det" data-domain="${DOMAINS[Math.floor(S.example.pick / 3)].key}" aria-live="polite"><b>${esc(c.keyword)}</b><p>${esc(c.meaning)}</p><p><i>올해</i>${esc(c.goal)}</p><p><i>이번 달</i>${esc(c.plan)}</p></div>`;
}

const exampleHtml = (S) => `${layTabs(S)}${smallGrid(PEOPLE[S.example.who].cells, S.example.lay, { pick: S.example.pick, pickable: true })}${fullGrid(PEOPLE[S.example.who].cells)}`;

/** 처음 온 사람 — 완성된 예시부터 보여 준다 */
export function introHtml(S) {
  return `<section class="plan-card bf bf-intro">
    <div class="bf-hero"><h2 id="bf-title" tabindex="-1">내가 오래 마음 쓸 9가지를 정합니다</h2>
      <p>세 영역에 세 칸씩입니다. 먼저 다른 사람의 9칸을 보세요.</p>${seg(S)}</div>
    ${exampleHtml(S)}
    ${S.legacyGoals ? '<p class="bf-note">예전에 쓴 연간 목표는 올해 목표를 적을 때 옆에 보여 드립니다. 지워지지 않습니다.</p>' : ''}
    <div class="bf-foot">${pickedHtml(S)}<div class="bf-acts"><button type="button" class="plan-btn bf-btn bf-wide" data-act="fl-begin">나도 써 보기</button></div></div>
  </section>`;
}

const progress = (step) => `<ol class="bf-prog" aria-label="네 걸음 가운데 ${step + 1}걸음">${STEPS.map((s, i) =>
  `<li class="${i === step ? 'is-on' : i < step ? 'is-done' : ''}"${i === step ? ' aria-current="step"' : ''}>${i + 1} ${s.label}</li>`).join('')}</ol>`;

const chipRow = (label, list, i) => (list.length ? `<div class="plan-kw-ex bf-chips"><span class="plan-kw-ex-l">${label}</span>${list.map((l) =>
  `<button type="button" class="plan-kw-chip" data-act="fl-add" data-i="${i}" data-v="${esc(l)}">${esc(l)}</button>`).join('')}</div>` : '');

function fieldHtml(S, c) {
  const f = S.flow; const key = keyOf(S); const v = valueOf(c, key, f.draft);
  if (key === 'keyword') {
    return `<div class="bf-in"><input data-bf data-i="${c.i}" value="${esc(v)}" maxlength="${LIMITS.keyword}" placeholder="${['첫', '두', '세'][c.position - 1]} 번째" aria-label="${DOMAINS[c.area].label} ${c.position}번째 키워드" autocomplete="off" enterkeyhint="next"></div>`;
  }
  const above = key === 'goal' ? c.meaning : key === 'plan' ? c.monthGoal : '';
  const has = (l) => v.split('\n').map((x) => x.trim()).includes(l);
  const extra = key === 'goal' ? chipRow(`${S.year - 1}년 목표에서 가져오기`, c.lastGoal.split('\n').filter((l) => l && !has(l)), c.i)
    : key === 'plan' ? chipRow('지난달에서 이어갈 것', (S.carryLines?.(c.id, v) || []), c.i) : '';
  return `<div class="bf-in"><div class="bf-row"><label for="bf-f${c.i}">${esc(c.keyword)}</label>
      <button type="button" class="plan-ai-btn" data-act="fl-ai" data-i="${c.i}" aria-controls="bf-ai${c.i}" aria-expanded="${f.open === `${key}:${c.i}`}" aria-label="${esc(c.keyword)} AI 추천"><i data-lucide="sparkles" aria-hidden="true"></i>AI 추천</button></div>
    ${above ? `<div class="bf-above">${key === 'plan' ? '<i>올해</i>' : ''}${lines(above)}</div>` : ''}
    <textarea id="bf-f${c.i}" data-bf data-i="${c.i}" rows="${key === 'meaning' ? 1 : 2}" maxlength="${LIMITS[key]}">${esc(v)}</textarea>
    ${extra}<div id="bf-ai${c.i}" class="bf-ai" aria-live="polite">${aiHtml(S, c)}</div></div>`;
}

function aiHtml(S, c) {
  const f = S.flow; const key = keyOf(S); const k = `${key}:${c.i}`;
  if (f.open !== k) return '';
  if (f.loading === k) return '<p class="bf-ai-wait">문장을 고르는 중…</p>';
  if (f.aiError?.k === k) return `<p class="bf-ai-wait">${esc(f.aiError.message)}</p>`;
  const e = f.ai[k];
  if (!e) return '';
  const v = valueOf(c, key, f.draft); const has = v.split('\n').map((x) => x.replace(/^[\s·•\-*]+/, '').trim());
  const picks = e.res.items?.length ? e.res.items : e.res.suggestions.map((line) => ({ line, replaces: '' }));
  const how = key === 'plan' ? (e.res.items?.some((x) => x.replaces) ? '누르면 그 줄을 바꾸거나 새 줄로 더합니다' : '누르면 한 줄씩 더해집니다') : key === 'goal' ? '누르면 한 줄씩 쌓이고, 다시 누르면 빠집니다' : '골라서 내 말로 고쳐 쓰세요';
  return `${e.res.feedback ? `<p class="plan-ai-feedback"><b>AI 한마디</b> ${esc(e.res.feedback)}</p>` : ''}
    ${picks.map((x, n) => `<button type="button" class="plan-ai-pick" data-act="fl-aipick" data-i="${c.i}" data-n="${n}" aria-pressed="${has.includes(x.line)}">${x.replaces ? `<small class="plan-ai-was">「${esc(x.replaces)}」 →</small> ` : ''}${esc(x.line)}</button>`).join('')}
    <p class="bf-ai-how">${how} <button type="button" class="plan-link" data-act="fl-aimore" data-i="${c.i}">다른 후보</button></p>`;
}

function chipsHtml(S, area, cells) {
  const list = keywordChips(area, S.example.who, cells.map((c) => valueOf(c, 'keyword', S.flow.draft)));
  return `<div class="plan-kw-ex bf-chips" data-domain="${DOMAINS[area].key}"><span class="plan-kw-ex-l">눌러서 넣기</span>${list.map((w) =>
    `<button type="button" class="plan-kw-chip" data-act="fl-chip" data-area="${area}" data-v="${esc(w)}">${esc(w)}</button>`).join('')}</div>`;
}

const sheetHtml = (S) => `<dialog class="bf-sheet" id="bf-sheet" aria-label="완성된 9칸"><div class="bf-row"><h2>완성된 9칸</h2><button type="button" class="plan-btn plan-btn-ghost" data-act="fl-shut">닫기</button></div>
  ${seg(S)}${exampleHtml(S)}${pickedHtml(S)}</dialog>`;

function stepHtml(S, cells) {
  const { step, area } = S.flow; const key = STEPS[step].key; const d = DOMAINS[area]; const p = PEOPLE[S.example.who];
  const last = areasForStep(cells, step).at(-1) === area;
  const old = step === 2 && S.legacyGoals?.[d.key];
  return `<div class="bf-two">
    <aside class="plan-card bf-left"><h3>완성된 예시</h3>${seg(S)}${smallGrid(p.cells, step, { dimArea: area })}</aside>
    <form class="plan-card bf" data-form="flow" data-domain="${d.key}" novalidate>
      ${progress(step)}
      <div class="bf-ask"><span class="bf-dm">${d.label}</span><h2 id="bf-title" tabindex="-1">${esc(askText(step, area, { who: S.example.who, year: S.year, month: S.month }))}</h2>${HINTS[key] ? `<p>${HINTS[key]}</p>` : ''}${flowCopyBtn(S)}</div>
      <div class="bf-eb"><div class="bf-row"><b>${p.name}은</b><button type="button" class="plan-link" data-act="fl-sheet">9칸 전체</button></div>
        <ul>${p.cells.slice(area * 3, area * 3 + 3).map((c) => `<li><b>${esc(c.keyword)}</b>${step ? ` ${esc(c[key])}` : ''}</li>`).join('')}</ul></div>
      ${old ? `<div class="bf-old"><b>예전에 쓴 ${S.year}년 목표</b><p>${lines(old)}</p></div>` : ''}
      ${cellsForStep(cells, step, area).map((c) => fieldHtml(S, c)).join('')}
      ${step ? '' : chipsHtml(S, area, cells)}
      <div class="bf-foot"><div class="bf-acts"><button type="button" class="bf-later" data-act="fl-stop">오늘은 여기까지</button>
        <button type="button" class="plan-btn plan-btn-ghost bf-btn" data-act="fl-back">이전</button>
        <button type="submit" class="plan-btn bf-btn">${last ? `${step + 1}걸음 마치기` : '다음'}</button></div></div>
    </form></div>${sheetHtml(S)}`;
}

function doneHtml(S, cells) {
  const { step } = S.flow;
  return `<section class="plan-card bf">${progress(step)}
    <div class="bf-hero"><h2 id="bf-title" tabindex="-1">${STEPS[step].label} ${countFilled(cells, step)}칸을 저장했습니다</h2><p>${SAVED_NEXT[step]}</p></div>
    ${smallGrid(cells, step)}${fullGrid(cells)}
    <div class="bf-foot"><div class="bf-acts"><button type="button" class="bf-later" data-act="fl-stop">오늘은 여기까지</button><button type="button" class="plan-btn bf-btn" data-act="fl-next">${STEPS[step + 1].label} 쓰기</button></div></div>
  </section>`;
}

const editTitle = (S) => [`키워드 고치기`, `의미 고치기`, `${S.year}년 목표 고치기`, `${monthNo(S)}월 실천계획 고치기`][S.flow.step];
function editHtml(S, cells) {
  const { step } = S.flow;
  return `<form class="plan-card bf bf-edit" data-form="flow" novalidate>
    <div class="bf-row"><div class="bf-hero"><h2 id="bf-title" tabindex="-1">${editTitle(S)}</h2><p>9칸을 한 번에 고칩니다. 저장은 한 번입니다.</p>${flowCopyBtn(S)}</div><button type="button" class="plan-link" data-act="fl-sheet">예시 9칸</button></div>
    ${areasForStep(cells, step).map((a) => `<section class="bf-area" data-domain="${DOMAINS[a].key}"><h3 class="bf-dm">${DOMAINS[a].label}</h3>
      <div class="bf-cols">${cellsForStep(cells, step, a).map((c) => fieldHtml(S, c)).join('')}</div>${step ? '' : chipsHtml(S, a, cells)}</section>`).join('')}
    <div class="bf-foot"><div class="bf-acts"><span class="bf-sp"></span><button type="button" class="plan-btn plan-btn-ghost bf-btn" data-act="fl-cancel">취소</button><button type="submit" class="plan-btn bf-btn">저장</button></div></div>
  </form>${sheetHtml(S)}`;
}

/** 쓰는 중 화면. 보여 줄 칸이 없는 걸음이면(다른 기기에서 블록을 내려놓음) 키워드부터 */
export function flowHtml(S) {
  const cells = cellsOf(S); const f = S.flow;
  const areas = areasForStep(cells, f.step);
  if (!areas.length) { f.step = 0; f.view = 'step'; f.area = 0; } else if (!areas.includes(f.area)) f.area = areas[0];
  return ({ step: stepHtml, done: doneHtml, edit: editHtml })[f.view](S, cells);
}

/** 지도 화면 위 「이어서 쓰기」 — 지난 해·지난 달을 보고 있을 때는 내지 않는다 */
export function resumeHtml(S, thisMonth) {
  if (S.month < thisMonth || S.year < Number(thisMonth.slice(0, 4))) return '';
  const ahead = Number(S.month.slice(0, 4)) < S.year; // 새해 목표를 미리 쓰는 중 — 올해 12월 계획은 세지 않는다
  const n = nextStep(cellsOf(S).map((c) => (ahead ? { ...c, plan: '' } : c)));
  if (n === null) return '';
  const what = [`키워드`, `의미`, `${S.year}년 목표`, `${ahead ? 1 : monthNo(S)}월 실천계획`][n];
  const go = (cls) => `<button type="button" class="plan-btn${cls}" data-act="fl-resume" data-v="${n}">이어서 쓰기</button>`;
  const key = STEPS[n].key;
  if (COPY_LABEL[key] && !(ahead && key === 'plan') && copyList(S, key).length) {
    return `<section class="plan-card bf-go"><p>다음은 <b>${what}</b>입니다. ${key === 'goal' ? '작년 목표를' : '지난달 계획을'} 복사한 뒤 달라진 것만 고치면 됩니다.</p>
      <div class="bf-heads"><button type="button" class="plan-btn" data-act="copy-last" data-kind="${key}">${COPY_LABEL[key]}</button>${go(' plan-btn-ghost')}</div></section>`;
  }
  return `<section class="plan-card bf-go"><p>다음은 <b>${what}</b>입니다. 한 영역씩 차례로 적습니다.</p>${go('')}</section>`;
}

// ━━━━━━━━━━━━━━━━ 저장
const putRow = (list, row) => { const at = list.findIndex((x) => x.id === row.id); if (at >= 0) list[at] = row; else list.push(row); };

async function applyOp(S, op) {
  const uid = S.profile.id; const D = S.data;
  const b = D.blocks.find((x) => x.status === 'active' && x.domain === op.cell.domain && x.position === op.cell.position);
  if (op.type === 'release') { await repo.releaseBlock(uid, b.id); b.status = 'released'; return; }
  if (op.key === 'keyword') {
    if (b) return putRow(D.blocks, await repo.updateBlock(uid, b.id, { keyword: op.value, meaning: b.meaning }));
    const row = await repo.createBlock(uid, { domain: op.cell.domain, position: op.cell.position, keyword: op.value, meaning: null });
    D.blocks.push(row); S.flow.created.push(row.id);
    return;
  }
  const value = op.type === 'clear' ? null : op.value;
  if (op.key === 'meaning') return putRow(D.blocks, await repo.updateBlock(uid, b.id, { keyword: b.keyword, meaning: value }));
  if (op.key === 'goal') {
    const g = currentGoal(D.goals, b.id, S.year);
    // 적어 둔 목표를 지우면 없애지 않고 「바꿈」 기록으로 남긴다(한 칸 고치기와 같은 원칙)
    if (value === null) { await repo.closeGoal(uid, g, 'dropped', null); g.status = 'dropped'; g.finished_at = new Date().toISOString(); return; }
    return putRow(D.goals, g ? await repo.editGoal(uid, g.id, value) : await repo.createGoal(uid, { blockId: b.id, year: S.year, goal: value }));
  }
  const saved = await repo.savePlan(uid, { blockId: b.id, monthStart: S.month, planText: value });
  if (value !== null) return putRow(D.plans, saved);
  const p = planFor(D.plans, b.id, S.month);
  if (p) p.plan_text = null;
}

/** 쓰던 글을 모두 저장한다. 바뀐 칸 수, 못 했으면 null(글은 그대로 남는다) */
async function save(ctx) {
  const { S } = ctx; const f = S.flow;
  const { ops, error, key, i } = changesFrom(cellsOf(S), f.draft, f.created);
  if (error) {
    const step = STEPS.findIndex((s) => s.key === key);
    if (f.view === 'step' && (f.step !== step || f.area !== Math.floor(i / 3))) { f.step = step; f.area = Math.floor(i / 3); ctx.render(); }
    toast(error, 'warn', { duration: 6000 });
    fieldOf(i)?.focus();
    return null;
  }
  ctx.busy(true);
  const same = new Set(Object.keys(f.draft)); for (const o of ops) same.delete(`${o.key}:${o.i}`);
  for (const k of same) delete f.draft[k]; // 저장된 글과 같은 것
  try {
    for (const op of ops) {
      await applyOp(S, op);
      const k = `${op.key}:${op.i}`;
      if (f.draft[k] === op.raw) delete f.draft[k];
    }
    return new Set(ops.map((o) => o.i)).size;
  } catch (e) {
    console.error('[blockFlow] 저장', e);
    toast(`${ctx.errorMessage(e)} 쓰던 글은 그대로 있습니다.`, 'error');
    try { S.data = await repo.loadPlanData(S.profile.id, { year: S.year, monthStart: S.month }); } catch { /* 연결이 끊김 — 가진 자료로 계속 */ }
    ctx.render();
    return null;
  } finally {
    ctx.busy(false);
    keep(S);
  }
}

// ━━━━━━━━━━━━━━━━ 움직이기
const fieldOf = (i) => document.querySelector(`#plan-body [data-bf][data-i="${i}"]`);

function show(ctx) {
  const { S } = ctx;
  if (S.flow) { S.flow.open = null; S.flow.aiError = null; }
  S.example.pick = -1; S.example.sheet = false;
  keep(S);
  ctx.render();
  document.getElementById('plan-body')?.scrollIntoView({ block: 'start' });
  document.getElementById('bf-title')?.focus({ preventScroll: true });
}

async function leave(ctx, message, type = 'success') {
  const { S } = ctx; const from = S.flow;
  S.flow = null; S.example.lay = 0;
  keep(S);
  if (message) toast(message, type);
  await ctx.reload();
  const card = from.view === 'edit' ? ['plan-map-card', 'plan-map-card', 'plan-goals', 'plan-month'][from.step] : 'plan-body';
  document.getElementById(card)?.scrollIntoView({ block: 'start' });
}

/** 걸음 시작. 내년 목표를 미리 썼으면 이번 달 계획은 그해 1월로 넘어간다 */
async function go(ctx, step) {
  const { S } = ctx;
  if (step === 3 && Number(S.month.slice(0, 4)) < S.year) {
    ctx.busy(true);
    try {
      const month = `${S.year}-01-01`;
      S.data = await repo.loadPlanData(S.profile.id, { year: S.year, monthStart: month });
      S.month = month;
      S.prevPlans = await repo.loadMonthPlans(S.profile.id, shiftMonth(month, -1)).catch(() => []); // 「지난달」도 같이 넘어간다
    } catch (e) { toast(ctx.errorMessage(e).replace('저장하지', '불러오지'), 'error'); return; } finally { ctx.busy(false); }
  }
  const f = S.flow || (S.flow = newFlow('step', step));
  f.view = 'step'; f.step = step; f.area = areasForStep(cellsOf(S), step)[0] ?? 0;
  show(ctx);
}

export async function submitFlow(ctx) {
  const { S } = ctx; const f = S.flow;
  if (!f) return;
  if (f.view === 'edit') {
    const n = await save(ctx);
    if (n === null) return;
    return leave(ctx, n ? `${n}칸을 저장했습니다` : '바뀐 것이 없습니다', n ? 'success' : 'info');
  }
  if (await save(ctx) === null) return;
  const cells = cellsOf(S); const areas = areasForStep(cells, f.step); const at = areas.indexOf(f.area);
  if (at < areas.length - 1) { f.area = areas[at + 1]; return show(ctx); }
  if (f.step === 0 && !countFilled(cells, 0)) { ctx.render(); return toast('먼저 단어를 하나 적어 주세요', 'warn'); }
  if (f.step === 3) return leave(ctx, '저장했습니다. 언제든 고칠 수 있습니다');
  f.view = 'done';
  show(ctx);
}

/** data-act="fl-…" 누르기 */
export async function onFlowClick(t, ctx) {
  const { S } = ctx; const act = t.dataset.act; const f = S.flow; const v = t.dataset.v; const i = Number(t.dataset.i);
  if (act === 'fl-who') { S.example.who = v; S.example.pick = -1; return redraw(ctx, t); }
  if (act === 'fl-lay') { S.example.lay = Number(v); return redraw(ctx, t); }
  if (act === 'fl-pick') { S.example.pick = S.example.pick === i ? -1 : i; return redraw(ctx, t); }
  if (act === 'fl-sheet') { S.example.sheet = true; S.example.lay = f.step; return ctx.render(); }
  if (act === 'fl-shut') return document.getElementById('bf-sheet')?.close();
  if (act === 'fl-begin') return go(ctx, 0);
  if (act === 'fl-resume') return go(ctx, Number(v));
  if (act === 'fl-edit') { S.flow = newFlow('edit', Number(v)); return show(ctx); }
  if (!f) return;
  if (act === 'fl-next') return go(ctx, f.step + 1);
  if (act === 'fl-back') {
    const cells = cellsOf(S); const areas = areasForStep(cells, f.step); const at = areas.indexOf(f.area);
    if (at > 0) f.area = areas[at - 1];
    else if (f.step) { f.step -= 1; f.area = areasForStep(cells, f.step).at(-1); }
    else if (!Object.values(f.draft).some((x) => x.trim())) return leave(ctx);
    else { if (await save(ctx) === null) return; return leave(ctx, '여기까지 저장했습니다'); }
    return show(ctx);
  }
  if (act === 'fl-stop') { const n = await save(ctx); return n === null ? undefined : leave(ctx, cellsOf(S).some((c) => c.id) ? '여기까지 저장했습니다' : ''); }
  if (act === 'fl-cancel') {
    const c = changesFrom(cellsOf(S), f.draft, f.created);
    if ((c.error || c.ops.length) && !(await confirmDialog('고친 글을 저장하지 않고 나갈까요?', { confirmText: '저장 안 함', danger: true }))) return;
    f.draft = {};
    return leave(ctx);
  }
  if (act === 'fl-chip') {
    const cell = cellsOf(S).filter((c) => c.area === Number(t.dataset.area)).find((c) => !valueOf(c, 'keyword', f.draft).trim());
    if (!cell) return toast('세 칸이 다 찼습니다. 한 칸을 비우고 골라 주세요', 'warn');
    setValue(S, cell.i, v);
    return redraw(ctx, t);
  }
  if (act === 'fl-copy') { // 칸에만 넣는다 — 저장은 「다음」·「저장」에서
    const list = copyList(S, keyOf(S));
    for (const c of list) setValue(S, c.i, c.value);
    ctx.render();
    document.getElementById('bf-title')?.focus({ preventScroll: true });
    return toast(`${list.length}칸에 넣었습니다. 고친 뒤 ${f.view === 'edit' ? '「저장」을' : '「다음」을'} 누르면 저장됩니다`, 'success');
  }
  if (act === 'fl-add') { setValue(S, i, applyPick({ kind: 'plan', value: current(S, i), text: v })); return redraw(ctx, t); }
  if (act === 'fl-ai') return askAi(ctx, i);
  if (act === 'fl-aimore') return askAi(ctx, i, true);
  if (act === 'fl-aipick') {
    const key = keyOf(S); const e = f.ai[`${key}:${i}`];
    const picks = e.res.items?.length ? e.res.items : e.res.suggestions.map((line) => ({ line }));
    const x = picks[Number(t.dataset.n)];
    const value = applyPick({ kind: key, value: current(S, i), text: x.line, replaces: x.replaces, offered: picks.map((p) => p.line) });
    e.after = value;
    setValue(S, i, value);
    fieldOf(i).value = value;
    drawAi(S, i);
    document.querySelector(`#bf-ai${i} [data-n="${t.dataset.n}"]`)?.focus({ preventScroll: true });
  }
}

const current = (S, i) => valueOf(cellsOf(S)[i], keyOf(S), S.flow.draft);
function setValue(S, i, value) { S.flow.draft[`${keyOf(S)}:${i}`] = value; keep(S); }

/** 다시 그리고, 누른 단추에 초점을 돌려준다(그려진 뒤 없어진 단추면 그대로) */
function redraw(ctx, t) {
  const sel = ['act', 'v', 'i', 'area'].filter((k) => t.dataset[k] !== undefined).map((k) => `[data-${k}="${CSS.escape(t.dataset[k])}"]`).join('');
  const inSheet = !!t.closest('dialog');
  ctx.render();
  const again = [...document.querySelectorAll(`#plan-body ${inSheet ? '#bf-sheet ' : ''}${sel}`)].find((x) => x.offsetParent);
  again?.focus({ preventScroll: true });
}

/** 그린 뒤 — 예시 전체 창이 열려 있던 상태면 다시 연다 */
export function afterFlowRender(S) {
  const d = document.getElementById('bf-sheet');
  if (!d) return;
  d.addEventListener('close', () => { S.example.sheet = false; S.example.pick = -1; });
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  if (S.example.sheet) d.showModal();
}

export function onFlowInput(e, S) {
  const f = e.target.closest?.('[data-bf]');
  if (f && S.flow) setValue(S, Number(f.dataset.i), f.value);
}

/** 키워드 칸에서 엔터 = 다음 칸, 마지막 칸이면 「다음」. 한글을 조합하는 중에는 넘기지 않는다 */
export function onFlowKey(e) {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || !e.target.matches?.('input[data-bf]')) return;
  e.preventDefault();
  const all = [...e.target.form.querySelectorAll('input[data-bf]')];
  const next = all[all.indexOf(e.target) + 1];
  if (next) next.focus(); else e.target.form.requestSubmit();
}

// ━━━━━━━━━━━━━━━━ AI 추천 — 한 영역 세 칸을 한 번에 받아 두고 하루 횟수는 한 번만 쓴다
function drawAi(S, only = null) {
  for (const c of cellsOf(S)) {
    if (only !== null && c.i !== only) continue;
    const host = document.getElementById(`bf-ai${c.i}`);
    if (!host) continue;
    host.innerHTML = aiHtml(S, c);
    document.querySelector(`#plan-body [data-act="fl-ai"][data-i="${c.i}"]`)?.setAttribute('aria-expanded', String(S.flow.open === `${keyOf(S)}:${c.i}`));
  }
}

async function askAi(ctx, i, again = false) {
  const { S } = ctx; const f = S.flow; const step = f.step; const key = keyOf(S); const k = `${key}:${i}`;
  if (f.loading) return;
  if (f.open === k && !again && !f.aiError) { f.open = null; return drawAi(S); }
  f.open = k; f.aiError = null;
  if (!again && aiFresh(f.ai[k], current(S, i))) return drawAi(S);
  const cells = cellsOf(S); const me = cells[i];
  const ask = again ? [me] : [me, ...cellsForStep(cells, step, me.area).filter((c) => c.i !== i && !aiFresh(f.ai[`${key}:${c.i}`], valueOf(c, key, f.draft)))];
  const seen = ask.map((c) => valueOf(c, key, f.draft));
  f.loading = k;
  drawAi(S);
  const r = await suggestCells({ kind: key, year: S.year, month: `${S.month.slice(0, 4)}년 ${monthNo(S)}월`, // 「다른 후보」도 써 둔 글 기준으로
    cells: ask.map((c, n) => ({ domain: c.domain, keyword: c.keyword, meaning: c.meaning, goal: c.monthGoal, draft: seen[n].trim() })) });
  f.loading = null;
  if (S.flow !== f) return; // 그 사이 화면을 나갔다
  if (r.ok) ask.forEach((c, n) => { if (r.results[n]) f.ai[`${key}:${c.i}`] = { seen: seen[n], after: null, res: r.results[n] }; });
  if (!r.ok || !r.results[0]) f.aiError = { k, message: r.ok ? '이 칸은 추천을 만들지 못했습니다. 다시 눌러 주세요.' : r.message };
  if (f.step === step && f.view !== 'done') drawAi(S);
}

// 집중 타이머 시연 화면 (2026-11-29, 장준식) — 하네스 ?page=timer 전용. 앱 번들에는 들어가지 않는다.
// 가짜 할일 3개·루틴 2개로 위젯·▶ 버튼·누적 배지를 보여 준다. 실제 오늘 화면 연결 모양의 축소판이다.
// 시연 도구: 시계를 앞으로 감는다(세션 저장 → 새로고침해도 감은 시간이 유지돼 「이어 가기」를 확인할 수 있다).
import {
  initFocusTimer, mountWidget, spentBadgeHtml, playButtonHtml, refreshNow, getDayTotal, formatMinutes,
} from './index.js';
import { esc } from './timerWidget.js';
import { createLocalStore } from './timerStore.js';

const OFFSET_KEY = 'ft-demo-offset';
const DONE_KEY = 'ft-demo-done';

const TODOS = [
  { kind: 'todo', id: 't1', title: '분기 보고서 초안 <b>굵게</b>', note: '마감 오늘' },
  { kind: 'todo', id: 't2', title: '고객사 제안 메일 회신', note: '' },
  { kind: 'todo', id: 't3', title: '영어 강의 1강 듣고 핵심 문장 세 개 정리하기 — 긴 제목 줄바꿈 확인용', note: '프로젝트' },
];
const ROUTINES = [
  { kind: 'routine', id: 'r1', title: '아침 독서', minutes: 15 },
  { kind: 'routine', id: 'r2', title: '스트레칭', minutes: 5 },
];

const ss = {
  get(k, d) { try { const v = sessionStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* 무시 */ } },
};
let offset = ss.get(OFFSET_KEY, 0);
const done = new Set(ss.get(DONE_KEY, []));

function rowHtml(t) {
  const isDone = done.has(t.id);
  return `<li class="demo-row${isDone ? ' is-done' : ''}" data-row="${t.kind}:${t.id}">
      <span class="demo-check" aria-hidden="true">${isDone ? '✓' : ''}</span>
      <span class="demo-title">${esc(t.title)}</span>
      <span class="demo-badge" data-badge-slot="${t.kind}:${t.id}">${spentBadgeHtml(t.kind, t.id)}</span>
      ${t.note ? `<span class="demo-note">${esc(t.note)}</span>` : ''}
      ${isDone ? '' : playButtonHtml(t, { minutes: t.minutes })}
    </li>`;
}

function redrawLists() {
  document.getElementById('demo-todos').innerHTML = TODOS.map(rowHtml).join('');
  document.getElementById('demo-routines').innerHTML = ROUTINES.map(rowHtml).join('');
  const total = document.getElementById('demo-total');
  if (total) total.textContent = formatMinutes(getDayTotal());
}

export async function renderDemo() {
  const html = `
  <style>
    .demo { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr) minmax(0, 340px); align-items: start; word-break: keep-all; }
    @media (max-width: 768px) { .demo { grid-template-columns: minmax(0, 1fr); } }
    .demo-card { background: var(--t-surface); border: 1px solid var(--t-line); border-radius: var(--t-radius-lg); padding: 1.1rem; box-shadow: var(--t-shadow); color: var(--t-text); }
    .demo-card h2 { margin: 0 0 .75rem; font-size: 1rem; }
    .demo-card h3 { margin: 1rem 0 .4rem; font-size: .8rem; color: var(--t-muted); }
    .demo-list { list-style: none; margin: 0; padding: 0; }
    .demo-row { display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 4px 0; border-bottom: 1px solid var(--t-line); }
    .demo-row:last-child { border-bottom: 0; }
    .demo-check { width: 20px; height: 20px; flex: none; border: 1.5px solid var(--t-line2); border-radius: var(--t-radius-check); display: inline-flex; align-items: center; justify-content: center; font-size: 12px; color: var(--t-on-accent); }
    .demo-row.is-done .demo-check { background: var(--t-success); border-color: var(--t-success); }
    .demo-row.is-done .demo-title { color: var(--t-muted); text-decoration: line-through; }
    .demo-title { flex: 1 1 auto; min-width: 0; font-size: .92rem; }
    .demo-note { font-size: .72rem; color: var(--t-muted); white-space: nowrap; }
    .demo-badge:empty { display: none; }
    .demo-tools { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 12px; padding: 10px; border: 1px dashed var(--t-warn-line); border-radius: 10px; background: var(--t-warn-soft); font-size: .78rem; color: var(--t-warn); }
    .demo-tools button { min-height: 32px; padding: 0 10px; border: 1px solid var(--t-warn-line); border-radius: 999px; background: var(--t-surface); color: var(--t-text); font: inherit; cursor: pointer; }
    .demo-spacer { height: 140vh; padding: 40px 8px 0; text-align: center; color: var(--t-muted2); font-size: .8rem; }
    .demo-tabbar { position: fixed; left: 0; right: 0; bottom: 0; height: 64px; padding-bottom: env(safe-area-inset-bottom); display: none; align-items: center; justify-content: space-around; background: var(--t-surface); border-top: 1px solid var(--t-line); color: var(--t-muted); font-size: .75rem; z-index: 800; }
    @media (max-width: 768px) { .demo-tabbar { display: flex; } }
  </style>
  <div class="demo">
    <section class="demo-card" aria-labelledby="demo-h-today">
      <h2 id="demo-h-today">오늘 (시연)</h2>
      <h3>오늘 할일</h3><ul class="demo-list" id="demo-todos"></ul>
      <h3>오늘 루틴</h3><ul class="demo-list" id="demo-routines"></ul>
      <div class="demo-tools" role="group" aria-label="시연 도구">
        <b>시연 도구</b> 시계 감기: <span id="demo-offset">+0분</span>
        <button type="button" data-ff="60000">+1분</button>
        <button type="button" data-ff="150000">+2분 30초</button>
        <button type="button" data-ff="600000">+10분</button>
        <button type="button" data-reset>모두 지우기</button>
      </div>
    </section>
    <section class="demo-card" aria-labelledby="demo-h-timer">
      <h2 id="demo-h-timer">집중 타이머</h2>
      <div id="demo-widget"></div>
    </section>
  </div>
  <div class="demo-spacer">↓ 아래로 스크롤하면 위젯이 화면 밖으로 나가 미니 타이머가 뜹니다 · 오늘 합계 <b id="demo-total"></b></div>
  <nav class="demo-tabbar" aria-label="하단 탭(가짜)"><span>오늘</span><span>계획</span><span>목표</span><span>성찰</span></nav>`;

  async function onMount() {
    // 시험용: 다른 창·기기의 실시간 알림을 흉내 낸다(window.__ft.hint({ id, status, hushed, endAt }))
    const store = createLocalStore();
    let hintFn = null;
    store.onRemoteHint = (fn) => { hintFn = fn; };
    initFocusTimer({
      store,
      now: () => Date.now() + offset,
      getTargets: () => [...TODOS, ...ROUTINES].filter((t) => !done.has(t.id)),
      onComplete: (target) => {
        done.add(target.id);
        ss.set(DONE_KEY, [...done]);
        redrawLists();
      },
      onSpentChange: () => redrawLists(),
    });
    redrawLists();
    mountWidget(document.getElementById('demo-widget'));
    const showOffset = () => { document.getElementById('demo-offset').textContent = `+${Math.round(offset / 6000) / 10}분`; };
    showOffset();
    document.querySelector('.demo-tools').addEventListener('click', (e) => {
      const ff = e.target.closest('[data-ff]');
      if (ff) {
        offset += Number(ff.dataset.ff);
        ss.set(OFFSET_KEY, offset);
        showOffset();
        refreshNow();
      }
      if (e.target.closest('[data-reset]')) {
        try { Object.keys(localStorage).filter((k) => k.startsWith('led-focus-')).forEach((k) => localStorage.removeItem(k)); } catch { /* 무시 */ }
        try { sessionStorage.removeItem(OFFSET_KEY); sessionStorage.removeItem(DONE_KEY); } catch { /* 무시 */ }
        location.reload();
      }
    });
    window.__ft = { refreshNow, getOffset: () => offset, hint: (h) => hintFn?.(h), running: () => store.loadRunning() };
  }

  return { html, onMount };
}

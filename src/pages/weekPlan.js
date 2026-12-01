// 계획 › 주간계획 (인생관리 2.0, 2026-12-01 소장님 결정)
// 「너무 복잡하게 하지 말고, 구글 캘린더를 붙인 경우에 한해 주간·월간 보기로 주간계획을 갈음」
//  - 주간계획은 구글 캘린더에서 세운다. 앱은 읽어서 보여 주기만 한다(고치기는 구글 캘린더에서)
//  - 주간 보기: 월~일 × 06~24시, 하루 7영역(아침·1교시·점심·2교시·3교시·저녁·밤) 옅은 띠(꾸미기에서 끔)
//  - 월간 보기: 월요일 시작 달력. 날짜를 누르면 그날 일정 → 「할일로 가져오기」(기존 가져오기 창)
//  - 연결 안 한 사람: 연결 안내 + 연결 버튼
import '../styles/weekPlan.css';
import { getCurrentProfile } from '../utils/auth.js';
import { getToday } from '../utils/date.js';
import { loadFeeds, fetchRange, openGcalImport } from '../features/gcalImport/gcalImport.js';
import { BANDS, DAY_START, DAY_END, weekDays, monthGrid, layoutDay, weekTitle, weekdayLabel, addDays, mdLabel } from '../utils/weekPlanGrid.js';

const VIEW_KEY = 'led-weekplan-view';
const HOUR_PX = 44; // 주간 보기 한 시간 높이
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = { userId: null, today: null, anchor: null, view: 'week', feeds: null, data: null, error: null, loading: false, seq: 0 };
const cache = new Map(); // 'from~to' → 응답(이 화면에 머무는 동안만)
let bound = false;

const readView = () => { try { return localStorage.getItem(VIEW_KEY) === 'month' ? 'month' : 'week'; } catch { return 'week'; } };
const saveView = (v) => { try { localStorage.setItem(VIEW_KEY, v); } catch { /* 무시 */ } };

const rangeOf = () => {
  const days = S.view === 'week' ? weekDays(S.anchor) : monthGrid(S.anchor);
  return { days, from: days[0], to: days.at(-1) };
};

/** 구글 캘린더 웹에서 같은 주·달 열기 */
const googleUrl = () => {
  const [y, m, d] = S.anchor.split('-').map(Number);
  return `https://calendar.google.com/calendar/r/${S.view}/${y}/${m}/${d}`;
};

export async function renderWeekPlan() {
  const profile = await getCurrentProfile();
  if (!profile) return '<div class="error">로그인이 필요합니다.</div>';
  S.userId = profile.id;
  S.today = getToday(profile.timezone || 'Asia/Seoul');
  S.anchor = S.today;
  S.view = readView();
  S.data = null; S.error = null; S.feeds = null;
  cache.clear();
  return {
    html: `<section class="wp" id="wp-root" aria-labelledby="wp-title"><p class="wp-loading">불러오는 중…</p></section>`,
    onMount: async () => {
      bindOnce();
      await loadAndRender();
    },
  };
}

async function loadAndRender({ force = false } = {}) {
  const root = document.getElementById('wp-root');
  if (!root) return;
  if (S.feeds === null || force) {
    try { S.feeds = await loadFeeds(); } catch (e) { console.error('[주간계획]', e); S.feeds = []; S.error = '연결한 캘린더를 불러오지 못했습니다.'; }
  }
  if (!S.feeds || !S.feeds.length) { paint(); return; }
  const { from, to } = rangeOf();
  const key = `${from}~${to}`;
  if (force) cache.clear();
  if (cache.has(key)) { S.data = cache.get(key); S.error = null; paint(); return; }
  const seq = ++S.seq;
  S.loading = true; paint();
  try {
    const body = await fetchRange(from, to);
    cache.set(key, body);
    if (seq !== S.seq) return; // 그 사이 주를 넘겼으면 버린다
    S.data = body; S.error = null;
  } catch (e) {
    console.error('[주간계획]', e);
    if (seq !== S.seq) return;
    S.data = null; S.error = '지금 구글 캘린더를 읽지 못했습니다. 잠시 뒤 다시 눌러 주세요.';
  }
  S.loading = false;
  paint();
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 그리기
function paint() {
  const root = document.getElementById('wp-root');
  if (!root) return;
  root.innerHTML = headHtml() + bodyHtml();
  window.lucide?.createIcons?.();
  if (S.view === 'week') scrollToNow(root);
}

function headHtml() {
  const connected = !!S.feeds?.length;
  const title = S.view === 'week' ? weekTitle(S.anchor) : `${Number(S.anchor.slice(0, 4))}년 ${Number(S.anchor.slice(5, 7))}월`;
  return `<header class="wp-head">
      <div class="wp-title-row">
        <h1 class="wp-title" id="wp-title"><i data-lucide="calendar-clock" aria-hidden="true"></i>주간계획</h1>
        <p class="wp-sub">한 주는 <b>구글 캘린더</b>에서 세우고, 여기서 한눈에 봅니다. 날짜를 누르면 그날 일정을 할일로 가져올 수 있어요.</p>
      </div>
      ${connected ? `<div class="wp-bar">
        <div class="wp-seg" role="group" aria-label="보기">
          <button type="button" data-wp="view" data-v="week" aria-pressed="${S.view === 'week'}">주간</button>
          <button type="button" data-wp="view" data-v="month" aria-pressed="${S.view === 'month'}">월간</button>
        </div>
        <div class="wp-nav">
          <button type="button" class="wp-icon" data-wp="prev" aria-label="${S.view === 'week' ? '지난주' : '지난달'}"><i data-lucide="chevron-left" aria-hidden="true"></i></button>
          <span class="wp-range" aria-live="polite">${esc(title)}</span>
          <button type="button" class="wp-icon" data-wp="next" aria-label="${S.view === 'week' ? '다음 주' : '다음 달'}"><i data-lucide="chevron-right" aria-hidden="true"></i></button>
          <button type="button" class="wp-btn" data-wp="today">${S.view === 'week' ? '이번 주' : '이번 달'}</button>
        </div>
        <div class="wp-tools">
          <button type="button" class="wp-icon" data-wp="reload" aria-label="다시 읽기" title="다시 읽기"><i data-lucide="refresh-cw" aria-hidden="true"></i></button>
          <a class="wp-btn" href="${googleUrl()}" target="_blank" rel="noopener">구글 캘린더에서 고치기 ↗</a>
          <button type="button" class="wp-link" data-wp="manage">캘린더 연결 관리</button>
        </div>
      </div>` : ''}
    </header>`;
}

function bodyHtml() {
  if (S.feeds === null) return '<p class="wp-loading">불러오는 중…</p>';
  if (!S.feeds.length) return emptyHtml();
  const warn = (S.data?.feeds || []).filter((f) => !f.ok).map((f) => `<p class="wp-warn"><b>${esc(f.label)}</b> — ${esc(f.error)}</p>`).join('');
  if (S.error && !S.data) return `<p class="wp-warn">${esc(S.error)} <button type="button" class="wp-link" data-wp="reload">다시 읽기</button></p>`;
  const busy = S.loading && !S.data ? ' is-busy' : '';
  return `${warn}<div class="wp-view${busy}">${S.view === 'week' ? weekHtml() : monthHtml()}</div>
    <p class="wp-foot">구글 캘린더에서 방금 바꾼 일정은 최대 5분 뒤에 보입니다.</p>`;
}

function emptyHtml() {
  if (S.error) return `<p class="wp-warn">${esc(S.error)}</p>`;
  return `<div class="wp-empty">
      <div class="wp-empty-ico" aria-hidden="true"><i data-lucide="calendar-clock"></i></div>
      <h2>구글 캘린더를 연결하면 한 주를 미리 볼 수 있습니다</h2>
      <p>일요일 저녁, 구글 캘린더에 이번 주 일정을 시간대별로 적어 두세요.<br>여기서 월~일 한 주와 한 달을 한눈에 보고, 날짜를 눌러 그날 일정을 할일로 가져옵니다.</p>
      <button type="button" class="wp-primary" data-wp="connect">구글 캘린더 연결하기</button>
      <p class="wp-empty-note">연결은 구글 캘린더 설정의 「iCal 형식의 비공개 주소」를 한 번 붙여넣으면 끝납니다. 컴퓨터에서 하시는 게 편합니다.</p>
    </div>`;
}

const byTime = (a, b) => (a.allDay === b.allDay ? (a.start || '').localeCompare(b.start || '') : a.allDay ? -1 : 1);
const dayEvents = (d) => [...(S.data?.days?.[d] || [])].sort(byTime);

function weekHtml() {
  const days = weekDays(S.anchor);
  const hours = Array.from({ length: DAY_END - DAY_START }, (_, i) => DAY_START + i);
  const height = (DAY_END - DAY_START) * HOUR_PX;
  const dayHead = days.map((d) => `<button type="button" class="wp-dh${d === S.today ? ' is-today' : ''}${weekdayLabel(d) === '일' ? ' is-sun' : ''}${weekdayLabel(d) === '토' ? ' is-sat' : ''}" data-wp="day" data-d="${d}" aria-label="${mdLabel(d)} 일정 보기·할일로 가져오기">
      <span class="wp-dh-w">${weekdayLabel(d)}</span><span class="wp-dh-n">${Number(d.slice(8, 10))}</span></button>`).join('');
  const allDay = days.map((d) => `<div class="wp-ad">${dayEvents(d).filter((e) => e.allDay).map((e) => `<span class="wp-chip" title="${esc(e.title)}">${esc(e.title)}</span>`).join('')}</div>`).join('');
  const hasAllDay = days.some((d) => dayEvents(d).some((e) => e.allDay));
  const bands = BANDS.map((b, i) => `<div class="wp-band${i % 2 ? ' is-alt' : ''}" style="top:${(b.from - DAY_START) * HOUR_PX}px;height:${(b.to - b.from) * HOUR_PX}px"><span>${b.label}</span></div>`).join('');
  const cols = days.map((d) => {
    const items = layoutDay(dayEvents(d).filter((e) => !e.allDay)).map((it) => {
      const w = 100 / it.lanes;
      return `<div class="wp-ev${it.height < 34 ? ' is-short' : ''}" style="top:${(it.top / 60) * HOUR_PX}px;height:${Math.max((it.height / 60) * HOUR_PX - 2, 16)}px;left:calc(${it.lane * w}% + 1px);width:calc(${w}% - 3px)" title="${esc(`${it.ev.start}~${it.ev.end} ${it.ev.title}`)}">
          <b>${esc(it.ev.title)}</b><small>${esc(it.ev.start)}~${esc(it.ev.end)}</small></div>`;
    }).join('');
    const now = d === S.today ? nowLine() : '';
    return `<div class="wp-col${d === S.today ? ' is-today' : ''}" style="height:${height}px">${items}${now}</div>`;
  }).join('');
  return `<div class="wp-week" role="region" aria-label="주간 보기">
      <div class="wp-grid-head"><span class="wp-corner" aria-hidden="true"></span>${dayHead}</div>
      ${hasAllDay ? `<div class="wp-grid-ad"><span class="wp-corner wp-ad-label">종일</span>${allDay}</div>` : ''}
      <div class="wp-scroll" data-wp-scroll>
        <div class="wp-grid-body" style="height:${height}px">
          <div class="wp-hours">${hours.map((h) => `<span style="top:${(h - DAY_START) * HOUR_PX}px">${String(h).padStart(2, '0')}</span>`).join('')}</div>
          <div class="wp-bands" aria-hidden="true">${bands}</div>
          <div class="wp-cols">${cols}</div>
        </div>
      </div>
    </div>
    ${agendaHtml(days)}`;
}

/** 폰 세로(좁은 폭): 날짜별 목록 + 7영역 이름표 */
function agendaHtml(days) {
  return `<ol class="wp-agenda" aria-label="이번 주 일정 목록">${days.map((d) => {
    const evs = dayEvents(d);
    return `<li class="wp-ag-day${d === S.today ? ' is-today' : ''}">
        <button type="button" class="wp-ag-head" data-wp="day" data-d="${d}"><b>${weekdayLabel(d)}</b> ${mdLabel(d)}${d === S.today ? ' <em>오늘</em>' : ''}<span class="wp-ag-go">할일로 ›</span></button>
        ${evs.length ? `<ul>${evs.map((e) => `<li><span class="wp-ag-t">${e.allDay ? '종일' : esc(e.start)}</span><span class="wp-ag-b">${e.allDay ? '' : esc(bandLabel(e.start))}</span><span class="wp-ag-title">${esc(e.title)}</span></li>`).join('')}</ul>` : '<p class="wp-ag-none">일정 없음</p>'}
      </li>`;
  }).join('')}</ol>`;
}

function bandLabel(hhmm) {
  const h = Number(String(hhmm).slice(0, 2));
  const b = BANDS.find((x) => h >= x.from && h < x.to);
  return b ? b.label : '새벽';
}

function monthHtml() {
  const grid = monthGrid(S.anchor);
  const month = S.anchor.slice(0, 7);
  const head = ['월', '화', '수', '목', '금', '토', '일'].map((w) => `<span class="wp-mh${w === '일' ? ' is-sun' : ''}${w === '토' ? ' is-sat' : ''}">${w}</span>`).join('');
  const cells = grid.map((d) => {
    const evs = dayEvents(d);
    const out = d.slice(0, 7) !== month;
    const shown = evs.slice(0, 3);
    return `<button type="button" class="wp-mc${out ? ' is-out' : ''}${d === S.today ? ' is-today' : ''}" data-wp="day" data-d="${d}" aria-label="${mdLabel(d)} 일정 ${evs.length}개 · 할일로 가져오기">
        <span class="wp-mc-n">${Number(d.slice(8, 10))}</span>
        <span class="wp-mc-list">${shown.map((e) => `<span class="wp-mc-ev${e.allDay ? ' is-allday' : ''}">${e.allDay ? '' : `<i>${esc(e.start)}</i>`}${esc(e.title)}</span>`).join('')}${evs.length > 3 ? `<span class="wp-mc-more">+${evs.length - 3}</span>` : ''}</span>
        ${evs.length ? `<span class="wp-mc-dot" aria-hidden="true">${evs.length}</span>` : ''}
      </button>`;
  }).join('');
  return `<div class="wp-month" role="region" aria-label="월간 보기"><div class="wp-mgrid">${head}${cells}</div></div>`;
}

function nowLine() {
  const n = new Date();
  const min = n.getHours() * 60 + n.getMinutes() - DAY_START * 60;
  if (min < 0 || min > (DAY_END - DAY_START) * 60) return '';
  return `<span class="wp-now" style="top:${(min / 60) * HOUR_PX}px" aria-hidden="true"></span>`;
}

/** 주간 보기는 지금 시각(이번 주가 아니면 아침 9시) 근처부터 보이게 */
function scrollToNow(root) {
  const box = root.querySelector('[data-wp-scroll]');
  if (!box) return;
  const isThisWeek = weekDays(S.anchor).includes(S.today);
  const h = isThisWeek ? Math.max(new Date().getHours() - 1, DAY_START) : 8;
  box.scrollTop = Math.max(0, (h - DAY_START) * HOUR_PX);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 조작
function bindOnce() {
  if (bound) return;
  bound = true;
  document.addEventListener('click', onClick);
  window.addEventListener('led:gcal-feeds', () => { if (document.getElementById('wp-root')) loadAndRender({ force: true }); });
}

function onClick(e) {
  const btn = e.target.closest?.('#wp-root [data-wp]');
  if (!btn) return;
  const act = btn.dataset.wp;
  if (act === 'view') { S.view = btn.dataset.v; saveView(S.view); S.data = null; loadAndRender(); return; }
  if (act === 'prev' || act === 'next') {
    const dir = act === 'prev' ? -1 : 1;
    if (S.view === 'week') S.anchor = addDays(S.anchor, 7 * dir);
    else { const [y, m] = S.anchor.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + dir, 1)); S.anchor = d.toISOString().slice(0, 10); }
    S.data = null; loadAndRender(); return;
  }
  if (act === 'today') { S.anchor = S.today; S.data = null; loadAndRender(); return; }
  if (act === 'reload') { loadAndRender({ force: true }); return; }
  if (act === 'connect' || act === 'manage') { openGcalImport({ userId: S.userId, date: S.today }); return; }
  if (act === 'day') { openGcalImport({ userId: S.userId, date: btn.dataset.d }); }
}

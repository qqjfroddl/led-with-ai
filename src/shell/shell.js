// 앱 껍데기(인생관리 2.0): 꾸미기 설정 적용 · 꾸미기 패널 · 폰 아래 탭의 하위 메뉴 시트.
// 메뉴 마크업은 components/navigation.js, 설정 규칙은 shell/lookPrefs.js, 테마는 theme.js가 맡는다.
import '../styles/shell.css';
import { THEMES, readSavedTheme, isDarkActive } from '../theme.js';
import {
  ACCENTS, CHECKS, CARDS, COL_LABEL, readLook, saveLook, setLook, setCard, moveCard, accentVars, clampSide, SIDE_DEFAULT, effectiveCols,
} from './lookPrefs.js';
import { getCurrentProfile } from '../utils/auth.js';
import { mountPushPanel } from '../features/push/pushPanel.js';
import { initTodoAreas, getAreas, setAreas } from './todoAreasStore.js';
import { AREAS, toggleArea } from '../utils/todoAreas.js';
import { toast } from '../utils/toast.js';

const store = () => { try { return window.localStorage; } catch { return null; } };
let look = readLook(store());
let started = false;

export const getLook = () => look;

/** 설정을 문서에 건다 — CSS가 data-* 속성으로 메뉴 위치·체크 모양·큰 날짜를 고른다 */
export function applyLook(next = look) {
  look = next;
  const root = document.documentElement;
  root.dataset.menu = look.menu;
  root.dataset.mmenu = look.mmenu;
  root.dataset.check = look.check;
  root.dataset.bigdate = look.bigDate ? '1' : '0';
  root.dataset.bands = look.bands ? '1' : '0'; // 주간계획 7영역 띠
  // 할일·루틴 옆 ▶·누적 시간은 타이머 카드와 따로 켜고 끈다(CSS) — ▶는 팝업으로 혼자 동작한다
  root.dataset.timer = look.timerPlay ? 'on' : 'off';
  // 사이드바 폭·접기(PC)
  root.style.setProperty('--side-w', `${look.sideW}px`);
  root.dataset.side = look.sideMin ? 'min' : 'full';
  document.querySelectorAll('[data-side-toggle]').forEach((b) => {
    b.setAttribute('aria-expanded', String(!look.sideMin));
    b.setAttribute('aria-label', look.sideMin ? '메뉴 펼치기' : '메뉴 접기');
    b.title = look.sideMin ? '메뉴 펼치기' : '메뉴 접기';
  });
  const vars = accentVars(look, isDarkActive(readSavedTheme()));
  for (const k of ['--t-accent', '--t-accent-soft', '--t-accent-line', '--t-on-accent']) {
    if (vars) root.style.setProperty(k, vars[k]); else root.style.removeProperty(k);
  }
}

/** 다른 모듈(오늘 화면 끌어서 옮기기 등)이 설정을 바꿀 때 */
export function updateLook(next) { update(next); }

function update(next) {
  look = saveLook(store(), next);
  applyLook(look);
  renderPanelBody();
  window.dispatchEvent(new CustomEvent('led-look-change', { detail: look }));
}

/** 앱 시작 시 한 번 */
export function initShell() {
  if (started) return;
  started = true;
  applyLook(look);
  initTodoAreas();
  window.addEventListener('led:todo-areas', () => { if (isPanelOpen()) renderPanelBody(); });
  document.addEventListener('click', onDocClick);
  document.addEventListener('pointerdown', onSideResizeDown);
  document.addEventListener('keydown', onSideResizeKey);
  document.addEventListener('dblclick', (e) => { if (e.target.closest?.('[data-side-resize]')) update(setLook(look, 'sideW', SIDE_DEFAULT)); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (isPanelOpen()) closePanel();
    closeSheet();
    closeUserMenu(true);
  });
  // 테마가 바뀌면(밤↔낮) 포인트 색 덮어쓰기를 다시 계산한다. theme.js의 클릭 처리 뒤에 돈다
  document.addEventListener('click', (e) => { if (e.target.closest?.('[data-theme-pick]')) setTimeout(() => { applyLook(); renderPanelBody(); }, 0); });
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyLook()); } catch { /* 구형 브라우저 */ }
  window.addEventListener('hashchange', () => { closeSheet(); if (matchMedia('(max-width: 767px)').matches) closePanel(); });
}

function closeUserMenu(refocus = false) {
  const pop = document.getElementById('user-pop');
  if (!pop || pop.hidden) return;
  pop.hidden = true;
  const btn = document.querySelector('[data-user-menu]');
  btn?.setAttribute('aria-expanded', 'false');
  if (refocus) btn?.focus();
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 사이드바 폭 조절(경계를 끌기 · ←→ 키 · 두 번 누르면 기본 폭)
function onSideResizeDown(e) {
  const h = e.target.closest?.('[data-side-resize]');
  if (!h || e.button > 0 || look.sideMin) return;
  e.preventDefault();
  const side = h.closest('.app-side');
  const left = side.getBoundingClientRect().left;
  const root = document.documentElement;
  root.classList.add('is-side-resizing');
  h.setPointerCapture?.(e.pointerId);
  let w = look.sideW;
  const move = (ev) => { w = clampSide(ev.clientX - left); root.style.setProperty('--side-w', `${w}px`); h.setAttribute('aria-valuenow', String(w)); };
  const up = () => {
    h.removeEventListener('pointermove', move);
    root.classList.remove('is-side-resizing');
    if (w !== look.sideW) update(setLook(look, 'sideW', w)); // 손을 뗄 때 한 번 저장
  };
  h.addEventListener('pointermove', move);
  h.addEventListener('pointerup', up, { once: true });
  h.addEventListener('pointercancel', up, { once: true });
}

function onSideResizeKey(e) {
  if (!e.target.closest?.('[data-side-resize]') || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  update(setLook(look, 'sideW', look.sideW + (e.key === 'ArrowRight' ? 16 : -16)));
  document.querySelector('[data-side-resize]')?.focus();
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 폰 아래 탭 → 하위 메뉴 시트
function closeSheet() {
  document.querySelectorAll('.app-sheet').forEach((s) => { s.hidden = true; });
  document.querySelectorAll('[data-tab-sheet]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
}

function onDocClick(e) {
  const tab = e.target.closest?.('[data-tab-sheet]');
  if (tab) {
    const sheet = document.getElementById(`app-sheet-${tab.dataset.tabSheet}`);
    const open = sheet?.hidden;
    closeSheet();
    if (sheet && open) { sheet.hidden = false; tab.setAttribute('aria-expanded', 'true'); sheet.querySelector('a')?.focus(); }
    return;
  }
  if (!e.target.closest?.('.app-sheet')) closeSheet();

  // 내 사진 메뉴(로그아웃) — 누르면 열고, 밖을 누르면 닫는다
  const um = e.target.closest?.('[data-user-menu]');
  const pop = document.getElementById('user-pop');
  if (um && pop) {
    const open = pop.hidden;
    pop.hidden = !open;
    um.setAttribute('aria-expanded', String(open));
    if (open) pop.querySelector('[role="menuitem"]')?.focus();
    return;
  }
  if (pop && !pop.hidden && !e.target.closest?.('.user-pop')) closeUserMenu();
  if (e.target.closest?.('[data-side-toggle]')) { update(setLook(look, 'sideMin', !look.sideMin)); return; }
  if (e.target.closest?.('[data-look-open]')) { isPanelOpen() ? closePanel() : openPanel(); return; }
  if (e.target.closest?.('[data-look-close]')) { closePanel(); return; }
  const set = e.target.closest?.('[data-look-set]');
  if (set) {
    const [key, raw] = [set.dataset.lookSet, set.dataset.value];
    const value = raw === 'null' ? null : raw === 'true' ? true : raw === 'false' ? false : /^\d+$/.test(raw) ? Number(raw) : raw;
    update(setLook(look, key, value));
    return;
  }
  const areaBtn = e.target.closest?.('[data-area-toggle]');
  if (areaBtn) {
    const r = toggleArea(getAreas(), areaBtn.dataset.areaToggle);
    if (r.blocked) { toast('할일 영역은 하나 이상 켜 두어야 합니다', 'warn'); return; }
    setAreas(r.areas).then((ok) => { if (!ok) toast('영역 설정을 저장하지 못했습니다. 잠시 뒤 다시 해 주세요', 'error'); });
    return;
  }
  const card = e.target.closest?.('[data-card-act]');
  if (card) {
    const { cardAct: act, card: id } = card.dataset;
    const c = look.cards.find((x) => x.id === id);
    const cols = effectiveCols(look, window.innerWidth); // 눈에 보이는 칸 수 기준으로 옮긴다(세로 폰은 늘 한 줄)
    if (act === 'up') update(moveCard(look, id, -1, { cols }));
    else if (act === 'down') update(moveCard(look, id, 1, { cols }));
    else if (act === 'col') update(setCard(look, id, { col: { L: 'R', R: 'W', W: 'L' }[c.col] || 'L' })); // 왼쪽 → 오른쪽 → 한 줄 전체
    else if (act === 'show') update(setCard(look, id, { show: !c.show }));
    else if (act === 'fold') update(setCard(look, id, { folded: !c.folded }));
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 꾸미기 패널 (PC: 오른쪽에 붙어 본문을 민다 / 폰: 아래 시트)
const isPanelOpen = () => document.documentElement.classList.contains('look-open');

function ensurePanel() {
  let el = document.getElementById('look-panel');
  if (el) return el;
  el = document.createElement('aside');
  el.id = 'look-panel';
  el.className = 'look-panel';
  el.setAttribute('aria-label', '꾸미기');
  el.hidden = true;
  el.innerHTML = `
    <div class="look-head">
      <h2>꾸미기</h2>
      <button type="button" class="look-x" data-look-close aria-label="꾸미기 닫기">닫기</button>
    </div>
    <p class="look-note">이 기기에만 저장됩니다. 다른 기기에서는 따로 고르세요.</p>
    <div id="look-body"></div>`;
  document.body.appendChild(el);
  return el;
}

function openPanel() {
  const el = ensurePanel();
  renderPanelBody();
  el.hidden = false;
  document.documentElement.classList.add('look-open');
  document.querySelectorAll('[data-look-open]').forEach((b) => b.setAttribute('aria-expanded', 'true'));
  el.querySelector('button')?.focus();
}

function closePanel() {
  const el = document.getElementById('look-panel');
  if (el) el.hidden = true;
  document.documentElement.classList.remove('look-open');
  document.querySelectorAll('[data-look-open]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
}

const chip = (key, value, label, on, extra = '') =>
  `<button type="button" class="look-chip${on ? ' is-on' : ''}" data-look-set="${key}" data-value="${value}" aria-pressed="${on}" ${extra}>${label}</button>`;

function renderPanelBody() {
  const body = document.getElementById('look-body');
  if (!body) return;
  const theme = readSavedTheme();
  const cardLabel = Object.fromEntries(CARDS.map((c) => [c.id, c.label]));
  body.innerHTML = `
    <section class="look-sec">
      <h3>오늘 화면 카드</h3>
      <div class="look-sub">켜고 끄는 카드 (끄면 오늘 화면에서 사라집니다)</div>
      <div class="look-toggles">${CARDS.filter((c) => c.widget).map((w) => {
        const on = !!look.cards.find((c) => c.id === w.id)?.show;
        return `<button type="button" class="look-toggle${on ? ' is-on' : ''}" role="switch" aria-checked="${on}" data-card-act="show" data-card="${w.id}">
          <span>${w.label}</span><span class="look-switch" aria-hidden="true"></span><small>${on ? '켜짐' : '꺼짐'}</small></button>`;
      }).join('')}
        <button type="button" class="look-toggle${look.timerPlay ? ' is-on' : ''}" role="switch" aria-checked="${look.timerPlay}" data-look-set="timerPlay" data-value="${!look.timerPlay}">
          <span>할일·루틴 옆 ▶ <em>누르면 집중 타이머</em></span><span class="look-switch" aria-hidden="true"></span><small>${look.timerPlay ? '켜짐' : '꺼짐'}</small></button>
      </div>
      <div class="look-sub">할일 영역 (끄면 새 할일에서 고를 수 없습니다 · 하나만 켜면 영역 없이 「할일」 하나로 · 모든 기기에 같이 적용)</div>
      <div class="look-toggles look-areas">${AREAS.map((a) => {
        const on = getAreas().includes(a.id);
        return `<button type="button" class="look-toggle${on ? ' is-on' : ''}" role="switch" aria-checked="${on}" data-area-toggle="${a.id}">
          <span>${a.label}</span><span class="look-switch" aria-hidden="true"></span><small>${on ? '켜짐' : '꺼짐'}</small></button>`;
      }).join('')}</div>
      <div class="look-sub">컴퓨터 칸 수</div>
      <div class="look-row">${chip('cols', '1', '한 줄', look.cols === 1)}${chip('cols', '2', '두 줄', look.cols === 2)}</div>
      <div class="look-sub">스마트폰·태블릿 칸 수 (폰을 가로로 돌렸을 때·태블릿 · 세로 폰은 늘 한 줄)</div>
      <div class="look-row">${chip('mcols', '1', '한 줄', look.mcols === 1)}${chip('mcols', '2', '두 줄', look.mcols === 2)}</div>
      <div class="look-sub">순서·위치</div>
      <ul class="look-cards">${look.cards.filter((c) => c.show).map((c) => `
        <li>
          <span class="look-card-name">${cardLabel[c.id]}</span>
          <span class="look-card-acts">
            <button type="button" data-card-act="up" data-card="${c.id}" aria-label="${cardLabel[c.id]} 위로">↑</button>
            <button type="button" data-card-act="down" data-card="${c.id}" aria-label="${cardLabel[c.id]} 아래로">↓</button>
            ${look.cols === 2 || look.mcols === 2 ? `<button type="button" data-card-act="col" data-card="${c.id}" aria-label="${cardLabel[c.id]} 자리 바꾸기(왼쪽·오른쪽·한 줄 전체), 지금 ${COL_LABEL[c.col]}" title="누를 때마다 왼쪽 → 오른쪽 → 한 줄 전체">${COL_LABEL[c.col]}</button>` : ''}
            <button type="button" data-card-act="fold" data-card="${c.id}" aria-pressed="${c.folded}">${c.folded ? '접어서 시작' : '펼쳐서 시작'}</button>
          </span>
        </li>`).join('')}</ul>
    </section>
    <section class="look-sec">
      <h3>바탕 테마</h3>
      <div class="look-themes">${THEMES.map((t) => `
        <button type="button" class="look-theme${t.id === theme ? ' is-on' : ''}" data-theme-pick="${t.id}" aria-pressed="${t.id === theme}">
          <span class="look-swatch ${t.swatch ? '' : 'is-auto'}" style="${t.swatch ? `background:${t.swatch};--ink:${t.ink}` : ''}" aria-hidden="true"></span>
          <span><b>${t.label}</b><small>${t.hint}</small></span>
        </button>`).join('')}</div>
    </section>
    <section class="look-sec">
      <h3>포인트 색</h3>
      <div class="look-row">
        ${chip('accent', 'null', '테마 기본', look.accent === null)}
        ${ACCENTS.map((a) => `<button type="button" class="look-dot${look.accent === a.id ? ' is-on' : ''}" data-look-set="accent" data-value="${a.id}" aria-pressed="${look.accent === a.id}" aria-label="${a.label}" title="${a.label}" style="--dot:${a.light}"></button>`).join('')}
      </div>
    </section>
    <section class="look-sec">
      <h3>체크 모양</h3>
      <div class="look-row">${CHECKS.map((c) => chip('check', c.id, `<span aria-hidden="true">${c.sample}</span> ${c.label}`, look.check === c.id)).join('')}</div>
    </section>
    <section class="look-sec">
      <h3>날짜</h3>
      <div class="look-row">${chip('bigDate', 'false', '보통', !look.bigDate)}${chip('bigDate', 'true', '크게', look.bigDate)}</div>
    </section>
    <section class="look-sec">
      <h3>주간계획</h3>
      <div class="look-sub">주간 보기에 하루 7영역 띠 (아침·1교시·점심·2교시·3교시·저녁·밤)</div>
      <div class="look-row">${chip('bands', 'true', '보이기', look.bands)}${chip('bands', 'false', '숨기기', !look.bands)}</div>
    </section>
    <section class="look-sec">
      <h3>메뉴 위치</h3>
      <div class="look-sub">컴퓨터</div>
      <div class="look-row">${chip('menu', 'side', '왼쪽', look.menu === 'side')}${chip('menu', 'top', '위', look.menu === 'top')}</div>
      <div class="look-sub">스마트폰</div>
      <div class="look-row">${chip('mmenu', 'bottom', '아래', look.mmenu === 'bottom')}${chip('mmenu', 'top', '위', look.mmenu === 'top')}</div>
    </section>
    <section class="look-sec">
      <h3>폰 알림</h3>
      <div id="look-push"><p class="look-note">불러오는 중…</p></div>
    </section>`;
  // 폰 알림 칸은 로그인 사용자가 필요해 따로 채운다(패널을 열 때마다 기기 상태를 다시 확인)
  getCurrentProfile().then((p) => mountPushPanel(document.getElementById('look-push'), { userId: p?.id })).catch(() => {});
}

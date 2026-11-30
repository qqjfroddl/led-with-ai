// 오늘 화면 카드 배치(꾸미기): 순서·왼쪽/오른쪽/한 줄 전체·숨김·처음 접기·끌어서 옮기기.
// 카드 DOM을 그대로 옮긴다(이벤트가 붙은 요소를 다시 그리지 않음) — today.js의 기존 동작이 그대로 산다.
import { layoutSegments, placeCard, effectiveCols, clampSplit, setLook, MOBILE_2COL_MIN, DESKTOP_MIN } from './lookPrefs.js';
import { getLook, updateLook } from './shell.js';

export const CARD_SECTIONS = {
  routine: { section: 'today-routines-section', content: 'routines-content', toggle: 'toggle-routines' },
  todo: { section: 'today-todos-section', content: 'todos-content', toggle: 'toggle-todos' },
  refl: { section: 'today-reflection-section', content: 'reflection-content', toggle: 'toggle-reflection' },
  quote: { section: 'today-quote-section', content: 'quote-content', toggle: 'toggle-quote' },
  timer: { section: 'today-timer-section', content: 'timer-content', toggle: 'toggle-timer' },
  photo: { section: 'today-photo-section', content: 'photo-content', toggle: 'toggle-photo' },
};

// 칸 수가 바뀌는 경계(740·900px)를 넘을 때만 다시 배치 — 폰을 가로로 돌리면 여기서 잡힌다
const breakQueries = () => [matchMedia(`(min-width: ${MOBILE_2COL_MIN}px)`), matchMedia(`(min-width: ${DESKTOP_MIN}px)`)];
let bound = false;

/** 오늘 화면을 그린 직후 한 번. firstPaint=true면 「처음 접기」도 적용.
 *  구성: 보드 안에 「한 줄 전체」 칸(.today-wide)과 「두 줄」 칸(.today-cols > .today-col L·R)이 위에서 아래로 번갈아 놓인다 */
export function arrangeToday({ firstPaint = false } = {}) {
  const look = getLook();
  const first = document.getElementById(CARD_SECTIONS.routine.section);
  if (!first) return; // 오늘 화면이 아님
  let board = document.getElementById('today-board');
  if (!board) {
    board = document.createElement('div');
    board.id = 'today-board';
    board.className = 'today-board';
    first.parentNode.insertBefore(board, first);
  }
  const n = effectiveCols(look, window.innerWidth);
  const segs = layoutSegments(look, { cols: n });
  board.classList.toggle('is-2col', n === 2);
  board.style.setProperty('--split', String(look.split)); // 왼쪽 줄 폭(%)
  // 카드를 잠깐 보드 밖으로 빼 두고(이벤트가 붙은 DOM 그대로) 칸을 새로 짠 뒤 다시 넣는다
  const park = document.createDocumentFragment();
  for (const ref of Object.values(CARD_SECTIONS)) { const el = document.getElementById(ref.section); if (el) park.appendChild(el); }
  board.replaceChildren();
  const take = (id) => (CARD_SECTIONS[id] ? park.querySelector(`#${CARD_SECTIONS[id].section}`) : null);
  const shown = new Set();
  for (const seg of segs) {
    if (seg.type === 'wide') {
      const el = take(seg.id);
      if (!el) continue;
      const row = document.createElement('div');
      row.className = 'today-wide';
      row.dataset.col = 'W';
      el.hidden = false; el.dataset.card = seg.id; row.appendChild(el); board.appendChild(row); shown.add(seg.id);
      continue;
    }
    const wrap = document.createElement('div');
    wrap.className = 'today-cols';
    for (const side of ['L', 'R']) {
      const col = document.createElement('div');
      col.className = 'today-col';
      col.dataset.col = side;
      for (const id of seg[side]) {
        const el = take(id);
        if (el) { el.hidden = false; el.dataset.card = id; col.appendChild(el); shown.add(id); }
      }
      wrap.appendChild(col);
    }
    if (n === 1 || !seg.R.length) wrap.lastChild.hidden = true; // 오른쪽 줄이 비면 왼쪽이 한 줄을 다 쓴다
    if (n === 2 && !seg.R.length) wrap.classList.add('is-solo');
    if (n === 2 && seg.R.length && seg.L.length) wrap.appendChild(splitHandle(look.split));
    board.appendChild(wrap);
  }
  // 숨긴 카드는 보드 밖(맨 끝)으로 빼서 감춘다 — 지우지 않으므로 다시 켜면 그대로 돌아온다
  for (const [id, ref] of Object.entries(CARD_SECTIONS)) {
    const el = park.querySelector(`#${ref.section}`);
    if (el && !shown.has(id)) { el.hidden = true; board.parentNode.appendChild(el); }
  }
  addGrips(board);
  renderJump(board);
  if (n === 2) { board.prepend(zone('top')); board.append(zone('bottom')); } // 꾸미기 중에만 보인다(CSS) — 끌기 시작 때 화면이 밀리지 않게 미리 둔다
  if (firstPaint) applyInitialFold(look);
  if (!bound) {
    bound = true;
    window.addEventListener('led-look-change', () => arrangeToday());
    breakQueries().forEach((q) => q.addEventListener?.('change', () => arrangeToday())); // 가로↔세로 회전 포함
    document.addEventListener('pointerdown', onGripDown);
    document.addEventListener('click', onJumpClick);
    document.addEventListener('pointerdown', onSplitDown);
    document.addEventListener('keydown', onSplitKey);
    document.addEventListener('dblclick', (e) => { if (e.target.closest?.('.tb-split')) updateLook(setLook(getLook(), 'split', 50)); });
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 두 줄 폭 나누기: 가운데 경계를 끌기 · ←→ 키 · 두 번 누르면 반반
function splitHandle(v) {
  const h = document.createElement('div');
  h.className = 'tb-split';
  h.tabIndex = 0;
  h.setAttribute('role', 'separator');
  h.setAttribute('aria-orientation', 'vertical');
  h.setAttribute('aria-label', '왼쪽·오른쪽 폭 조절(← → 키, 두 번 누르면 반반)');
  h.setAttribute('aria-valuemin', '30');
  h.setAttribute('aria-valuemax', '70');
  h.setAttribute('aria-valuenow', String(v));
  h.title = '끌어서 폭 조절 · 두 번 누르면 반반';
  return h;
}

function onSplitDown(e) {
  const h = e.target.closest?.('.tb-split');
  if (!h || e.button > 0) return;
  e.preventDefault();
  const wrap = h.closest('.today-cols');
  const board = document.getElementById('today-board');
  const gap = parseFloat(getComputedStyle(wrap).columnGap) || 20;
  const rect = wrap.getBoundingClientRect();
  const root = document.documentElement;
  root.classList.add('is-split-resizing');
  h.setPointerCapture?.(e.pointerId);
  let v = getLook().split;
  const move = (ev) => {
    v = clampSplit(((ev.clientX - rect.left - gap / 2) / (rect.width - gap)) * 100);
    board.style.setProperty('--split', String(v)); // 끄는 동안은 화면만 — 손을 뗄 때 한 번 저장
    board.querySelectorAll('.tb-split').forEach((x) => x.setAttribute('aria-valuenow', String(v)));
  };
  const up = () => {
    h.removeEventListener('pointermove', move);
    root.classList.remove('is-split-resizing');
    if (v !== getLook().split) updateLook(setLook(getLook(), 'split', v));
  };
  h.addEventListener('pointermove', move);
  h.addEventListener('pointerup', up, { once: true });
  h.addEventListener('pointercancel', up, { once: true });
}

function onSplitKey(e) {
  if (!e.target.closest?.('.tb-split') || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  updateLook(setLook(getLook(), 'split', getLook().split + (e.key === 'ArrowRight' ? 5 : -5)));
  document.querySelector('.tb-split')?.focus();
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 헤더의 카드 바로가기(루틴·할일·성찰…) — 화면에 놓인 순서대로, 꺼 둔 카드는 빼고
const JUMP_LABEL = { routine: '루틴', todo: '할일', refl: '성찰', quote: '문장', timer: '타이머', photo: '사진' };
const JUMP_ICON = { routine: 'target', todo: 'list-checks', refl: 'pen-square', quote: 'quote', timer: 'timer', photo: 'image' }; // 카드 머리의 아이콘과 같은 뜻

function renderJump(board) {
  const nav = document.getElementById('hdr-jump');
  if (!nav) return;
  const ids = [...board.querySelectorAll('[data-card]')].map((c) => c.dataset.card);
  nav.innerHTML = ids.map((id) => `<button type="button" class="hdr-jump-btn" data-jump="${id}"><i data-lucide="${JUMP_ICON[id] || 'circle'}"></i><span>${JUMP_LABEL[id] || id}</span></button>`).join('');
  window.lucide?.createIcons?.();
}

function onJumpClick(e) {
  const b = e.target.closest?.('[data-jump]');
  if (!b) return;
  const card = document.querySelector(`#today-board [data-card="${CSS.escape(b.dataset.jump)}"]`);
  if (!card) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  card.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); // 고정 헤더 높이만큼은 CSS scroll-margin-top
  card.classList.remove('is-jumped');
  void card.offsetWidth;
  card.classList.add('is-jumped'); // 잠깐 테두리 강조 — 어디로 왔는지 보이게
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 꾸미기 중 끌어서 옮기기 (PC·태블릿, 폭 740px 이상)
// 꾸미기가 열려 있을 때만 카드 위에 손잡이(⋮⋮)가 보인다(CSS: html.look-open). 놓을 수 있는 곳:
//   다른 카드의 위·아래(그 카드의 자리를 따른다) · 빈 줄 · 보드 맨 위/맨 아래 「한 줄 전체」 띠

function addGrips(board) {
  for (const card of board.querySelectorAll('[data-card]')) {
    if (card.querySelector(':scope > .tb-grip')) continue;
    const g = document.createElement('button');
    g.type = 'button';
    g.className = 'tb-grip';
    g.setAttribute('aria-label', '끌어서 카드 옮기기');
    g.title = '끌어서 옮기기';
    g.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg><span>끌어서 옮기기</span>';
    card.prepend(g);
  }
}

let drag = null;

function onGripDown(e) {
  const grip = e.target.closest?.('.tb-grip');
  if (!grip || e.button > 0) return;
  if (!document.documentElement.classList.contains('look-open') || window.innerWidth < MOBILE_2COL_MIN) return;
  const card = grip.closest('[data-card]');
  const board = document.getElementById('today-board');
  if (!card || !board) return;
  e.preventDefault();
  board.classList.add('is-dragging');
  document.documentElement.classList.add('is-card-dragging');
  window.getSelection?.()?.removeAllRanges();
  card.classList.add('is-drag-src');
  const line = document.createElement('div');
  line.className = 'tb-drop-line';
  board.appendChild(line);
  drag = { id: card.dataset.card, card, board, line, target: null, pointerId: e.pointerId };
  grip.setPointerCapture?.(e.pointerId);
  grip.addEventListener('pointermove', onGripMove);
  grip.addEventListener('pointerup', onGripUp, { once: true });
  grip.addEventListener('pointercancel', onGripCancel, { once: true });
}

function zone(where) {
  const z = document.createElement('div');
  z.className = 'tb-zone';
  z.dataset.zone = where;
  z.textContent = where === 'top' ? '여기에 놓으면 맨 위 · 한 줄 전체' : '여기에 놓으면 맨 아래 · 한 줄 전체';
  z.setAttribute('aria-hidden', 'true');
  return z;
}

// 화면 위·아래 가장자리 70px 안으로 끌면 그쪽으로 저절로 스크롤 — 긴 할일 목록 너머로도 옮길 수 있게
function autoScroll(y) {
  const edge = 70;
  const v = y < edge ? -(edge - y) : y > window.innerHeight - edge ? y - (window.innerHeight - edge) : 0;
  clearInterval(drag.scrollTimer);
  drag.scrollTimer = v ? setInterval(() => window.scrollBy(0, Math.round(v / 3)), 16) : null;
}

function onGripMove(e) {
  if (!drag) return;
  autoScroll(e.clientY);
  const { board, line } = drag;
  const hit = document.elementFromPoint(e.clientX, e.clientY);
  drag.target = null;
  line.style.display = 'none';
  board.querySelectorAll('.tb-zone.is-on').forEach((z) => z.classList.remove('is-on'));
  if (!hit || !board.contains(hit)) return;
  const zoneEl = hit.closest('.tb-zone');
  if (zoneEl) {
    zoneEl.classList.add('is-on');
    const shown = [...board.querySelectorAll('[data-card]')].map((c) => c.dataset.card).filter((id) => id !== drag.id);
    drag.target = zoneEl.dataset.zone === 'top' ? { col: 'W', ref: shown[0] || null, after: false } : { col: 'W', ref: shown.at(-1) || null, after: true };
    return;
  }
  const bRect = board.getBoundingClientRect();
  const over = hit.closest('[data-card]');
  if (over && over !== drag.card) {
    const r = over.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    const col = over.closest('[data-col]')?.dataset.col || 'L';
    drag.target = { col, ref: over.dataset.card, after };
    showLine(line, bRect, r.left, r.width, after ? r.bottom + 6 : r.top - 6);
    return;
  }
  const colEl = hit.closest('.today-col');
  if (colEl) { // 줄의 빈 곳 → 그 줄 맨 끝
    const cards = [...colEl.querySelectorAll(':scope > [data-card]')].filter((c) => c !== drag.card);
    const seg = colEl.closest('.today-cols');
    const last = cards.at(-1) || [...seg.querySelectorAll('[data-card]')].filter((c) => c !== drag.card).at(-1);
    drag.target = { col: colEl.dataset.col, ref: last?.dataset.card || null, after: true };
    const r = (cards.at(-1) || colEl).getBoundingClientRect();
    showLine(line, bRect, colEl.getBoundingClientRect().left, colEl.getBoundingClientRect().width, cards.length ? r.bottom + 6 : r.top + 6);
  }
}

function showLine(line, bRect, left, width, y) {
  line.style.display = 'block';
  line.style.left = `${left - bRect.left}px`;
  line.style.width = `${width}px`;
  line.style.top = `${y - bRect.top}px`;
}

function endDrag() {
  if (!drag) return null;
  const d = drag;
  drag = null;
  clearInterval(d.scrollTimer);
  d.line.remove();
  d.board.querySelectorAll('.tb-zone.is-on').forEach((z) => z.classList.remove('is-on'));
  d.board.classList.remove('is-dragging');
  document.documentElement.classList.remove('is-card-dragging');
  d.card.classList.remove('is-drag-src');
  return d;
}

function onGripUp(e) {
  e.currentTarget.removeEventListener('pointermove', onGripMove);
  const d = endDrag();
  if (!d?.target) return;
  // 한 줄 배치(1칸)에서는 자리(L·R)를 바꾸지 않고 순서만 — 두 줄로 돌아갔을 때 원래 자리 유지
  const col = d.board.classList.contains('is-2col') ? d.target.col : (getLook().cards.find((c) => c.id === d.id)?.col || 'L');
  updateLook(placeCard(getLook(), d.id, col, d.target.ref, d.target.after));
}

function onGripCancel(e) {
  e.currentTarget.removeEventListener('pointermove', onGripMove);
  endDrag();
}

/** 「접어서 시작」 카드는 내용을 닫고 화살표를 바꾼다. 펼쳐서 시작은 각 카드의 원래 기본값을 둔다 */
function applyInitialFold(look) {
  for (const c of look.cards) {
    if (!c.folded || !c.show) continue;
    const ref = CARD_SECTIONS[c.id];
    const content = document.getElementById(ref?.content);
    if (!content) continue;
    content.style.display = 'none';
    const icon = document.querySelector(`#${ref.toggle} [data-lucide], #${ref.toggle} svg`);
    icon?.setAttribute('data-lucide', 'chevron-up');
  }
  window.lucide?.createIcons?.();
}

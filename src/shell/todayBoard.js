// 오늘 화면 카드 배치(꾸미기): 순서·왼쪽/오른쪽·숨김·처음 접기.
// 카드 DOM을 그대로 옮긴다(이벤트가 붙은 요소를 다시 그리지 않음) — today.js의 기존 동작이 그대로 산다.
import { layoutCards, effectiveCols, MOBILE_2COL_MIN, DESKTOP_MIN } from './lookPrefs.js';
import { getLook } from './shell.js';

export const CARD_SECTIONS = {
  routine: { section: 'today-routines-section', content: 'routines-content', toggle: 'toggle-routines' },
  todo: { section: 'today-todos-section', content: 'todos-content', toggle: 'toggle-todos' },
  refl: { section: 'today-reflection-section', content: 'reflection-content', toggle: 'toggle-reflection' },
  quote: { section: 'today-quote-section', content: 'quote-content', toggle: 'toggle-quote' },
  timer: { section: 'today-timer-section', content: 'timer-content', toggle: 'toggle-timer' },
  photo: { section: 'today-photo-section', content: 'photo-content', toggle: 'toggle-photo' },
};

// 칸 수가 바뀌는 경계(600·900px)를 넘을 때만 다시 배치 — 폰을 가로로 돌리면 여기서 잡힌다
const breakQueries = () => [matchMedia(`(min-width: ${MOBILE_2COL_MIN}px)`), matchMedia(`(min-width: ${DESKTOP_MIN}px)`)];
let bound = false;

/** 오늘 화면을 그린 직후 한 번. firstPaint=true면 「처음 접기」도 적용 */
export function arrangeToday({ firstPaint = false } = {}) {
  const look = getLook();
  const first = document.getElementById(CARD_SECTIONS.routine.section);
  if (!first) return; // 오늘 화면이 아님
  let board = document.getElementById('today-board');
  if (!board) {
    board = document.createElement('div');
    board.id = 'today-board';
    board.className = 'today-board';
    board.innerHTML = '<div class="today-col" data-col="L"></div><div class="today-col" data-col="R"></div>';
    first.parentNode.insertBefore(board, first);
  }
  const n = effectiveCols(look, window.innerWidth);
  const cols = layoutCards(look, { cols: n });
  const two = n === 2;
  board.classList.toggle('is-2col', two);
  const [colL, colR] = board.querySelectorAll('.today-col');
  for (const [colEl, ids] of [[colL, cols.L], [colR, cols.R]]) {
    for (const id of ids) {
      const el = document.getElementById(CARD_SECTIONS[id]?.section);
      if (el) { el.hidden = false; colEl.appendChild(el); }
    }
  }
  // 숨긴 카드는 보드 밖(맨 끝)으로 빼서 감춘다 — 지우지 않으므로 다시 켜면 그대로 돌아온다
  const shown = new Set([...cols.L, ...cols.R]);
  for (const [id, ref] of Object.entries(CARD_SECTIONS)) {
    const el = document.getElementById(ref.section);
    if (el && !shown.has(id)) { el.hidden = true; board.parentNode.appendChild(el); }
  }
  colR.hidden = !two || !cols.R.length;
  if (firstPaint) applyInitialFold(look);
  if (!bound) {
    bound = true;
    window.addEventListener('led-look-change', () => arrangeToday());
    breakQueries().forEach((q) => q.addEventListener?.('change', () => arrangeToday())); // 가로↔세로 회전 포함
  }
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

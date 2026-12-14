// 꾸미기 설정(기기별) — 순수 로직. DOM·localStorage에 직접 닿지 않는다(테스트 대상).
// 저장은 readLook/saveLook에 storage를 넘겨서 한다. 테마는 theme.js(led-theme)가 따로 맡는다.
// 시안: AI-Team/_preview/인생관리_오늘화면꾸미기_시안.html (v11, 소장님 확인 2026-11-28)

export const LOOK_KEY = 'led-look';
export const LOOK_VERSION = 2; // 2: 체크 기본값 basic → progress (2026-11-30)

/** 포인트 색 6 — 테마 위에 덮어쓴다. light/dark 두 값(밤 테마에서 읽히게) */
export const ACCENTS = [
  { id: 'teal', label: '청록', light: '#3C6D71', dark: '#7FB3B8' },
  { id: 'navy', label: '남색', light: '#2E3142', dark: '#C9CBD3' },
  { id: 'forest', label: '숲', light: '#2F7A4D', dark: '#7FBF9A' },
  { id: 'amber', label: '호박', light: '#9A5A0A', dark: '#F0C27A' },
  { id: 'plum', label: '자두', light: '#5E5A8F', dark: '#B4B0DE' },
  { id: 'terracotta', label: '테라코타', light: '#B5582D', dark: '#E0976E' },
];

export const CHECKS = [
  // 교안 방식: 한 번 누르면 ／ 진행중, 또 누르면 ✕ 완료(할일만). 2026-11-30 소장님 피드백 — 맨 앞·기본값
  { id: 'progress', label: '진행중', sample: '／✕' },
  { id: 'basic', label: '체크', sample: '✓' },
  { id: 'stamp', label: '도장', sample: '㊞' },
  { id: 'heart', label: '하트', sample: '♥' },
  { id: 'star', label: '별', sample: '★' },
];

/** 오늘 화면 카드. widget = 켜고 끄는 부가 카드 */
export const CARDS = [
  { id: 'routine', label: '오늘 루틴' },
  { id: 'todo', label: '오늘 할일' },
  { id: 'refl', label: '하루 성찰' },
  { id: 'quote', label: '오늘의 문장', widget: true },
  { id: 'timer', label: '집중 타이머', widget: true },
  { id: 'photo', label: '사진', widget: true },
];

export const DEFAULT_LOOK = Object.freeze({
  v: LOOK_VERSION,
  menu: 'side',      // PC: side(왼쪽 사이드바) | top(위 가로 메뉴) — 소장님 결정 2026-11-28
  mmenu: 'bottom',   // 폰: bottom(아래 탭) | top
  accent: null,      // null = 테마 기본 포인트
  check: 'progress', // 2026-11-30 소장님: 진행중을 기본으로
  bigDate: false,
  bands: true,       // 주간계획 주간 보기에 하루 7영역(아침·1교시…밤) 옅은 띠 — 2026-12-01 소장님
  cols: 2,           // 컴퓨터(폭 900px 이상) 오늘 화면 칸 수(1|2)
  timerPlay: true,
  sideW: 216,        // 사이드바 폭(px, 160~320) — 경계를 끌어서 조절
  sideMin: false,    // 사이드바 접기(아이콘만)
  split: 50,         // 두 줄 배치에서 왼쪽 줄 폭(%, 30~70) — 2026-11-30 소장님 피드백   // 할일·루틴 옆 ▶(집중 타이머 팝업) — 타이머 카드와 따로 켜고 끈다(2026-11-30 소장님 피드백)
  mcols: 2,          // 스마트폰·태블릿이 넓을 때(폰 가로 화면·태블릿, 폭 740~899px) 칸 수(1|2) — 2026-11-29 소장님 요청
                     // 폭 740px 미만(폰 세로·폴더블)은 한 칸이 너무 좁아 늘 1칸
  cards: [
    { id: 'routine', col: 'L', show: true, folded: false },
    { id: 'todo', col: 'R', show: true, folded: false },
    { id: 'quote', col: 'L', show: true, folded: false },
    { id: 'timer', col: 'R', show: true, folded: false },
    { id: 'refl', col: 'L', show: true, folded: false },
    { id: 'photo', col: 'R', show: false, folded: false },
  ],
});

const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);

/** 카드 자리: L 왼쪽 줄 · R 오른쪽 줄 · W 한 줄 전체(두 줄을 가로지름) — 2026-11-30 소장님 피드백 */
export const COLS = ['L', 'R', 'W'];
export const COL_LABEL = { L: '왼쪽', R: '오른쪽', W: '한 줄 전체' };
/** 사이드바 폭(px) — 끌어서 조절 */
export const SIDE_MIN = 160;
export const SIDE_MAX = 320;
export const SIDE_DEFAULT = 216;
/** 두 줄 배치에서 왼쪽 줄 폭(%) — 가운데 경계를 끌어서 조절. 30~70 */
export const SPLIT_MIN = 30;
export const SPLIT_MAX = 70;
export const clampSplit = (v) => Math.max(SPLIT_MIN, Math.min(SPLIT_MAX, Math.round(Number(v) || 50)));
export const clampSide = (w) => Math.max(SIDE_MIN, Math.min(SIDE_MAX, Math.round(Number(w) || SIDE_DEFAULT)));
const clone = (o) => JSON.parse(JSON.stringify(o));

/** 저장값을 믿지 않고 늘 정상 모양으로 — 모르는 값은 기본값, 빠진 카드는 기본 위치로 채운다 */
export function normalizeLook(raw) {
  const d = clone(DEFAULT_LOOK);
  if (!raw || typeof raw !== 'object') return d;
  const out = {
    v: LOOK_VERSION,
    menu: oneOf(raw.menu, ['side', 'top'], d.menu),
    mmenu: oneOf(raw.mmenu, ['bottom', 'top'], d.mmenu),
    accent: ACCENTS.some((a) => a.id === raw.accent) ? raw.accent : null,
    // v1 저장값의 'basic'은 고른 게 아니라 옛 기본값이었다 → 한 번만 새 기본(progress)으로 옮긴다
    check: (raw.v ?? 1) < 2 && raw.check === 'basic' ? d.check : oneOf(raw.check, CHECKS.map((c) => c.id), d.check),
    bigDate: raw.bigDate === true,
    bands: raw.bands !== false,
    cols: raw.cols === 1 ? 1 : 2,
    mcols: raw.mcols === 1 ? 1 : 2,
    timerPlay: raw.timerPlay !== false,
    sideW: clampSide(raw.sideW ?? d.sideW),
    sideMin: raw.sideMin === true,
    split: clampSplit(raw.split ?? d.split),
    cards: [],
  };
  const known = new Set(CARDS.map((c) => c.id));
  const seen = new Set();
  for (const c of Array.isArray(raw.cards) ? raw.cards : []) {
    if (!c || !known.has(c.id) || seen.has(c.id)) continue;
    seen.add(c.id);
    out.cards.push({ id: c.id, col: COLS.includes(c.col) ? c.col : 'L', show: c.show !== false, folded: c.folded === true });
  }
  for (const c of d.cards) if (!seen.has(c.id)) out.cards.push(c); // 새 카드가 생기면 기본값으로 끝에
  // 핵심 카드(루틴·할일)는 숨길 수 없다 — 숨기면 앱의 본래 기능이 사라진다
  for (const c of out.cards) if (c.id === 'routine' || c.id === 'todo') c.show = true;
  return out;
}

export function readLook(storage) {
  try { return normalizeLook(JSON.parse(storage?.getItem(LOOK_KEY) || 'null')); } catch { return normalizeLook(null); }
}

export function saveLook(storage, look) {
  const v = normalizeLook(look);
  try { storage?.setItem(LOOK_KEY, JSON.stringify(v)); } catch { /* 사생활 모드·용량 초과 — 이번 화면에만 적용 */ }
  return v;
}

/** 값 하나 바꾸기(불변) */
export function setLook(look, key, value) {
  return normalizeLook({ ...look, [key]: value });
}

/** 카드 속성 바꾸기 */
export function setCard(look, id, patch) {
  return normalizeLook({ ...look, cards: look.cards.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
}

/** 카드를 위(-1)·아래(+1)로 — 화면에 보이는 순서 기준.
 *  왼쪽·오른쪽 카드는 같은 줄의 카드나 「한 줄 전체」 카드를 넘어간다(다른 줄 카드는 건너뜀).
 *  「한 줄 전체」 카드와 한 줄 배치(cols=1)에서는 보이는 카드 아무거나 하나를 넘어간다. 꺼 둔 카드는 늘 건너뛴다.
 *  cols = 지금 화면의 실제 칸 수(effectiveCols). 세로 폰은 컴퓨터 설정이 두 줄이어도 늘 한 줄이라,
 *  설정값으로 옮기면 위에 다른 줄 카드만 있을 때 ↑가 먹지 않는다(2026-12-15 소장님 제보). 안 주면 컴퓨터 설정 */
export function moveCard(look, id, dir, { cols } = {}) {
  const cards = look.cards.slice();
  const i = cards.findIndex((c) => c.id === id);
  if (i < 0) return normalizeLook(look);
  const col = (cols ?? look.cols) === 1 || cards[i].col === 'W' ? null : cards[i].col;
  const passes = (c) => c.show && (!col || c.col === col || c.col === 'W');
  let j = i + dir;
  while (j >= 0 && j < cards.length && !passes(cards[j])) j += dir;
  if (j < 0 || j >= cards.length) return normalizeLook(look);
  const [moved] = cards.splice(i, 1);
  cards.splice(j, 0, moved);
  return normalizeLook({ ...look, cards });
}

/** 끌어서 놓기: id 카드를 col 자리로, refId 카드 앞(after=false)·뒤(after=true)에. refId가 없으면 맨 끝 */
export function placeCard(look, id, col, refId = null, after = false) {
  const cards = look.cards.slice();
  const i = cards.findIndex((c) => c.id === id);
  if (i < 0 || !COLS.includes(col)) return normalizeLook(look);
  const [moved] = cards.splice(i, 1);
  const card = { ...moved, col };
  const r = refId && refId !== id ? cards.findIndex((c) => c.id === refId) : -1;
  if (r < 0) cards.push(card); else cards.splice(after ? r + 1 : r, 0, card);
  return normalizeLook({ ...look, cards });
}

/** 화면 폭(px) → 실제 칸 수. 900 이상은 컴퓨터 설정, 740~899는 스마트폰·태블릿 설정, 740 미만은 1 */
// 740: 폰 가로(아이폰 844·갤럭시 915)는 두 줄, 폴더블 펼침(약 673)·작은 폰 가로(667)는 반 폭이 310px 안팎이라
//      할일 제목이 단어마다 꺾여 한 줄이 낫다(2026-11-29 화면 검증)
export const MOBILE_2COL_MIN = 740;
export const DESKTOP_MIN = 900;
export function effectiveCols(look, width) {
  if (width >= DESKTOP_MIN) return look.cols;
  if (width >= MOBILE_2COL_MIN) return look.mcols;
  return 1;
}

/** 화면에 놓을 순서: 2칸이면 L·R 두 줄, 1칸이면 한 줄(저장 순서 그대로).
 *  cols를 주면 그 칸 수로(화면 폭에 따른 실제 칸 수), 안 주면 컴퓨터 설정. narrow=true는 1칸(하위 호환) */
/** 화면 구성: 위에서 아래로 「한 줄 전체」 칸과 「두 줄」 칸이 번갈아 나온다.
 *  [{ type:'wide', id }, { type:'cols', L:[...], R:[...] }, ...]. 1칸이면 모두 한 줄(저장 순서 그대로) */
export function layoutSegments(look, { cols } = {}) {
  const shown = look.cards.filter((c) => c.show);
  const n = cols ?? look.cols;
  if (n === 1) return [{ type: 'cols', L: shown.map((c) => c.id), R: [] }];
  const segs = [];
  for (const c of shown) {
    if (c.col === 'W') { segs.push({ type: 'wide', id: c.id }); continue; }
    let last = segs[segs.length - 1];
    if (!last || last.type !== 'cols') { last = { type: 'cols', L: [], R: [] }; segs.push(last); }
    last[c.col].push(c.id);
  }
  return segs;
}

export function layoutCards(look, { narrow = false, cols } = {}) {
  const shown = look.cards.filter((c) => c.show);
  const n = narrow ? 1 : (cols ?? look.cols);
  if (n === 1) return { L: shown.map((c) => c.id), R: [] };
  return { L: shown.filter((c) => c.col === 'L').map((c) => c.id), R: shown.filter((c) => c.col === 'R').map((c) => c.id) };
}

/** 포인트 색 덮어쓰기 값 — 테마가 밤이면 dark 값. null이면 덮어쓰지 않음 */
export function accentVars(look, isDark) {
  const a = ACCENTS.find((x) => x.id === look.accent);
  if (!a) return null;
  const c = isDark ? a.dark : a.light;
  return {
    '--t-accent': c,
    '--t-accent-soft': `color-mix(in srgb, ${c} ${isDark ? 22 : 12}%, var(--t-surface))`,
    '--t-accent-line': `color-mix(in srgb, ${c} ${isDark ? 45 : 32}%, var(--t-surface))`,
    '--t-on-accent': isDark ? '#16182A' : '#FFFFFF',
  };
}

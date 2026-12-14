import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LOOK, normalizeLook, readLook, saveLook, setLook, setCard, moveCard, layoutCards, accentVars, LOOK_KEY, effectiveCols,
  layoutSegments, placeCard, clampSide, clampSplit,
} from '../src/shell/lookPrefs.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };

test('기본값: PC 사이드바·폰 아래 탭·2칸', () => {
  const l = normalizeLook(null);
  assert.equal(l.menu, 'side');
  assert.equal(l.mmenu, 'bottom');
  assert.equal(l.cols, 2);
  assert.deepEqual(l.cards.map((c) => c.id), DEFAULT_LOOK.cards.map((c) => c.id));
});

test('모르는 값은 기본값으로, 빠진 카드는 끝에 채움, 중복·모르는 카드 버림', () => {
  const l = normalizeLook({ menu: 'left', mmenu: 'top', accent: 'pink', check: 'star', cols: 3,
    cards: [{ id: 'todo', col: 'L' }, { id: 'todo', col: 'R' }, { id: 'weather' }] });
  assert.equal(l.menu, 'side');
  assert.equal(l.mmenu, 'top');
  assert.equal(l.accent, null);
  assert.equal(l.check, 'star');
  assert.equal(l.cols, 2);
  assert.equal(l.cards[0].id, 'todo');
  assert.equal(l.cards[0].col, 'L');
  assert.equal(l.cards.filter((c) => c.id === 'todo').length, 1);
  assert.equal(l.cards.length, DEFAULT_LOOK.cards.length);
});

test('루틴·할일 카드는 숨길 수 없음', () => {
  const l = setCard(normalizeLook(null), 'todo', { show: false });
  assert.equal(l.cards.find((c) => c.id === 'todo').show, true);
  const t = setCard(l, 'timer', { show: false });
  assert.equal(t.cards.find((c) => c.id === 'timer').show, false);
});

test('read/save: 깨진 값·저장소 오류에도 기본값', () => {
  const s = mem();
  s.setItem(LOOK_KEY, '{깨짐');
  assert.equal(readLook(s).menu, 'side');
  const saved = saveLook(s, setLook(readLook(s), 'menu', 'top'));
  assert.equal(saved.menu, 'top');
  assert.equal(readLook(s).menu, 'top');
  const broken = { getItem() { throw new Error('막힘'); }, setItem() { throw new Error('막힘'); } };
  assert.equal(readLook(broken).menu, 'side');
  assert.equal(saveLook(broken, { menu: 'top' }).menu, 'top');
});

test('moveCard: 같은 칸 안에서만 자리 바꿈, 끝에서는 그대로', () => {
  let l = normalizeLook(null); // L: routine, quote, refl / R: todo, timer, photo
  l = moveCard(l, 'refl', -1);
  assert.deepEqual(layoutCards(l).L, ['routine', 'refl', 'quote']);
  l = moveCard(moveCard(l, 'refl', -1), 'refl', -1);
  assert.deepEqual(layoutCards(l).L, ['refl', 'routine', 'quote']);
  l = moveCard(l, 'timer', -1);
  assert.deepEqual(layoutCards(l).R, ['timer', 'todo']);
});

test('layoutCards: 숨긴 카드 빼고, 1칸·폰이면 한 줄', () => {
  const l = normalizeLook(null);
  assert.deepEqual(layoutCards(l), { L: ['routine', 'quote', 'refl'], R: ['todo', 'timer'] });
  assert.deepEqual(layoutCards(l, { narrow: true }).L, ['routine', 'todo', 'quote', 'timer', 'refl']);
  assert.deepEqual(layoutCards(setLook(l, 'cols', 1)).R, []);
});

test('accentVars: 밤이면 밝은 값, 없으면 null', () => {
  const l = setLook(normalizeLook(null), 'accent', 'forest');
  assert.equal(accentVars(l, false)['--t-accent'], '#2F7A4D');
  assert.equal(accentVars(l, true)['--t-accent'], '#7FBF9A');
  assert.equal(accentVars(normalizeLook(null), false), null);
});

test('effectiveCols: 컴퓨터·넓은 폰·세로 폰', () => {
  const l = normalizeLook(null);
  assert.equal(l.mcols, 2);
  assert.equal(effectiveCols(l, 1366), 2);
  assert.equal(effectiveCols(l, 844), 2);   // 폰 가로
  assert.equal(effectiveCols(l, 673), 1);   // 폴더블 펼침 — 반 폭이 좁아 한 줄
  assert.equal(effectiveCols(l, 768), 2);   // 태블릿 세로
  assert.equal(effectiveCols(l, 390), 1);   // 폰 세로
  assert.equal(effectiveCols(setLook(l, 'mcols', 1), 844), 1);
  assert.equal(effectiveCols(setLook(l, 'cols', 1), 1366), 1);
  assert.equal(effectiveCols(setLook(l, 'cols', 1), 844), 2); // 폰 설정은 따로
  assert.deepEqual(layoutCards(l, { cols: 2 }).R, ['todo', 'timer']);
  assert.deepEqual(layoutCards(l, { cols: 1 }).R, []);
});

test('moveCard: 꺼 둔 카드는 건너뛴다', () => {
  // R: todo, timer, photo(기본 꺼짐) → timer를 끄면 photo를 켜도 todo와 바로 자리를 바꾼다
  let l = setCard(setCard(normalizeLook(null), 'timer', { show: false }), 'photo', { show: true });
  l = moveCard(l, 'photo', -1);
  assert.deepEqual(layoutCards(l).R, ['photo', 'todo']);
  // 오늘의 문장을 끄고 refl을 위로 → routine 위로 바로 올라간다
  let m = setCard(normalizeLook(null), 'quote', { show: false });
  m = moveCard(m, 'refl', -1);
  assert.deepEqual(layoutCards(m).L, ['refl', 'routine']);
});

test('moveCard: 한 줄 화면(세로 폰)에서는 왼쪽·오른쪽 자리와 상관없이 한 칸씩', () => {
  const order = (l) => layoutCards(l, { cols: 1 }).L;
  // 위에 오른쪽 줄 카드(할일)만 있어도 「오늘의 문장」(왼쪽)이 올라간다 — 2026-12-15 소장님 제보
  let l = placeCard(placeCard(normalizeLook(null), 'quote', 'L', 'routine'), 'todo', 'R', 'quote');
  assert.deepEqual(order(l), ['todo', 'quote', 'routine', 'timer', 'refl']);
  l = moveCard(l, 'quote', -1, { cols: 1 });
  assert.deepEqual(order(l), ['quote', 'todo', 'routine', 'timer', 'refl']);
  // 맨 위에서는 그대로, 내려갈 때도 한 칸씩
  assert.deepEqual(order(moveCard(l, 'quote', -1, { cols: 1 })), order(l));
  assert.deepEqual(order(moveCard(l, 'quote', 1, { cols: 1 })), ['todo', 'quote', 'routine', 'timer', 'refl']);
  // 왼쪽·오른쪽 자리는 그대로 남는다(가로로 돌리거나 컴퓨터 폭이면 다시 쓰인다)
  assert.equal(l.cards.find((c) => c.id === 'quote').col, 'L');
});

test('timerPlay: 기본 켬, false만 끔 — 타이머 카드와 따로', () => {
  assert.equal(normalizeLook(null).timerPlay, true);
  assert.equal(normalizeLook({ timerPlay: false }).timerPlay, false);
  assert.equal(normalizeLook({ timerPlay: 'x' }).timerPlay, true);
  const l = setCard(normalizeLook(null), 'timer', { show: false });
  assert.equal(l.timerPlay, true);
});

test('한 줄 전체(W): 위아래로 두 줄 칸과 번갈아 놓인다', () => {
  let l = setCard(normalizeLook(null), 'quote', { col: 'W' });
  // 순서: routine L, todo R, quote W, timer R, refl L
  assert.deepEqual(layoutSegments(l), [
    { type: 'cols', L: ['routine'], R: ['todo'] },
    { type: 'wide', id: 'quote' },
    { type: 'cols', L: ['refl'], R: ['timer'] },
  ]);
  assert.deepEqual(layoutSegments(l, { cols: 1 }), [{ type: 'cols', L: ['routine', 'todo', 'quote', 'timer', 'refl'], R: [] }]);
  assert.equal(normalizeLook({ cards: [{ id: 'quote', col: 'X' }] }).cards[0].col, 'L');
});

test('moveCard: 왼쪽 카드는 한 줄 전체 카드를 넘어 위 칸으로', () => {
  let l = setCard(normalizeLook(null), 'quote', { col: 'W' });
  l = moveCard(l, 'refl', -1); // refl(L) 위 = timer(R) 건너뛰고 quote(W)를 넘음
  assert.deepEqual(layoutSegments(l).slice(0, 2), [{ type: 'cols', L: ['routine', 'refl'], R: ['todo'] }, { type: 'wide', id: 'quote' }]);
  l = moveCard(l, 'quote', -1); // W는 보이는 카드 하나를 넘는다
  assert.equal(layoutSegments(l)[0].type, 'cols');
  assert.deepEqual(l.cards.filter((c) => c.show).map((c) => c.id).slice(0, 4), ['routine', 'todo', 'quote', 'refl']);
});

test('placeCard: 끌어 놓기 — 자리·앞뒤', () => {
  let l = normalizeLook(null);
  l = placeCard(l, 'timer', 'W', 'routine', false);
  assert.deepEqual(layoutSegments(l)[0], { type: 'wide', id: 'timer' });
  l = placeCard(l, 'refl', 'R', 'todo', true);
  assert.deepEqual(layoutSegments(l)[1], { type: 'cols', L: ['routine', 'quote'], R: ['todo', 'refl'] });
  l = placeCard(l, 'routine', 'L', null);
  assert.equal(l.cards.at(-1).id, 'routine');
});

test('사이드바 폭·접기', () => {
  assert.equal(normalizeLook(null).sideW, 216);
  assert.equal(normalizeLook({ sideW: 999 }).sideW, 320);
  assert.equal(normalizeLook({ sideW: 10 }).sideW, 160);
  assert.equal(clampSide('abc'), 216);
  assert.equal(normalizeLook({ sideMin: true }).sideMin, true);
});

test('두 줄 폭 나누기: 30~70%, 기본 50', () => {
  assert.equal(normalizeLook(null).split, 50);
  assert.equal(normalizeLook({ split: 90 }).split, 70);
  assert.equal(normalizeLook({ split: 5 }).split, 30);
  assert.equal(clampSplit('x'), 50);
  assert.equal(normalizeLook({ split: 61.6 }).split, 62);
});

test('체크 모양: 진행중이 맨 앞·기본, v1의 basic은 한 번만 진행중으로', async () => {
  const { CHECKS } = await import('../src/shell/lookPrefs.js');
  assert.equal(CHECKS[0].id, 'progress');
  assert.equal(normalizeLook(null).check, 'progress');
  assert.equal(normalizeLook({ check: 'basic' }).check, 'progress');          // v 없음 = v1 저장값
  assert.equal(normalizeLook({ v: 1, check: 'stamp' }).check, 'stamp');       // 직접 고른 건 그대로
  assert.equal(normalizeLook({ v: 2, check: 'basic' }).check, 'basic');       // 옮긴 뒤 다시 고른 체크는 존중
});

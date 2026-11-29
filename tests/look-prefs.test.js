import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LOOK, normalizeLook, readLook, saveLook, setLook, setCard, moveCard, layoutCards, accentVars, LOOK_KEY, effectiveCols,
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

test('timerPlay: 기본 켬, false만 끔 — 타이머 카드와 따로', () => {
  assert.equal(normalizeLook(null).timerPlay, true);
  assert.equal(normalizeLook({ timerPlay: false }).timerPlay, false);
  assert.equal(normalizeLook({ timerPlay: 'x' }).timerPlay, true);
  const l = setCard(normalizeLook(null), 'timer', { show: false });
  assert.equal(l.timerPlay, true);
});

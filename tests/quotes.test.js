// 오늘의 문장 순수 로직 테스트 (2026-11-29, 장준식)
// 날짜는 문자열로 고정해서 넣는다. Date.now()를 쓰는 테스트는 없다.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isDate, dayNumber, pickIndex, pickQuote, nextOffset, offsetToShow,
  visibleSets, setNote, resolveSet, quotesForSet, cleanMine, readOffset, writeOffset, esc,
  DEFAULT_SET, MINE, MINE_SOURCE, MAX_MINE_LENGTH,
} from '../src/features/quotes/quotePick.js';

const SETS = [
  { id: 'saying', label: '명언', note: null, sort: 2, enabled: true },
  { id: 'book', label: '인생관리', note: '박재현 · 인생관리시스템', sort: 1, enabled: true },
  { id: 'bible', label: '성경', note: '네비게이토 주제별 성경 60구절 · 개역개정', sort: 3, enabled: true },
];
const Q = (set_id, sort, body, extra = {}) => ({ id: `${set_id}-${sort}`, set_id, sort, body, source: `출처${sort}`, topic: null, enabled: true, ...extra });
const QUOTES = [
  Q('book', 3, '셋'), Q('book', 1, '하나'), Q('book', 2, '둘'),
  Q('saying', 1, '명언 하나'),
  Q('bible', 1, '구절 하나', { topic: '새로운 삶 · 말씀' }), Q('bible', 2, '꺼진 구절', { enabled: false }),
];

// ── 날짜 ──
test('날짜 검사: 실제 있는 날만', () => {
  assert.equal(isDate('2026-11-29'), true);
  assert.equal(isDate('2028-02-29'), true);
  for (const bad of ['2026-02-30', '2026-13-01', '2026-1-1', '', null, undefined, '2026-11-29T00:00']) assert.equal(isDate(bad), false, String(bad));
});

test('dayNumber: 1970-01-01=0, 하루에 1씩, 월·연 경계도 1씩', () => {
  assert.equal(dayNumber('1970-01-01'), 0);
  assert.equal(dayNumber('1970-01-02'), 1);
  assert.equal(dayNumber('2026-12-01') - dayNumber('2026-11-30'), 1);
  assert.equal(dayNumber('2027-01-01') - dayNumber('2026-12-31'), 1);
  assert.equal(dayNumber('2028-03-01') - dayNumber('2028-02-29'), 1);
  assert.equal(dayNumber('엉터리'), null);
});

// ── 하루 한 문장 ──
test('같은 날엔 같은 문장, 다음 날은 다음 문장', () => {
  const list = ['a', 'b', 'c', 'd', 'e'];
  const d = '2026-11-29';
  assert.equal(pickQuote(list, d), pickQuote(list, d));
  const i = pickIndex(d, list.length);
  assert.equal(pickIndex('2026-11-30', list.length), (i + 1) % list.length);
  assert.equal(pickIndex('2026-12-01', list.length), (i + 2) % list.length);
});

test('묶음 길이로 순환 — 길이만큼 지나면 같은 문장으로 돌아온다, 그동안 전부 한 번씩', () => {
  const len = 7;
  const start = dayNumber('2026-11-29');
  const seen = new Set();
  for (let k = 0; k < len; k++) {
    const date = new Date((start + k) * 86400000).toISOString().slice(0, 10);
    seen.add(pickIndex(date, len));
  }
  assert.equal(seen.size, len);
  assert.equal(pickIndex('2026-12-06', len), pickIndex('2026-11-29', len));
});

test('고정값: 2026-11-29는 길이 20 묶음에서 번호 6(0부터)', () => {
  // dayNumber('2026-11-29') = 20786 → 20786 % 20 = 6
  assert.equal(dayNumber('2026-11-29'), 20786);
  assert.equal(pickIndex('2026-11-29', 20), 6);
  assert.equal(pickIndex('2026-11-29', 60), 20786 % 60);
});

test('다른 문장: offset이 하나씩 늘고 길이에서 0으로 돌아온다', () => {
  const list = ['a', 'b', 'c'];
  const d = '2026-11-29';
  let off = 0;
  const shown = [];
  for (let k = 0; k < 4; k++) { shown.push(pickQuote(list, d, off)); off = nextOffset(off, list.length); }
  assert.equal(new Set(shown.slice(0, 3)).size, 3);
  assert.equal(shown[3], shown[0]);
  assert.equal(nextOffset(0, 1), 0);
  assert.equal(nextOffset(5, 0), 0);
});

test('빈 묶음: -1 / null, 오류 없음', () => {
  assert.equal(pickIndex('2026-11-29', 0), -1);
  assert.equal(pickQuote([], '2026-11-29'), null);
  assert.equal(pickQuote(undefined, '2026-11-29'), null);
  assert.equal(pickQuote(['a'], '잘못된날'), null);
  assert.equal(pickQuote(['a'], '2026-11-29', 9), 'a');
});

test('offsetToShow: 막 추가한 문장이 그날 보이게 한다', () => {
  const d = '2026-11-29';
  for (const len of [1, 2, 5, 13]) {
    for (let i = 0; i < len; i++) assert.equal(pickIndex(d, len, offsetToShow(d, i, len)), i, `len ${len} i ${i}`);
  }
});

// ── 묶음 ──
test('visibleSets: sort 순 + 맨 끝 내 문장', () => {
  assert.deepEqual(visibleSets(SETS).map((s) => s.id), ['book', 'saying', 'bible', MINE]);
});

test('visibleSets: enabled=false 묶음은 칩을 숨긴다', () => {
  const sets = SETS.map((s) => (s.id === 'bible' ? { ...s, enabled: false } : s));
  assert.deepEqual(visibleSets(sets).map((s) => s.id), ['book', 'saying', MINE]);
  assert.deepEqual(visibleSets([]).map((s) => s.id), [MINE]);
  assert.deepEqual(visibleSets(null).map((s) => s.id), [MINE]);
});

test('성경 설명에는 개역개정이 늘 들어간다', () => {
  assert.equal(setNote(SETS[2]), '네비게이토 주제별 성경 60구절 · 개역개정');
  assert.equal(setNote({ id: 'bible', note: '주제별 60구절' }), '주제별 60구절 · 개역개정');
  assert.equal(setNote({ id: 'bible', note: null }), '개역개정');
  assert.equal(setNote({ id: 'saying', note: null }), null);
});

test('resolveSet: 저장값 → 기본(인생관리) → 첫 칩', () => {
  const v = visibleSets(SETS);
  assert.equal(resolveSet('bible', v), 'bible');
  assert.equal(resolveSet(null, v), DEFAULT_SET);
  assert.equal(resolveSet('없는묶음', v), DEFAULT_SET);
  const noBible = visibleSets(SETS.map((s) => (s.id === 'bible' ? { ...s, enabled: false } : s)));
  assert.equal(resolveSet('bible', noBible), DEFAULT_SET, '꺼진 묶음을 골라 뒀으면 기본으로');
  const noBook = visibleSets(SETS.filter((s) => s.id !== 'book'));
  assert.equal(resolveSet(null, noBook), 'saying');
  assert.equal(resolveSet(null, visibleSets([])), MINE);
});

test('quotesForSet: 묶음별·sort 순·꺼진 문장 제외·topic 유지', () => {
  assert.deepEqual(quotesForSet('book', { quotes: QUOTES }).map((q) => q.body), ['하나', '둘', '셋']);
  const bible = quotesForSet('bible', { quotes: QUOTES });
  assert.equal(bible.length, 1);
  assert.equal(bible[0].topic, '새로운 삶 · 말씀');
  assert.deepEqual(quotesForSet('없음', { quotes: QUOTES }), []);
});

test('quotesForSet(mine): 적은 순서대로, 출처는 「내가 적은 문장」', () => {
  const mine = [
    { id: 'm2', body: '두 번째', created_at: '2026-11-29T02:00:00Z' },
    { id: 'm1', body: '첫 번째', created_at: '2026-11-29T01:00:00Z' },
  ];
  const list = quotesForSet(MINE, { quotes: QUOTES, mine });
  assert.deepEqual(list.map((q) => q.body), ['첫 번째', '두 번째']);
  assert.ok(list.every((q) => q.mine && q.source === MINE_SOURCE));
  assert.deepEqual(quotesForSet(MINE, { quotes: QUOTES, mine: [] }), []);
});

// ── 내 문장 입력 ──
test('cleanMine: 공백 정리, 빈 값·300자 초과 거절', () => {
  assert.deepEqual(cleanMine('  오늘   한 걸음  '), { ok: true, value: '오늘 한 걸음', error: null });
  assert.equal(cleanMine('   ').ok, false);
  assert.equal(cleanMine(null).ok, false);
  assert.equal(cleanMine('가'.repeat(MAX_MINE_LENGTH)).ok, true);
  assert.equal(cleanMine('가'.repeat(MAX_MINE_LENGTH + 1)).ok, false);
});

// ── 다른 문장 기기 저장 ──
test('readOffset/writeOffset: 그날만 유효, 다른 날 값은 버린다', () => {
  let saved = writeOffset(null, '2026-11-29', 'book', 2);
  saved = writeOffset(saved, '2026-11-29', 'bible', 1);
  assert.equal(readOffset(saved, '2026-11-29', 'book'), 2);
  assert.equal(readOffset(saved, '2026-11-29', 'bible'), 1);
  assert.equal(readOffset(saved, '2026-11-29', 'saying'), 0);
  assert.equal(readOffset(saved, '2026-11-30', 'book'), 0, '다음 날은 그날 기본 문장');
  const next = writeOffset(saved, '2026-11-30', 'book', 1);
  assert.deepEqual(next, { date: '2026-11-30', offsets: { book: 1 } });
  assert.equal(readOffset({ date: '2026-11-29', offsets: { book: -3 } }, '2026-11-29', 'book'), 0);
  assert.equal(readOffset('깨진값', '2026-11-29', 'book'), 0);
});

test('esc: 사용자 글을 HTML로 넣지 않는다', () => {
  assert.equal(esc('<img src=x onerror="a">&\''), '&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;');
  assert.equal(esc(null), '');
});

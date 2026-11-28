// 집중 타이머 순수 로직·저장 어댑터 테스트 (2026-11-29, 장준식)
// 시계는 고정값(T0)을 직접 넣는다. Date.now()를 쓰는 테스트는 없다.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PRESETS, clampMinutes, normalizeTarget, targetKey, sameTarget,
  startRun, remainingMs, elapsedMs, isDue, pauseRun, resumeRun,
  creditedMinutes, finishRun, stopRun, extendRun, resolveOnLoad, isValidRun,
  formatClock, formatMinutes, addToDays, spentFrom, totalOf, pruneDays, dateInZone, isDate,
} from '../src/features/focusTimer/timerCore.js';
import { createLocalStore } from '../src/features/focusTimer/timerStore.js';

const T0 = Date.UTC(2026, 10, 29, 1, 0, 0); // 2026-11-29 10:00 KST
const DAY = '2026-11-29';
const S = 1000;
const M = 60 * S;
const todo = { kind: 'todo', id: 42, title: '분기 보고서 초안' };

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    _map: m,
  };
}

// ── 시간 고르기 ──
test('프리셋 칩은 3·5·7·10·15·20·25·30·50분', () => {
  assert.deepEqual(PRESETS, [3, 5, 7, 10, 15, 20, 25, 30, 50]);
});

test('직접 입력은 1~180 정수만 받는다', () => {
  assert.equal(clampMinutes('1'), 1);
  assert.equal(clampMinutes(180), 180);
  assert.equal(clampMinutes(' 45 '), 45);
  for (const bad of [0, 181, -5, 2.5, 'abc', '', null, undefined, NaN]) assert.equal(clampMinutes(bad), null, String(bad));
});

test('대상 정규화: 그냥 집중은 null, id는 문자열', () => {
  assert.equal(normalizeTarget(null), null);
  assert.equal(normalizeTarget({ kind: 'memo', id: 1 }), null);
  assert.equal(normalizeTarget({ kind: 'todo', id: '' }), null);
  assert.deepEqual(normalizeTarget(todo), { kind: 'todo', id: '42', title: '분기 보고서 초안' });
  assert.equal(targetKey('todo', 42), 'todo:42');
  assert.equal(targetKey(todo), 'todo:42');
  assert.ok(sameTarget(todo, { kind: 'todo', id: '42' }));
  assert.ok(!sameTarget(todo, { kind: 'routine', id: '42' }));
});

// ── 시작·남은 시간·끝 ──
test('시작하면 끝 시각 = 지금 + 설정 분', () => {
  const r = startRun({ target: todo, minutes: 3, now: T0, date: DAY });
  assert.equal(r.status, 'running');
  assert.equal(r.endAt, T0 + 3 * M);
  assert.equal(r.totalMs, 3 * M);
  assert.equal(r.date, DAY);
  assert.equal(remainingMs(r, T0), 3 * M);
  assert.equal(remainingMs(r, T0 + 70 * S), 110 * S);
  assert.equal(elapsedMs(r, T0 + 70 * S), 70 * S);
});

test('잘못된 분·날짜로는 시작하지 않는다', () => {
  assert.throws(() => startRun({ minutes: 0, now: T0, date: DAY }), RangeError);
  assert.throws(() => startRun({ minutes: 5, now: T0, date: '2026-13-01' }), TypeError);
});

test('남은 시간은 매번 끝 시각 기준 — 틱이 늦게 와도(백그라운드) 밀리지 않는다', () => {
  const r = startRun({ minutes: 10, now: T0, date: DAY });
  // 틱이 1초마다 오든 5분 만에 한 번 오든 같은 시각엔 같은 값
  assert.equal(remainingMs(r, T0 + 5 * M), 5 * M);
  assert.equal(remainingMs(r, T0 + 5 * M + 300), 5 * M - 300);
});

test('끝 시각을 지나면 남은 시간 0, isDue 참. 시계가 뒤로 가도 전체를 넘지 않는다', () => {
  const r = startRun({ minutes: 3, now: T0, date: DAY });
  assert.equal(isDue(r, T0 + 3 * M - 1), false);
  assert.equal(isDue(r, T0 + 3 * M), true);
  assert.equal(remainingMs(r, T0 + 99 * M), 0);
  assert.equal(remainingMs(r, T0 - 10 * M), 3 * M);
});

test('끝까지 하면 설정한 분 전체가 쌓인다', () => {
  const r = startRun({ target: todo, minutes: 25, now: T0, date: DAY });
  const done = finishRun(r);
  assert.equal(done.status, 'done');
  assert.equal(done.minutes, 25);
  assert.deepEqual(done.target, normalizeTarget(todo));
});

// ── 멈춤 ──
test('멈춤 동안은 줄지 않고 끝나지도 않는다. 계속하면 남은 만큼 다시 간다', () => {
  let r = startRun({ minutes: 5, now: T0, date: DAY });
  r = pauseRun(r, T0 + 2 * M);
  assert.equal(r.status, 'paused');
  assert.equal(remainingMs(r, T0 + 60 * M), 3 * M);
  assert.equal(isDue(r, T0 + 60 * M), false);
  r = resumeRun(r, T0 + 60 * M);
  assert.equal(r.endAt, T0 + 63 * M);
  assert.equal(remainingMs(r, T0 + 61 * M), 2 * M);
});

// ── 중간 그만: 1분 규칙 ──
test('1분 규칙: 분 단위 버림 — 59초 0분, 60초 1분, 119초 1분, 125초 2분', () => {
  assert.equal(creditedMinutes(0), 0);
  assert.equal(creditedMinutes(59 * S), 0);
  assert.equal(creditedMinutes(59.999 * S), 0);
  assert.equal(creditedMinutes(60 * S), 1);
  assert.equal(creditedMinutes(119 * S), 1);
  assert.equal(creditedMinutes(125 * S), 2);
  assert.equal(creditedMinutes(-5), 0);
});

test('중간에 그만두면 한 만큼(버림)만 쌓는다', () => {
  const r = startRun({ target: todo, minutes: 25, now: T0, date: DAY });
  assert.deepEqual(stopRun(r, T0 + 30 * S), { minutes: 0, elapsedMs: 30 * S });
  assert.equal(stopRun(r, T0 + 7 * M + 50 * S).minutes, 7);
  // 멈춘 뒤 그만: 멈춘 시점까지만
  const p = pauseRun(r, T0 + 4 * M + 10 * S);
  assert.equal(stopRun(p, T0 + 90 * M).minutes, 4);
  // 끝난 뒤 그만은 0 (이미 쌓았다 — 두 번 쌓지 않는다)
  assert.equal(stopRun(finishRun(r), T0 + 99 * M).minutes, 0);
});

// ── ○분 더 ──
test('끝난 뒤 ○분 더: 같은 대상으로 새 타이머, 새로 쌓인다', () => {
  const done = finishRun(startRun({ target: todo, minutes: 3, now: T0, date: DAY }));
  const more = extendRun(done, 5, T0 + 4 * M, DAY);
  assert.equal(more.status, 'running');
  assert.deepEqual(more.target, done.target);
  assert.equal(more.endAt, T0 + 9 * M);
  assert.notEqual(more.id, done.id);
  assert.equal(finishRun(more).minutes, 5);
});

// ── 새로고침 뒤 이어 가기 ──
test('다시 열었을 때 아직 안 끝났으면 남은 시간으로 이어 간다', () => {
  const r = startRun({ target: todo, minutes: 10, now: T0, date: DAY });
  const saved = JSON.parse(JSON.stringify(r)); // 저장소 왕복
  const { run, due } = resolveOnLoad(saved, T0 + 4 * M);
  assert.equal(due, false);
  assert.equal(run.status, 'running');
  assert.equal(remainingMs(run, T0 + 4 * M), 6 * M);
});

test('닫혀 있는 동안 끝났으면 다시 열 때 done(끝 질문) + 전체 분 누적 신호', () => {
  const r = startRun({ target: todo, minutes: 3, now: T0, date: DAY });
  const { run, due } = resolveOnLoad(JSON.parse(JSON.stringify(r)), T0 + 3 * 60 * M);
  assert.equal(due, true);
  assert.equal(run.status, 'done');
  assert.equal(run.minutes, 3);
  assert.equal(run.date, DAY); // 시작한 날에 쌓는다
});

test('이미 done으로 저장된 것을 다시 열면 질문만 다시 띄우고 누적 신호는 없다(두 번 쌓지 않음)', () => {
  const done = finishRun(startRun({ target: todo, minutes: 3, now: T0, date: DAY }));
  const { run, due } = resolveOnLoad(JSON.parse(JSON.stringify(done)), T0 + 99 * M);
  assert.equal(due, false);
  assert.equal(run.status, 'done');
});

test('멈춘 채 저장된 것은 아무리 지나도 멈춘 그대로', () => {
  const p = pauseRun(startRun({ minutes: 5, now: T0, date: DAY }), T0 + M);
  const { run, due } = resolveOnLoad(p, T0 + 24 * 60 * M);
  assert.equal(due, false);
  assert.equal(remainingMs(run, T0 + 24 * 60 * M), 4 * M);
});

test('깨진 저장값은 버린다', () => {
  for (const bad of [null, 'x', {}, { v: 1, status: 'running', totalMs: 1000, date: DAY }, { v: 2, status: 'running', totalMs: 1, endAt: 1, date: DAY }]) {
    assert.equal(isValidRun(bad), false);
    assert.deepEqual(resolveOnLoad(bad, T0), { run: null, due: false });
  }
});

// ── 표시 ──
test('시계 표시: 초 올림, 60분 이상은 시:분:초', () => {
  assert.equal(formatClock(3 * M), '03:00');
  assert.equal(formatClock(179_200), '03:00');
  assert.equal(formatClock(200), '00:01');
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(90 * M), '1:30:00');
});

test('분 표시: 40분 · 1시간 · 1시간 5분', () => {
  assert.equal(formatMinutes(0), '0분');
  assert.equal(formatMinutes(40), '40분');
  assert.equal(formatMinutes(60), '1시간');
  assert.equal(formatMinutes(65), '1시간 5분');
});

// ── 날짜별 누적·하루 합계·90일 정리 ──
test('날짜별 누적과 하루 합계', () => {
  let d = {};
  d = addToDays(d, DAY, 'todo:42', 25);
  d = addToDays(d, DAY, 'todo:42', 15);
  d = addToDays(d, DAY, 'routine:7', 10);
  d = addToDays(d, '2026-11-28', 'todo:42', 30);
  d = addToDays(d, DAY, 'todo:9', 0); // 0분은 기록하지 않는다
  assert.equal(spentFrom(d, DAY, 'todo:42'), 40);
  assert.equal(spentFrom(d, DAY, 'todo:9'), 0);
  assert.equal(totalOf(d, DAY), 50);
  assert.equal(totalOf(d, '2026-11-28'), 30);
  assert.equal(totalOf(d, '2026-01-01'), 0);
  assert.equal('todo:9' in d[DAY], false);
});

test('90일 정리: 90일 전까지 남기고 91일 전부터 지운다. 이상한 키도 지운다', () => {
  const d = {
    '2026-11-29': { 'todo:1': 5 },
    '2026-08-31': { 'todo:1': 5 }, // 90일 전
    '2026-08-30': { 'todo:1': 5 }, // 91일 전
    '2025-01-01': { 'todo:1': 5 },
    'garbage': { 'todo:1': 5 },
    '2026-02-30': { 'todo:1': 5 },
  };
  const out = pruneDays(d, DAY);
  assert.deepEqual(Object.keys(out).sort(), ['2026-08-31', '2026-11-29']);
});

test('날짜는 Asia/Seoul 기준 — UTC 15시는 서울 다음 날', () => {
  assert.equal(dateInZone(Date.UTC(2026, 10, 29, 14, 59), 'Asia/Seoul'), '2026-11-29');
  assert.equal(dateInZone(Date.UTC(2026, 10, 29, 15, 0), 'Asia/Seoul'), '2026-11-30');
  assert.ok(isDate('2026-11-29'));
  assert.ok(!isDate('2026-11-31'));
});

// ── 저장 어댑터 ──
test('기기 저장: 접두 led-focus-, 날짜별 {date: {"todo:ID": 분}} 모양', () => {
  const ls = memStorage();
  const store = createLocalStore({ storage: ls });
  assert.equal(store.addSpent('todo', 42, DAY, 25), 25);
  assert.equal(store.addSpent('todo', '42', DAY, 15), 40);
  store.addSpent('routine', 7, DAY, 10);
  assert.equal(store.getSpent('todo', 42, DAY), 40);
  assert.equal(store.getDayTotal(DAY), 50);
  assert.deepEqual(JSON.parse(ls.getItem('led-focus-spent')), { [DAY]: { 'todo:42': 40, 'routine:7': 10 } });
  for (const k of ls._map.keys()) assert.ok(k.startsWith('led-focus-'), k);
});

test('기기 저장: 진행 중 타이머 저장·불러오기·지우기, 깨진 값은 null', () => {
  const ls = memStorage();
  const store = createLocalStore({ storage: ls });
  assert.equal(store.loadRunning(), null);
  const r = startRun({ target: todo, minutes: 5, now: T0, date: DAY });
  store.saveRunning(r);
  assert.deepEqual(store.loadRunning(), r);
  store.clearRunning();
  assert.equal(store.loadRunning(), null);
  ls.setItem('led-focus-running', '{깨짐');
  assert.equal(store.loadRunning(), null);
});

test('기기 저장: prune은 90일 지난 날짜를 실제로 지운다', () => {
  const ls = memStorage();
  const store = createLocalStore({ storage: ls });
  store.addSpent('todo', 1, '2026-08-01', 10);
  store.addSpent('todo', 1, DAY, 10);
  store.prune(DAY);
  assert.deepEqual(Object.keys(JSON.parse(ls.getItem('led-focus-spent'))), [DAY]);
});

test('기기 저장: 저장소가 던져도(사생활 보호 모드) 메모리로 계속 동작한다', () => {
  const boom = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('denied'); } };
  const store = createLocalStore({ storage: boom });
  assert.doesNotThrow(() => store.addSpent('todo', 1, DAY, 5));
  assert.equal(store.getSpent('todo', 1, DAY), 5);
  const r = startRun({ minutes: 3, now: T0, date: DAY });
  store.saveRunning(r);
  assert.deepEqual(store.loadRunning(), r);
  store.setPref('sound', false);
  assert.equal(store.getPref('sound'), false);
  assert.doesNotThrow(() => store.clearRunning());
  // 저장소가 아예 없을 때(null)도
  const none = createLocalStore({ storage: null });
  assert.equal(none.addSpent('todo', 1, DAY, 3), 3);
});

test('설정: 소리 끄기를 기억한다', () => {
  const ls = memStorage();
  const a = createLocalStore({ storage: ls });
  assert.equal(a.getPref('sound'), undefined);
  a.setPref('sound', false);
  assert.equal(createLocalStore({ storage: ls }).getPref('sound'), false);
});

test('시나리오: 3분 끝 → 5분 더 중 2분 30초에 그만 → 하루 합계 5분', () => {
  const store = createLocalStore({ storage: memStorage() });
  let r = startRun({ target: todo, minutes: 3, now: T0, date: DAY });
  const loaded = resolveOnLoad(r, T0 + 3 * M);
  assert.ok(loaded.due);
  store.addSpent(todo.kind, todo.id, loaded.run.date, loaded.run.minutes);
  r = extendRun(loaded.run, 5, T0 + 3 * M + 10 * S, DAY);
  const { minutes } = stopRun(r, T0 + 3 * M + 10 * S + 150 * S);
  assert.equal(minutes, 2);
  store.addSpent(todo.kind, todo.id, r.date, minutes);
  assert.equal(store.getSpent('todo', 42, DAY), 5);
  assert.equal(store.getDayTotal(DAY), 5);
});

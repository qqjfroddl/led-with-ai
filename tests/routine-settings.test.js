// 루틴 세부 설정 순수 로직 테스트 (2026-11-29, 장준식)
// 저장기는 가짜 시계(수동 타이머)와 손으로 끝내는 저장 Promise로 시험한다.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  rowKey, esc, normalizeTime, normalizeSetting, applyChange, sameSetting,
  buildRows, countRows, createRowSaver,
} from '../src/features/routineSettings/settingsLogic.js';

// ── 줄 목록 ──
test('시간대 순서(모닝→데이타임→나이트), 빈 시간대는 빠진다, 공백·빈 제목 정리', () => {
  const g = buildRows({ night: [' 성찰노트 ', ''], morning: ['물 한 잔', null], daytime: [] });
  assert.deepEqual(g.map((x) => x.slot), ['morning', 'night']);
  assert.deepEqual(g.map((x) => x.label), ['모닝', '나이트']);
  assert.equal(g[1].items[0].title, '성찰노트');
  assert.equal(countRows(g), 2);
});

test('주말 같은 제목은 한 줄로 합치고, 주말에만 있는 것은 뒤에 붙는다', () => {
  const g = buildRows({
    morning: ['물 한 잔', '스트레칭', '물 한 잔'],
    weekend: { morning: ['물 한 잔', '대청소'], night: ['성찰노트'] },
  });
  const m = g.find((x) => x.slot === 'morning').items;
  assert.deepEqual(m.map((x) => [x.title, x.weekday, x.weekend]), [
    ['물 한 잔', true, true], ['스트레칭', true, false], ['대청소', false, true],
  ]);
  assert.equal(g.find((x) => x.slot === 'night').items[0].weekend, true);
  assert.equal(countRows(g), 4);
});

test('루틴이 없거나 모양이 이상해도 빈 목록', () => {
  assert.deepEqual(buildRows(undefined), []);
  assert.deepEqual(buildRows({ morning: 'x', weekend: null }), []);
});

test('열쇠는 repo settingKey 모양(시간대 + NUL + 다듬은 제목)', () => {
  assert.equal(rowKey('night', ' 성찰노트 '), 'night\u0000성찰노트');
});

test('이스케이프', () => {
  assert.equal(esc('<b>"a"&\'</b>'), '&lt;b&gt;&quot;a&quot;&amp;&#39;&lt;/b&gt;');
});

// ── 설정 값 ──
test('시각 정규화: HH:MM:SS → HH:MM, 잘못된 값은 null', () => {
  assert.equal(normalizeTime('07:30:00'), '07:30');
  assert.equal(normalizeTime('23:59'), '23:59');
  for (const bad of ['', null, '24:00', '7:30', 'abc', '12:60']) assert.equal(normalizeTime(bad), null, String(bad));
});

test('기본 설정: 영역 선택 안 함·시각 없음·알림 끔·성찰 연결 끔', () => {
  assert.deepEqual(normalizeSetting(null), { area: null, time_of_day: null, remind: false, reflection_link: false });
  assert.equal(normalizeSetting({ area: 'nope' }).area, null);
  assert.equal(normalizeSetting({ remind: true }).remind, false, '시각 없는 알림은 꺼진 것으로 읽는다');
});

test('알림은 시각이 있어야 켜지고, 시각을 지우면 꺼진다', () => {
  let s = normalizeSetting(null);
  s = applyChange(s, 'remind', true);
  assert.equal(s.remind, false);
  s = applyChange(s, 'time', '07:00');
  s = applyChange(s, 'remind', true);
  assert.deepEqual(s, { area: null, time_of_day: '07:00', remind: true, reflection_link: false });
  s = applyChange(s, 'time', '');
  assert.equal(s.remind, false);
  assert.equal(s.time_of_day, null);
});

test('영역·성찰 연결 바꾸기, 원본은 그대로', () => {
  const a = normalizeSetting(null);
  const b = applyChange(a, 'area', 'self_dev');
  const c = applyChange(b, 'reflection', true);
  assert.equal(a.area, null);
  assert.equal(c.area, 'self_dev');
  assert.equal(c.reflection_link, true);
  assert.equal(applyChange(c, 'area', '').area, null);
  assert.ok(sameSetting(c, { ...c, time_of_day: null }));
  assert.throws(() => applyChange(a, 'minutes', 3));
});

// ── 저장기 ──
function fakeClock() {
  let id = 0; const timers = new Map();
  return {
    setTimer: (fn, ms) => { id += 1; timers.set(id, fn); return id; },
    clearTimer: (h) => timers.delete(h),
    fire() { const list = [...timers.values()]; timers.clear(); list.forEach((f) => f()); },
    get count() { return timers.size; },
  };
}
function deferredSave() {
  const calls = [];
  const save = (v) => new Promise((resolve, reject) => calls.push({ v, resolve, reject }));
  return { save, calls };
}
const tick = () => new Promise((r) => setImmediate(r));

test('연달아 바꾸면 마지막 값 한 번만 저장', async () => {
  const c = fakeClock(); const d = deferredSave(); const st = [];
  const s = createRowSaver({ save: d.save, setTimer: c.setTimer, clearTimer: c.clearTimer, onStatus: (x) => st.push(x) });
  s.schedule({ n: 1 }); s.schedule({ n: 2 }); s.schedule({ n: 3 });
  assert.equal(c.count, 1, '타이머는 하나만');
  assert.equal(s.status, 'waiting');
  c.fire(); await tick();
  assert.equal(d.calls.length, 1);
  assert.deepEqual(d.calls[0].v, { n: 3 });
  assert.equal(s.status, 'saving');
  d.calls[0].resolve(); await tick();
  assert.equal(s.status, 'saved');
  assert.deepEqual(st, ['waiting', 'waiting', 'waiting', 'saving', 'saved']);
});

test('저장 중에 또 바뀌면 동시에 보내지 않고, 끝난 뒤 마지막 값을 한 번 더', async () => {
  const c = fakeClock(); const d = deferredSave();
  const s = createRowSaver({ save: d.save, setTimer: c.setTimer, clearTimer: c.clearTimer });
  s.schedule('a'); c.fire(); await tick();
  s.schedule('b'); s.schedule('c'); c.fire(); await tick();
  assert.equal(d.calls.length, 1, '진행 중에는 두 번째 저장을 안 보낸다');
  assert.equal(s.status, 'saving');
  d.calls[0].resolve(); await tick();
  assert.equal(d.calls.length, 2);
  assert.equal(d.calls[1].v, 'c');
  d.calls[1].resolve(); await tick();
  assert.equal(s.status, 'saved');
});

test('실패하면 error, 다시는 같은 값으로, 저장 중 다시는 무시', async () => {
  const c = fakeClock(); const d = deferredSave();
  const s = createRowSaver({ save: d.save, setTimer: c.setTimer, clearTimer: c.clearTimer });
  s.schedule('x'); c.fire(); await tick();
  d.calls[0].reject(new Error('net')); await tick();
  assert.equal(s.status, 'error');
  assert.equal(s.error.message, 'net');
  s.retry(); s.retry(); await tick();
  assert.equal(d.calls.length, 2, '중복 클릭은 한 번만');
  assert.equal(d.calls[1].v, 'x');
  d.calls[1].resolve(); await tick();
  assert.equal(s.status, 'saved');
  s.retry(); await tick();
  assert.equal(d.calls.length, 2, '저장할 것이 없으면 다시도 안 보낸다');
});

test('flush는 기다리던 값을 바로 보낸다, close 뒤에는 새 예약이 안 돈다', async () => {
  const c = fakeClock(); const d = deferredSave();
  const s = createRowSaver({ save: d.save, setTimer: c.setTimer, clearTimer: c.clearTimer });
  s.schedule('y'); s.flush(); await tick();
  assert.equal(c.count, 0);
  assert.equal(d.calls.length, 1);
  s.close(); s.schedule('z');
  assert.equal(c.count, 0);
  d.calls[0].resolve(); await tick();
  assert.equal(d.calls.length, 2, '진행 중 들어온 마지막 값은 끝난 뒤 보낸다(잃지 않게)');
});

test('실패 알림을 받을 때 busy=false(다시 버튼이 눌린다), 저장 함수가 바로 throw 해도 멈추지 않는다', async () => {
  const c = fakeClock(); const seen = [];
  const s = createRowSaver({
    save: () => { throw new Error('sync'); },
    setTimer: c.setTimer, clearTimer: c.clearTimer,
    onStatus: (st) => seen.push([st, s.busy]),
  });
  s.schedule('v'); c.fire(); await tick();
  assert.equal(s.status, 'error');
  assert.deepEqual(seen.at(-1), ['error', false]);
  assert.equal(s.busy, false);
});

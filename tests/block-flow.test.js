// 9블록 한 걸음씩 쓰기 — 걸음·저장할 일·AI 후보 넣기 (src/features/blockFlow/flowModel.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { cellsFrom, cellsForStep, areasForStep, countFilled, nextStep, valueOf, changesFrom, copyable, applyPick, aiFresh, keywordChips, askText, PEOPLE } from '../src/features/blockFlow/flowModel.js';

const at = { year: 2026, month: '2026-12-01' };
const block = (id, domain, position, keyword, meaning = null) => ({ id, domain, position, keyword, meaning, status: 'active' });
const goal = (block_id, year, text, status = 'in_progress') => ({ id: `g-${block_id}-${year}`, block_id, year, goal: text, status });
const data = {
  blocks: [block('a', 'self_dev', 1, '건강', '오래 쓰는 몸'), block('b', 'relationship', 2, '가족')],
  goals: [goal('a', 2026, '주 3회 걷기, 5kg 감량'), goal('a', 2025, '금연'), goal('b', 2026, '여행', 'dropped')],
  plans: [{ id: 'p', block_id: 'a', month_start: '2026-12-01', plan_text: '점심 뒤 걷기' }],
};

test('9칸: 자리·목표 줄 나눔·지난해 목표, 빈 칸도 자리를 지킨다', () => {
  const c = cellsFrom(data, at);
  assert.equal(c.length, 9);
  assert.deepEqual([c[0].goal, c[0].lastGoal, c[0].plan], ['주 3회 걷기\n5kg 감량', '금연', '점심 뒤 걷기']);
  assert.deepEqual([c[4].id, c[4].area, c[4].position, c[4].goal], ['b', 1, 2, '']);
  assert.equal(c[8].id, null);
  assert.equal(cellsFrom(data, { year: 2027, month: '2026-12-01' })[0].monthGoal, '주 3회 걷기\n5kg 감량'); // 12월 계획 위에는 그해 목표
});

test('의미부터는 키워드가 있는 칸·영역만 묻는다', () => {
  const c = cellsFrom(data, at);
  assert.deepEqual(areasForStep(c, 0), [0, 1, 2]);
  assert.deepEqual(areasForStep(c, 1), [0, 1]);
  assert.deepEqual(cellsForStep(c, 1, 1).map((x) => x.i), [4]);
});

test('다음 걸음: 마지막으로 적은 걸음의 다음, 이달 계획까지 적었으면 재촉하지 않는다', () => {
  const only = (blocks, goals = [], plans = []) => nextStep(cellsFrom({ blocks, goals, plans }, at));
  assert.equal(only([]), 0);
  assert.equal(only([block('b', 'relationship', 2, '가족')]), 1);
  assert.equal(only(data.blocks), 2);
  assert.equal(only([block('b', 'relationship', 2, '가족')], [goal('b', 2026, '여행')]), 3); // 의미를 건너뛴 사람
  assert.equal(only(data.blocks, data.goals, data.plans), null);
  assert.equal(nextStep(cellsFrom(data, { year: 2027, month: '2027-01-01' })), 2); // 새해가 되면 올해 목표부터
});

test('작년 목표·지난달 계획 복사: 빈 칸만, 닫은 목표·지난 해·지난 달은 빼고, 지난달이 아닌 자료는 쓰지 않는다', () => {
  const view = { year: 2027, month: '2027-01-01', prevPlans: data.plans };
  const c = cellsFrom(data, view); const o = { ...view, today: '2027-01-01' };
  const got = (cells, key, opt = o) => copyable(cells, key, opt).map((x) => [x.id, x.value]);
  assert.deepEqual(got(c, 'goal'), [['a', '주 3회 걷기\n5kg 감량']]); // b의 작년 목표는 「바꿈」으로 닫혔다
  assert.deepEqual(got(c, 'plan'), [['a', '점심 뒤 걷기']]);
  assert.deepEqual(got(c, 'keyword'), []);
  assert.deepEqual(got(cellsFrom({ ...data, goals: [...data.goals, goal('a', 2027, '새 목표')] }, view), 'goal'), []); // 이미 적은 칸
  assert.deepEqual(got(c, 'goal', { ...o, draft: { 'goal:0': '쓰는 중' } }), []);
  assert.deepEqual(got(c, 'goal', { ...o, today: '2028-01-01' }), []);
  assert.deepEqual(got(c, 'plan', { ...o, today: '2027-02-01' }), []);
  assert.deepEqual(got(cellsFrom(data, { ...view, month: '2027-02-01' }), 'plan', { ...o, month: '2027-02-01' }), []); // 12월 계획을 2월에 넣지 않는다
});

test('저장할 일: 바뀐 칸만, 키워드부터, 공백 차이는 바뀐 것이 아니다', () => {
  const c = cellsFrom(data, at);
  const { ops } = changesFrom(c, { 'plan:0': '점심 뒤 걷기 ', 'goal:0': '주 3회 걷기\n5kg 감량', 'meaning:4': ' 곁에  있는 사람 ', 'keyword:8': '저축' });
  assert.deepEqual(ops.map((o) => [o.key, o.i, o.type, o.value]), [['keyword', 8, 'set', '저축'], ['meaning', 4, 'set', '곁에 있는 사람']]);
  assert.deepEqual(changesFrom(c, {}).ops, []);
});

test('지우기: 목표·계획·의미는 비우고, 쓰던 블록의 단어는 지우지 못하고, 방금 만든 빈 블록만 자리를 비운다', () => {
  const c = cellsFrom(data, at);
  assert.deepEqual(changesFrom(c, { 'goal:0': '', 'plan:0': ' ', 'goal:4': '' }).ops.map((o) => [o.key, o.type]), [['goal', 'clear'], ['plan', 'clear']]);
  assert.match(changesFrom(c, { 'keyword:0': '' }, ['a']).error, /「건강」 칸의 단어가 비었습니다/); // 의미·목표가 있다
  assert.match(changesFrom(c, { 'keyword:4': '' }).error, /「가족」/);
  assert.equal(changesFrom(c, { 'keyword:4': '' }, ['b']).ops[0].type, 'release');
  assert.match(changesFrom(c, { 'keyword:4': '', 'meaning:4': '쓰는 중' }, ['b']).error, /「가족」/);
});

test('한 칸이라도 잘못되면 아무것도 저장하지 않는다. 없어진 블록의 글은 건너뛴다', () => {
  const c = cellsFrom(data, at);
  const r = changesFrom(c, { 'meaning:0': '새 글', 'meaning:4': '가'.repeat(121) });
  assert.equal(r.ops, undefined); assert.deepEqual([r.key, r.i], ['meaning', 4]);
  assert.deepEqual(changesFrom(c, { 'goal:7': '없는 칸' }).ops, []);
});

test('AI 후보 넣기: 의미는 바꾸고, 계획은 한 줄씩 더하거나 그 줄을 고친다', () => {
  assert.equal(applyPick({ kind: 'meaning', value: '옛 글', text: '새 글' }), '새 글');
  assert.equal(applyPick({ kind: 'plan', value: '· 걷기', text: '물 마시기' }), '· 걷기\n· 물 마시기');
  assert.equal(applyPick({ kind: 'plan', value: '· 운동\n· 책', text: '점심 뒤 걷기', replaces: '운동' }), '· 점심 뒤 걷기\n· 책');
  assert.equal(applyPick({ kind: 'plan', value: '걷기', text: '걷기' }), '걷기');
});

test('올해 목표 AI 후보: 세 개를 누르면 세 줄이 쌓이고, 다시 누른 줄만 빠진다', () => {
  const offered = ['주 2회, 20분씩 걷기', '주 3회 걷기', '10월까지 10km 완주하기'];
  const pick = (value, text) => applyPick({ kind: 'goal', value, text, offered });
  let v = offered.reduce(pick, '');
  assert.equal(v, offered.join('\n')); // 쉼표가 든 첫 후보도 한 줄 그대로
  v = pick(v, offered[1]);
  assert.equal(v, `${offered[0]}\n${offered[2]}`);
  assert.equal(pick(offered[0], offered[0]), ''); // 하나뿐일 때 다시 누르면 비운다
  assert.equal(pick('살 빼기', offered[1]), '살 빼기\n주 3회 걷기'); // 직접 쓴 줄은 지우지 않는다
  assert.equal(pick('운동, 금연', offered[1]), '운동\n금연\n주 3회 걷기'); // 쉼표로 적은 옛 목표
  assert.equal(applyPick({ kind: 'goal', value: offered[0], text: '새 후보', offered: ['새 후보'] }).split('\n').at(-1), '새 후보');
});

test('받아 둔 AI 후보는 글을 직접 고치기 전까지 다시 쓴다(횟수를 아낀다)', () => {
  const e = { seen: '', after: '고른 글' };
  assert.ok(aiFresh(e, '')); assert.ok(aiFresh(e, '고른 글'));
  assert.ok(!aiFresh(e, '고른 글을 고침')); assert.ok(!aiFresh(undefined, ''));
});

test('예시 두 사람 9칸이 다 차 있고, 눌러 넣는 단어는 이미 쓴 것을 뺀다', () => {
  for (const p of Object.values(PEOPLE)) {
    assert.equal(p.cells.length, 9);
    p.cells.forEach((c) => ['keyword', 'meaning', 'goal', 'plan'].forEach((k) => assert.ok(c[k], `${p.name} ${c.keyword} ${k}`)));
  }
  assert.ok(!keywordChips(0, 'work', ['독 서']).includes('독서'));
  assert.ok(keywordChips(2, 'stu', []).includes('전공 공부'));
  assert.ok(!keywordChips(2, 'work', []).includes('전공 공부'));
  assert.equal(askText(2, 0, { who: 'work', ...at }), '2026년에 무엇을 이루고 싶나요?');
  assert.equal(askText(3, 0, { who: 'work', ...at }), '12월에는 무엇을 할까요?');
  assert.equal(countFilled(cellsFrom(data, at), 0), 2);
  assert.equal(valueOf(cellsFrom(data, at)[0], 'keyword', { 'keyword:0': '' }), ''); // 지운 글도 쓰던 글이다
});

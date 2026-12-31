import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGrid, orderedBlocks, hasAnyBlock, currentGoal, goalHistory, planFor,
  monthStartOf, shiftMonth, cleanKeyword, cleanMeaning, cleanGoal, cleanPlan, goalLines, goalOneLine, goalYears,
  splitByBlock, isRecurringActive, describeRepeat, formatMonthDay, LIMITS,
} from '../src/utils/lifeBlocks.js';

const b = (id, domain, position, status = 'active') => ({ id, domain, position, status, keyword: id });

test('buildGrid: 영역별 3칸, 빈 칸은 null, 내려놓은 블록은 빠짐', () => {
  const g = buildGrid([b('a', 'self_dev', 2), b('x', 'self_dev', 1, 'released'), b('c', 'work_finance', 3)]);
  assert.deepEqual(g.self_dev.map((v) => v?.id ?? null), [null, 'a', null]);
  assert.deepEqual(g.relationship, [null, null, null]);
  assert.equal(g.work_finance[2].id, 'c');
});

test('buildGrid: 잘못된 자리·영역은 무시, 같은 자리 중복은 첫 것만', () => {
  const g = buildGrid([b('a', 'self_dev', 4), b('b', 'hobby', 1), b('c', 'self_dev', 1), b('d', 'self_dev', 1)]);
  assert.equal(g.self_dev[0].id, 'c');
  assert.equal(g.self_dev.filter(Boolean).length, 1);
});

test('orderedBlocks: 지도 순서(영역 → 자리)', () => {
  const list = orderedBlocks([b('w1', 'work_finance', 1), b('s2', 'self_dev', 2), b('r1', 'relationship', 1), b('s1', 'self_dev', 1)]);
  assert.deepEqual(list.map((x) => x.id), ['s1', 's2', 'r1', 'w1']);
});

test('hasAnyBlock', () => {
  assert.equal(hasAnyBlock([]), false);
  assert.equal(hasAnyBlock([b('a', 'self_dev', 1, 'released')]), false);
  assert.equal(hasAnyBlock([b('a', 'self_dev', 1)]), true);
});

test('currentGoal / goalHistory: 진행 중 1개 + 이력 최근순', () => {
  const goals = [
    { id: 1, block_id: 'a', year: 2026, status: 'dropped', finished_at: '2026-03-01' },
    { id: 2, block_id: 'a', year: 2026, status: 'done', finished_at: '2026-06-01' },
    { id: 3, block_id: 'a', year: 2026, status: 'in_progress', finished_at: null },
    { id: 4, block_id: 'a', year: 2027, status: 'in_progress' },
    { id: 5, block_id: 'b', year: 2026, status: 'in_progress' },
  ];
  assert.equal(currentGoal(goals, 'a', 2026).id, 3);
  assert.equal(currentGoal(goals, 'a', '2027').id, 4);
  assert.equal(currentGoal(goals, 'z', 2026), null);
  assert.deepEqual(goalHistory(goals, 'a', 2026).map((g) => g.id), [2, 1]);
});

test('planFor', () => {
  const plans = [{ block_id: 'a', month_start: '2026-12-01', plan_text: 'x' }];
  assert.equal(planFor(plans, 'a', '2026-12-01').plan_text, 'x');
  assert.equal(planFor(plans, 'a', '2026-11-01'), null);
});

test('monthStartOf / shiftMonth: 해 넘김 포함', () => {
  assert.equal(monthStartOf('2026-12-29'), '2026-12-01');
  assert.throws(() => monthStartOf('어제'));
  assert.equal(shiftMonth('2026-12-01', 1), '2027-01-01');
  assert.equal(shiftMonth('2027-01-01', -1), '2026-12-01');
  assert.equal(shiftMonth('2026-05-01', -17), '2024-12-01');
});

test('cleanKeyword: 앞뒤 공백·연속 공백 정리, 빈 값·길이 초과 거부', () => {
  assert.deepEqual(cleanKeyword('  건강   관리 '), { ok: true, value: '건강 관리' });
  assert.equal(cleanKeyword('   ').ok, false);
  assert.equal(cleanKeyword('가'.repeat(LIMITS.keyword + 1)).ok, false);
  assert.equal(cleanKeyword('가'.repeat(LIMITS.keyword)).ok, true);
});

test('cleanMeaning: 선택 입력 — 비면 null', () => {
  assert.deepEqual(cleanMeaning(''), { ok: true, value: null });
  assert.equal(cleanMeaning('가'.repeat(LIMITS.meaning + 1)).ok, false);
});

test('cleanGoal / cleanPlan', () => {
  assert.equal(cleanGoal(' ').ok, false);
  assert.deepEqual(cleanGoal(' 중성지방 낮추기 '), { ok: true, value: '중성지방 낮추기' });
  assert.deepEqual(cleanPlan('  \n '), { ok: true, value: null });
  assert.deepEqual(cleanPlan('· 하나\n· 둘\n\n'), { ok: true, value: '· 하나\n· 둘' });
  assert.equal(cleanPlan('가'.repeat(LIMITS.plan + 1)).ok, false);
});

test('splitByBlock: 사용 중 블록에 걸린 것만 묶고, 내려놓은 블록·없음은 안 걸린 것', () => {
  const blocks = [b('a', 'self_dev', 1), b('old', 'self_dev', 2, 'released')];
  const items = [{ id: 1, block_id: 'a' }, { id: 2, block_id: null }, { id: 3, block_id: 'old' }, { id: 4, block_id: 'a' }];
  const { byBlock, unlinked } = splitByBlock(items, blocks);
  assert.deepEqual(byBlock.get('a').map((i) => i.id), [1, 4]);
  assert.deepEqual(unlinked.map((i) => i.id), [2, 3]);
});

test('isRecurringActive / describeRepeat', () => {
  assert.equal(isRecurringActive({ end_date: null }, '2026-12-01'), true);
  assert.equal(isRecurringActive({ end_date: '2026-11-30' }, '2026-12-01'), false);
  assert.equal(isRecurringActive({ end_date: '2026-12-01' }, '2026-12-01'), true);
  assert.equal(isRecurringActive({ deleted_at: '2026-01-01' }, '2026-12-01'), false);
  assert.equal(describeRepeat({ repeat_type: 'weekly', repeat_config: { day_of_week: 5 } }), '매주 금요일');
  assert.equal(describeRepeat({ repeat_type: 'monthly', repeat_config: { day_of_month: 1 } }), '매월 1일');
  assert.equal(describeRepeat({ repeat_type: 'weekdays', repeat_config: {} }), '평일마다');
});

test('formatMonthDay: UTC 저녁은 한국 날짜로 하루 뒤', () => {
  assert.equal(formatMonthDay('2026-11-28T23:00:00Z'), '11월 29일');
  assert.equal(formatMonthDay('2026-12-31T15:30:00Z'), '1월 1일');
  assert.equal(formatMonthDay('2026-03-01T00:00:00Z', 'UTC'), '3월 1일');
  assert.equal(formatMonthDay(null), '');
  assert.equal(formatMonthDay('엉터리'), '');
});

test('예시 키워드: 영역별, 이미 쓴 키워드는 뺀다(띄어쓰기 무시)', async () => {
  const { keywordExamples, KEYWORD_EXAMPLES } = await import('../src/utils/lifeBlocks.js');
  assert.ok(KEYWORD_EXAMPLES.self_dev.includes('건강'));
  const blocks = [{ status: 'active', keyword: '건강' }, { status: 'active', keyword: '마음돌봄' }, { status: 'released', keyword: '독서' }];
  const l = keywordExamples('self_dev', blocks);
  assert.ok(!l.includes('건강') && !l.includes('마음 돌봄'));
  assert.ok(l.includes('독서')); // 내려놓은 블록 키워드는 다시 고를 수 있다
  assert.deepEqual(keywordExamples('nope'), []);
});

test('자리 앞뒤: 1~3 안에서만', async () => {
  const { neighborPosition } = await import('../src/utils/lifeBlocks.js');
  assert.equal(neighborPosition(1, -1), null);
  assert.equal(neighborPosition(1, 1), 2);
  assert.equal(neighborPosition(3, 1), null);
  assert.equal(neighborPosition('2', -1), 1);
});

test('월 실천계획 예시: 키워드 맞춤 → 없으면 영역, 적은 줄은 뺀다', async () => {
  const { planExamples } = await import('../src/utils/lifeBlocks.js');
  assert.ok(planExamples('self_dev', '건강관리(육)').includes('주 3회 아침 30분 걷기'));
  assert.ok(planExamples('self_dev', '영성훈련(영)')[0].includes('말씀'));
  assert.ok(!planExamples('self_dev', '새로운 취미').some((l) => l.includes('말씀'))); // 신앙 어휘는 키워드에 있을 때만
  assert.equal(planExamples('relationship', '알 수 없는 말').length, 3);
  assert.ok(!planExamples('self_dev', '독서', '매일 자기 전 책 10쪽 읽기').includes('매일 자기 전 책 10쪽 읽기'));
  assert.ok(planExamples('self_dev', '건강').length <= 4);
});

test('올해 목표 — 한 줄에 하나씩: 줄바꿈 우선, 옛 글은 괄호 밖 쉼표·/에서 나눈다', () => {
  assert.deepEqual(cleanGoal(' 72kg 유지 \n\n 턱걸이 15개 \n'), { ok: true, value: '72kg 유지\n턱걸이 15개' });
  assert.deepEqual(goalLines('72kg유지, 턱걸이 15개 / 중성지방↓'), ['72kg유지', '턱걸이 15개', '중성지방↓']);
  assert.deepEqual(goalLines('책 읽기, 매일\n글쓰기'), ['책 읽기, 매일', '글쓰기']);
  assert.deepEqual(goalLines('1,000만원 모으기, 5/10까지 (적금, 펀드)'), ['1,000만원 모으기', '5/10까지 (적금, 펀드)']);
  assert.deepEqual(goalLines(null), []);
  assert.equal(goalOneLine('가\n나'), '가 / 나');
});

test('목표를 읽을 해 — 1월에도 지난달 돌아보기와 작년 목표가 빠지지 않는다', () => {
  assert.deepEqual(goalYears(2026, '2026-12-01'), [2026, 2025]);
  assert.deepEqual(goalYears(2027, '2026-12-01'), [2027, 2026, 2025]);
  assert.deepEqual(goalYears(2026, '2027-01-01'), [2026, 2025, 2027]);
});

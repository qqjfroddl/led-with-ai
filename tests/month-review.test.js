import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseReview, serializeReview, cleanReview, isReviewed, reviewRows, reviewProgress, carryLines, appendPlanLine, reviewView,
} from '../src/utils/monthReview.js';

test('serialize ↔ parse: 세 칸이 그대로 돌아온다, 빈 칸은 빠진다', () => {
  const f = { good: '걷기 14번\n체중 1.5kg', miss: '', next: '걷기를 저녁으로' };
  const text = serializeReview(f);
  assert.equal(text, '[성취한 것]\n걷기 14번\n체중 1.5kg\n\n[다음 달에 이어갈 것]\n걷기를 저녁으로');
  assert.deepEqual(parseReview(text), f);
  assert.equal(serializeReview({ good: '  ', miss: '', next: '' }), null);
});

test('parseReview: 예전 「아쉬운 점」 틀·머리말 없는 글도 읽는다', () => {
  assert.deepEqual(parseReview('[성취한 것]\nA\n[아쉬운 점]\nB'), { good: 'A', miss: 'B', next: '' });
  assert.deepEqual(parseReview('그냥 쓴 글'), { good: '그냥 쓴 글', miss: '', next: '' });
  assert.deepEqual(parseReview(null), { good: '', miss: '', next: '' });
  // 본문 속 대괄호 줄은 머리말이 아니다
  assert.equal(parseReview('[성취한 것]\n[책] 두 권').good, '[책] 두 권');
});

test('cleanReview: 4000자 넘으면 막는다', () => {
  assert.equal(cleanReview({ good: 'a'.repeat(4001) }).ok, false);
  assert.deepEqual(cleanReview({ good: '', miss: '' }), { ok: true, value: null });
});

test('reviewRows·reviewProgress: 계획 적은 블록(또는 이미 돌아본 블록)만', () => {
  const blocks = [{ id: 'A' }, { id: 'B' }, { id: 'C' }, { id: 'D' }];
  const ms = '2026-12-01';
  const plans = [
    { block_id: 'A', month_start: ms, plan_text: '걷기', result_text: '[성취한 것]\n했다' },
    { block_id: 'B', month_start: ms, plan_text: '읽기', result_text: null },
    { block_id: 'C', month_start: ms, plan_text: null, result_text: '[아쉬운 것]\n못함' }, // 계획은 비웠지만 돌아본 글은 남김
    { block_id: 'D', month_start: '2026-11-01', plan_text: '다른 달' },
  ];
  const rows = reviewRows(blocks, plans, ms);
  assert.deepEqual(rows.map((r) => r.block.id), ['A', 'B', 'C']);
  assert.deepEqual(reviewProgress(rows), { total: 3, done: 2 });
  assert.equal(isReviewed({ result_text: '[다음 달에 이어갈 것]\nx' }), true);
});

test('carryLines: 이번 달 계획에 이미 있는 줄·중복은 빼고, 글머리는 떼고', () => {
  const prev = '[다음 달에 이어갈 것]\n· 걷기를 저녁으로\n- 서평 바로 쓰기\n걷기를 저녁으로';
  assert.deepEqual(carryLines(prev, ''), ['걷기를 저녁으로', '서평 바로 쓰기']);
  assert.deepEqual(carryLines(prev, '· 서평 바로 쓰기'), ['걷기를 저녁으로']);
  assert.deepEqual(carryLines(null, ''), []);
});

test('appendPlanLine: 위 줄 글머리를 따라 붙인다', () => {
  assert.equal(appendPlanLine('', '걷기'), '걷기');
  assert.equal(appendPlanLine('· 읽기\n', '걷기'), '· 읽기\n· 걷기');
});

test('reviewView: 25일부터 펼침, 초순엔 지난달 권유, 그 밖엔 접힘', () => {
  const m = '2026-12-01';
  assert.deepEqual(reviewView({ today: '2026-12-25', viewMonth: m }), { mode: 'open', month: m, nudge: 'end', daysLeft: 6 });
  assert.deepEqual(reviewView({ today: '2026-12-31', viewMonth: m }).daysLeft, 0);
  assert.deepEqual(reviewView({ today: '2026-12-24', viewMonth: m }), { mode: 'quiet', month: m });
  assert.deepEqual(reviewView({ today: '2027-01-03', viewMonth: '2027-01-01', prevPending: true }), { mode: 'open', month: m, nudge: 'prev' });
  assert.deepEqual(reviewView({ today: '2027-01-03', viewMonth: '2027-01-01', prevPending: true, prevSkipped: true }), { mode: 'quiet', month: '2027-01-01' });
  assert.deepEqual(reviewView({ today: '2027-01-11', viewMonth: '2027-01-01', prevPending: true }), { mode: 'quiet', month: '2027-01-01' });
  assert.deepEqual(reviewView({ today: '2027-01-03', viewMonth: '2027-01-01', prevPending: false }), { mode: 'quiet', month: '2027-01-01' });
  assert.deepEqual(reviewView({ today: '2027-01-03', viewMonth: m }), { mode: 'open', month: m });          // 지난달을 보는 중
  assert.deepEqual(reviewView({ today: '2026-12-03', viewMonth: '2027-01-01' }), { mode: 'none' });       // 앞으로 올 달
});

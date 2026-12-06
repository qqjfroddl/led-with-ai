import assert from 'node:assert/strict';
import test from 'node:test';

import { formatShortDate, addMonths, recurringPeriodLabel, groupByCategory } from '../src/utils/collectionFormat.js';

const TODAY = '2026-12-06';

test('formatShortDate: 올해는 월·일만, 다른 해는 연도까지', () => {
  assert.equal(formatShortDate('2026-02-01', TODAY), '2월 1일');
  assert.equal(formatShortDate('2027-02-01', TODAY), '2027년 2월 1일');
  assert.equal(formatShortDate('이상한값', TODAY), '이상한값');
  assert.equal(formatShortDate(null, TODAY), '');
});

test('addMonths: 연도를 넘긴다', () => {
  assert.equal(addMonths('2026-11-01', 3), '2027-02-01');
  assert.equal(addMonths('2026-12-06', 1), '2027-01-06');
});

test('recurringPeriodLabel: 진행중·시작 전·완료', () => {
  assert.equal(recurringPeriodLabel({ start_date: '2026-11-01', end_date: null }, TODAY), '2027년 2월 1일까지');
  assert.equal(recurringPeriodLabel({ start_date: '2026-11-01', end_date: '2026-12-31' }, TODAY), '12월 31일까지');
  assert.equal(recurringPeriodLabel({ start_date: '2026-12-10', end_date: null }, TODAY), '12월 10일부터');
  assert.equal(recurringPeriodLabel({ start_date: '2026-11-01', end_date: '2026-11-30' }, TODAY), '11월 30일 종료');
  // 「완료」를 누른 날(종료일 = 오늘)도 종료로 읽는다
  assert.equal(recurringPeriodLabel({ start_date: '2026-11-01', end_date: TODAY }, TODAY), '12월 6일 종료');
});

test('groupByCategory: 정한 순서·빈 영역 제외·모르는 영역은 뒤에', () => {
  const items = [
    { id: 1, category: 'personal' }, { id: 2, category: 'work' },
    { id: 3, category: 'etc' }, { id: 4, category: 'work' },
  ];
  const groups = groupByCategory(items, ['work', 'job', 'self_dev', 'personal']);
  assert.deepEqual(groups.map((g) => g.key), ['work', 'personal', 'etc']);
  assert.deepEqual(groups[0].items.map((i) => i.id), [2, 4]);
  assert.deepEqual(groupByCategory([], ['work']), []);
});

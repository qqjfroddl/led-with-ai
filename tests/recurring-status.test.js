import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isRecurringCompleted,
  splitRecurringByStatus,
  normalizeRecurringViewMode
} from '../src/utils/recurringStatus.js';

const TODAY = '2026-12-06';

test('isRecurringCompleted: 종료일 없으면 진행중', () => {
  assert.equal(isRecurringCompleted({ end_date: null }, TODAY), false);
  assert.equal(isRecurringCompleted({}, TODAY), false);
});

test('isRecurringCompleted: 종료일이 오늘이거나 지났으면 완료, 미래면 진행중', () => {
  assert.equal(isRecurringCompleted({ end_date: '2026-12-06' }, TODAY), true);
  assert.equal(isRecurringCompleted({ end_date: '2026-11-30' }, TODAY), true);
  assert.equal(isRecurringCompleted({ end_date: '2026-12-07' }, TODAY), false);
});

test('splitRecurringByStatus: 순서를 지키며 나눈다', () => {
  const tasks = [
    { id: 'a', end_date: null },
    { id: 'b', end_date: '2026-12-01' },
    { id: 'c', end_date: '2027-01-01' },
    { id: 'd', end_date: '2026-12-06' }
  ];
  const { inProgress, completed } = splitRecurringByStatus(tasks, TODAY);
  assert.deepEqual(inProgress.map(t => t.id), ['a', 'c']);
  assert.deepEqual(completed.map(t => t.id), ['b', 'd']);
  assert.deepEqual(splitRecurringByStatus(null, TODAY), { inProgress: [], completed: [] });
});

test('normalizeRecurringViewMode: card/list 외에는 card', () => {
  assert.equal(normalizeRecurringViewMode('list'), 'list');
  assert.equal(normalizeRecurringViewMode('card'), 'card');
  assert.equal(normalizeRecurringViewMode(null), 'card');
  assert.equal(normalizeRecurringViewMode('grid'), 'card');
});
